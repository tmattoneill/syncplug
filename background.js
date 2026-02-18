// background.js - Service worker for SyncPlug

// Import storage utilities
import { loadSettings, saveSettings } from './storage.js';

// Alarm name constants
const ALARM_NAME = 'syncthingPoll';
const DEFAULT_INTERVAL = 30; // seconds

// Colour-to-icon-prefix map
const ICON_PREFIX = { green: 'gr', yellow: 'yl', red: 'rd', blue: 'bl', grey: 'gy' };

// Icon animation state
let _animInterval = null;
let _animAngle = 0;
let _animBitmaps = {};          // { 16: ImageBitmap, 32: ImageBitmap }

// Transfer rate tracking (cumulative byte counters from previous poll)
let _prevTotals = null;

// Initialize the extension
chrome.runtime.onStartup.addListener(initializeExtension);
chrome.runtime.onInstalled.addListener(initializeExtension);

async function initializeExtension() {
  console.log('SyncPlug: Initializing extension');

  // Load settings
  await loadSettings();

  // Set initial icon state
  await setIconState('grey');

  // Start polling
  await startPolling();
}

// Start the polling mechanism
async function startPolling() {
  console.log('SyncPlug: Starting polling mechanism');

  // Clear any existing alarms
  await chrome.alarms.clear(ALARM_NAME);

  // Get polling interval from storage (default to 30 seconds)
  const settings = await loadSettings();
  const interval = settings.pollInterval || 30;

  // Create alarm for periodic polling
  chrome.alarms.create(ALARM_NAME, {
    delayInMinutes: interval / 60,
    periodInMinutes: interval / 60
  });

  console.log(`SyncPlug: Polling alarm created with ${interval}s interval`);
}

// Handle alarm events
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    console.log('SyncPlug: Polling alarm triggered');
    await pollSyncthing();
  }
});

// Poll the Syncthing API
async function pollSyncthing() {
  try {
    const settings = await loadSettings();
    const { apiKey, port = 8384 } = settings;

    if (!apiKey) {
      await setIconState('grey');
      await chrome.storage.local.set({ syncStatus: { state: 'no-key', lastUpdated: new Date().toISOString() } });
      return;
    }

    const headers = { 'X-API-Key': apiKey };
    const base = `http://localhost:${port}`;

    // Fetch connections and folder/device config in parallel
    let connectionsRes, foldersRes, devicesRes;
    try {
      [connectionsRes, foldersRes, devicesRes] = await Promise.all([
        fetch(`${base}/rest/system/connections`, { headers }),
        fetch(`${base}/rest/config/folders`, { headers }),
        fetch(`${base}/rest/config/devices`, { headers })
      ]);
    } catch (_e) {
      await setIconState('grey');
      await chrome.storage.local.set({ syncStatus: { state: 'unreachable', lastUpdated: new Date().toISOString() } });
      return;
    }

    if (connectionsRes.status === 403 || foldersRes.status === 403) {
      await setIconState('grey');
      await chrome.storage.local.set({ syncStatus: { state: 'auth-error', lastUpdated: new Date().toISOString() } });
      return;
    }

    if (!connectionsRes.ok || !foldersRes.ok) {
      await setIconState('grey');
      await chrome.storage.local.set({ syncStatus: { state: 'error', lastUpdated: new Date().toISOString() } });
      return;
    }

    const connections = await connectionsRes.json();
    const foldersConfig = await foldersRes.json();
    const devicesConfig = devicesRes.ok ? await devicesRes.json() : [];

    // Build device name lookup
    const deviceNames = {};
    for (const d of devicesConfig) {
      deviceNames[d.deviceID] = d.name || d.deviceID.substring(0, 7);
    }

    // Fetch per-folder db/status in parallel
    const folderStatuses = await Promise.all(
      foldersConfig.map(async (folder) => {
        try {
          const r = await fetch(`${base}/rest/db/status?folder=${encodeURIComponent(folder.id)}`, { headers });
          const data = r.ok ? await r.json() : {};
          return {
            id: folder.id,
            label: folder.label || folder.id,
            state: data.state || 'unknown',
            needFiles: data.needFiles || 0,
            needBytes: data.needBytes || 0,
            errors: data.errors || 0
          };
        } catch (_e) {
          return { id: folder.id, label: folder.label || folder.id, state: 'error', needFiles: 0, needBytes: 0, errors: 1 };
        }
      })
    );

    // Device list with names and connection state
    const deviceConns = connections.connections || {};
    const devices = Object.entries(deviceConns).map(([id, d]) => ({
      id,
      name: deviceNames[id] || id.substring(0, 7),
      connected: d.connected || false,
      inBytesTotal: d.inBytesTotal || 0,
      outBytesTotal: d.outBytesTotal || 0
    }));

    // Transfer rate detection using cumulative byte counters
    const total = connections.total || {};
    const curIn  = total.inBytesTotal  || 0;
    const curOut = total.outBytesTotal || 0;
    const TRANSFER_THRESHOLD = 10 * 1024; // 10 KB — filters protocol overhead
    const isTransferring = _prevTotals !== null &&
      ((curIn - _prevTotals.inBytes) + (curOut - _prevTotals.outBytes) > TRANSFER_THRESHOLD);
    _prevTotals = { inBytes: curIn, outBytes: curOut };

    // Badge state machine (priority: RED > BLUE > YELLOW > GREEN)
    const hasError        = folderStatuses.some(f => f.state === 'error' || f.errors > 0);
    const anyDisconnected = devices.some(d => !d.connected);
    const totalNeedFiles  = folderStatuses.reduce((s, f) => s + f.needFiles, 0);
    const isSyncing       = folderStatuses.some(f => f.state === 'syncing');

    let badgeStatus;
    if (hasError || anyDisconnected) {
      badgeStatus = 'red';
    } else if (isTransferring) {
      badgeStatus = 'blue';
    } else if (isSyncing || totalNeedFiles > 0) {
      badgeStatus = 'yellow';
    } else {
      badgeStatus = 'green';
    }

    await setIconState(badgeStatus);

    const syncStatus = {
      state: badgeStatus,
      folders: folderStatuses,
      devices,
      totalNeedFiles,
      port,
      lastUpdated: new Date().toISOString()
    };
    await chrome.storage.local.set({ syncStatus, lastPollSuccess: new Date().toISOString() });
    console.log(`SyncPlug: Poll complete — ${badgeStatus}, ${totalNeedFiles} needFiles`);
  } catch (error) {
    console.error('SyncPlug: Error polling Syncthing', error);
    await setIconState('grey');
    await chrome.storage.local.set({ syncStatus: { state: 'unreachable', lastUpdated: new Date().toISOString() } });
  }
}

