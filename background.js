// background.js - Service worker for SyncPlug

// Import storage utilities
import { loadSettings, saveSettings } from './storage.js';

// Alarm name constants
const ALARM_NAME = 'syncthingPoll';
const DEFAULT_INTERVAL = 30; // seconds

// Badge color constants
const STATUS_COLORS = {
  green:  '#4CAF50',
  yellow: '#FF9800',
  red:    '#F44336',
  grey:   '#9E9E9E'
};

// Initialize the extension
chrome.runtime.onStartup.addListener(initializeExtension);
chrome.runtime.onInstalled.addListener(initializeExtension);

async function initializeExtension() {
  console.log('SyncPlug: Initializing extension');

  // Load settings
  await loadSettings();

  // Set initial badge state
  await updateBadge('grey', '');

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
      await updateBadge('grey', '');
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
      await updateBadge('grey', '');
      await chrome.storage.local.set({ syncStatus: { state: 'unreachable', lastUpdated: new Date().toISOString() } });
      return;
    }

    if (connectionsRes.status === 403 || foldersRes.status === 403) {
      await updateBadge('grey', '');
      await chrome.storage.local.set({ syncStatus: { state: 'auth-error', lastUpdated: new Date().toISOString() } });
      return;
    }

    if (!connectionsRes.ok || !foldersRes.ok) {
      await updateBadge('grey', '');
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

    const disconnectedCount = devices.filter(d => !d.connected).length;

    // Badge colour logic
    const hasError = folderStatuses.some(f => f.state === 'error' || f.errors > 0);
    const totalNeedFiles = folderStatuses.reduce((sum, f) => sum + f.needFiles, 0);
    const allIdle = folderStatuses.every(f => f.state === 'idle');

    let badgeStatus;
    if (hasError || disconnectedCount > 1) {
      badgeStatus = 'red';
    } else if (totalNeedFiles > 0 || disconnectedCount === 1) {
      badgeStatus = 'yellow';
    } else if (allIdle && totalNeedFiles === 0 && disconnectedCount === 0) {
      badgeStatus = 'green';
    } else {
      badgeStatus = 'yellow';
    }

    const badgeText = totalNeedFiles > 0 ? String(Math.min(totalNeedFiles, 99)) : '';
    await updateBadge(badgeStatus, badgeText);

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
    await updateBadge('grey', '');
    await chrome.storage.local.set({ syncStatus: { state: 'unreachable', lastUpdated: new Date().toISOString() } });
  }
}

// Update the badge icon and text
async function updateBadge(status, text) {
  const color = STATUS_COLORS[status] || STATUS_COLORS.grey;

  await chrome.action.setBadgeText({ text: text });
  await chrome.action.setBadgeBackgroundColor({ color: color });

  // Optional: Update tooltip title (requires manifest v3)
  // This requires the "action" permission in manifest.json
  if (chrome.action.setTitle) {
    let title = 'SyncPlug: ';
    switch (status) {
      case 'green':
        title += 'All synced';
        break;
      case 'yellow':
        title += 'Syncing or partially connected';
        break;
      case 'red':
        title += 'Error or multiple devices disconnected';
        break;
      default:
        title += 'Checking...';
    }
    await chrome.action.setTitle({ title: title });
  }

  console.log(`SyncPlug: Badge updated - Status: ${status}, Text: ${text}`);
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