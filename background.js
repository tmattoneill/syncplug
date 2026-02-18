// background.js - Service worker for SyncPlug

// Import storage utilities
import { loadSettings, saveSettings } from './storage.js';

// Alarm name constants
const ALARM_NAME = 'syncthingPoll';
const DEFAULT_INTERVAL = 30; // seconds

// Badge color constants
const STATUS_COLORS = {
  online: '#4CAF50',   // green
  warning: '#FF9800',  // orange
  offline: '#F44336',  // red
  unknown: '#9E9E9E'   // grey
};

// Initialize the extension
chrome.runtime.onStartup.addListener(initializeExtension);
chrome.runtime.onInstalled.addListener(initializeExtension);

async function initializeExtension() {
  console.log('SyncPlug: Initializing extension');

  // Load settings
  await loadSettings();

  // Set initial badge state
  await updateBadge('unknown', '...');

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
    // Get settings from storage
    const settings = await loadSettings();
    const apiKey = settings.apiKey;
    const port = settings.port || 8384;

    // Check if we have an API key
    if (!apiKey) {
      console.log('SyncPlug: No API key configured');
      await updateBadge('warning', 'KEY');
      return;
    }

    // Make request to Syncthing REST API
    const response = await fetch(`http://localhost:${port}/rest/system/status`, {
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (response.ok) {
      const data = await response.json();
      console.log('SyncPlug: Syncthing is online', data);

      // Extract relevant status information
      const myID = data.myID || 'Unknown';
      await updateBadge('online', 'ON');

      // Store last successful poll time
      await chrome.storage.sync.set({
        lastPollSuccess: new Date().toISOString(),
        lastDeviceID: myID
      });

      // Additional API calls for more detailed status
      await fetchAdditionalSyncthingData(port, apiKey);
    } else if (response.status === 403) {
      console.log('SyncPlug: Invalid API key');
      await updateBadge('warning', 'AUTH');
    } else if (response.status === 404) {
      console.log('SyncPlug: Syncthing API endpoint not found');
      await updateBadge('warning', 'API');
    } else {
      console.log(`SyncPlug: Syncthing API returned status ${response.status}`);
      await updateBadge('offline', 'OFF');
    }
  } catch (error) {
    // Handle network errors specifically
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      console.log('SyncPlug: Cannot connect to Syncthing (service down or unreachable)');
      await updateBadge('offline', 'DOWN');
    } else {
      console.error('SyncPlug: Error polling Syncthing API', error);
      await updateBadge('offline', 'ERR');
    }
  }
}

// Fetch additional Syncthing data for detailed status
async function fetchAdditionalSyncthingData(port, apiKey) {
  try {
    // Get system connections data
    const connectionsResponse = await fetch(`http://localhost:${port}/rest/system/connections`, {
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (connectionsResponse.ok) {
      const connectionsData = await connectionsResponse.json();

      // Count connected devices
      const connectedDevices = Object.keys(connectionsData.connections || {})
        .filter(device => connectionsData.connections[device].connected).length;

      // Store connection data
      await chrome.storage.sync.set({
        connectedDevices: connectedDevices,
        lastConnectionsData: connectionsData
      });
    }

    // Get folder status data
    const folderResponse = await fetch(`http://localhost:${port}/rest/stats/folder`, {
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (folderResponse.ok) {
      const folderData = await folderResponse.json();

      // Store folder data
      await chrome.storage.sync.set({
        folderStats: folderData
      });
    }
  } catch (error) {
    console.log('SyncPlug: Error fetching additional Syncthing data', error);
    // Non-critical error, don't change badge status
  }
}

// Update the badge icon and text
async function updateBadge(status, text) {
  const color = STATUS_COLORS[status] || STATUS_COLORS.unknown;

  await chrome.action.setBadgeText({ text: text });
  await chrome.action.setBadgeBackgroundColor({ color: color });

  // Optional: Update tooltip title (requires manifest v3)
  // This requires the "action" permission in manifest.json
  if (chrome.action.setTitle) {
    let title = 'SyncPlug: ';
    switch (status) {
      case 'online':
        title += 'Connected to Syncthing';
        break;
      case 'warning':
        title += 'Warning - Check configuration';
        break;
      case 'offline':
        title += 'Disconnected from Syncthing';
        break;
      default:
        title += 'Unknown status';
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