// Set the icon state (static colour or spinning blue animation)
async function setIconState(state) {
  // Always clear badge text
  await chrome.action.setBadgeText({ text: '' });

  if (state === 'blue') {
    await startSpinAnimation();
  } else {
    stopSpinAnimation();
    const prefix = ICON_PREFIX[state] || 'gy';
    await chrome.action.setIcon({
      path: {
        '16':  `icons/${prefix}_16.png`,
        '32':  `icons/${prefix}_32.png`,
        '48':  `icons/${prefix}_48.png`,
        '128': `icons/${prefix}_128.png`
      }
    });
  }

  // Update tooltip
  const titles = {
    green:  'SyncPlug: All synced',
    yellow: 'SyncPlug: Syncing or pending files',
    red:    'SyncPlug: Error or device disconnected',
    blue:   'SyncPlug: Transferring…',
    grey:   'SyncPlug: Checking…'
  };
  if (chrome.action.setTitle) {
    await chrome.action.setTitle({ title: titles[state] || 'SyncPlug' });
  }

  console.log(`SyncPlug: Icon state set to ${state}`);
}

// Spin animation helpers
async function startSpinAnimation() {
  if (_animInterval) return; // already running

  // Lazy-load bitmaps at sizes needed by chrome.action.setIcon
  if (!_animBitmaps[16]) {
    const resp = await fetch(chrome.runtime.getURL('icons/st_icon_bl.png'));
    const blob = await resp.blob();
    [_animBitmaps[16], _animBitmaps[32]] = await Promise.all([
      createImageBitmap(blob, { resizeWidth: 16,  resizeHeight: 16 }),
      createImageBitmap(blob, { resizeWidth: 32,  resizeHeight: 32 })
    ]);
  }

  _animInterval = setInterval(() => {
    _animAngle = (_animAngle + 15) % 360;
    const rad = (_animAngle * Math.PI) / 180;
    const imageData = {};

    for (const size of [16, 32]) {
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate(rad);
      ctx.drawImage(_animBitmaps[size], -size / 2, -size / 2, size, size);
      ctx.restore();
      imageData[size] = ctx.getImageData(0, 0, size, size);
    }

    chrome.action.setIcon({ imageData }).catch(() => {});
  }, 100);
}

function stopSpinAnimation() {
  if (_animInterval) {
    clearInterval(_animInterval);
    _animInterval = null;
    _animAngle = 0;
  }
}

// Listen for storage changes to update polling interval
chrome.storage.onChanged.addListener(async (changes, namespace) => {
  if (namespace === 'sync') {
    if (changes.pollInterval) {
      console.log('SyncPlug: Polling interval changed, restarting polling');
      await startPolling();
    }

    if (changes.apiKey || changes.port) {
      console.log('SyncPlug: API settings changed, triggering immediate poll');
      await pollSyncthing();
    }
  }
});

console.log('SyncPlug: Background service worker loaded');

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'testConnection') {
    // Test connection with provided settings or current settings
    testConnection(request.settings).then(result => {
      sendResponse(result);
    });
    return true; // Keep message channel open for async response
  }
});

// Test connection to Syncthing
async function testConnection(testSettings = null) {
  try {
    // Get settings from storage if not provided
    let settings;
    if (testSettings) {
      settings = testSettings;
    } else {
      settings = await loadSettings();
    }

    const apiKey = settings.apiKey;
    const port = settings.port || 8384;

    // Check if we have an API key
    if (!apiKey) {
      return { success: false, error: 'No API key provided' };
    }

    // Make request to Syncthing REST API
    const response = await fetch(`http://localhost:${port}/rest/system/status`, {
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (response.ok) {
      const data = await response.json();
      console.log('SyncPlug: Test connection successful', data);
      return { success: true, data: data };
    } else if (response.status === 403) {
      return { success: false, error: 'Invalid API key' };
    } else if (response.status === 404) {
      return { success: false, error: 'Syncthing API endpoint not found' };
    } else {
      return { success: false, error: `HTTP ${response.status}` };
    }
  } catch (error) {
    // Handle network errors specifically
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      return { success: false, error: 'Cannot connect to Syncthing (service down or unreachable)' };
    } else {
      console.error('SyncPlug: Error testing connection', error);
      return { success: false, error: 'Connection error' };
    }
  }
}
