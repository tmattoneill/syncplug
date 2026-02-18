// popup.js - Popup UI logic for SyncPlug

// Wait for DOM to load
document.addEventListener('DOMContentLoaded', async function() {
  console.log('SyncPlug: Popup loaded');

  // Get DOM elements
  const form = document.getElementById('config-form');
  const apiKeyInput = document.getElementById('api-key');
  const portInput = document.getElementById('port');
  const pollIntervalInput = document.getElementById('poll-interval');
  const notificationsCheckbox = document.getElementById('notifications');
  const saveBtn = document.getElementById('save-btn');
  const testBtn = document.getElementById('test-btn');
  const statusDiv = document.getElementById('status');
  const statusBadge = document.getElementById('status-badge');
  const lastSuccessEl = document.getElementById('last-success');
  const deviceInfoEl = document.getElementById('device-info');
  const connectionsInfoEl = document.getElementById('connections-info');
  const lastUpdateEl = document.getElementById('last-update');

  // Load saved settings
  await loadSettings();

  // Set up form submission handler
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveSettings();
  });

  // Set up test button handler
  testBtn.addEventListener('click', async () => {
    await testConnection();
  });

  // Load settings from storage
  async function loadSettings() {
    try {
      const settings = await chrome.storage.sync.get([
        'apiKey',
        'port',
        'pollInterval',
        'notifications',
        'lastPollSuccess',
        'lastDeviceID',
        'connectedDevices'
      ]);

      // Fill form fields
      if (settings.apiKey) apiKeyInput.value = settings.apiKey;
      if (settings.port) portInput.value = settings.port;
      if (settings.pollInterval) pollIntervalInput.value = settings.pollInterval;
      if (settings.notifications !== undefined) notificationsCheckbox.checked = settings.notifications;

      // Update status display
      updateStatusDisplay(settings);
    } catch (error) {
      console.error('SyncPlug: Error loading settings', error);
      showStatus('Error loading settings', 'error');
    }
  }

  // Save settings to storage
  async function saveSettings() {
    try {
      const settings = {
        apiKey: apiKeyInput.value,
        port: parseInt(portInput.value) || 8384,
        pollInterval: parseInt(pollIntervalInput.value) || 30,
        notifications: notificationsCheckbox.checked
      };

      await chrome.storage.sync.set(settings);

      showStatus('Settings saved successfully!', 'success');

      // Trigger immediate poll to test connection
      chrome.runtime.sendMessage({ action: 'testConnection' });
    } catch (error) {
      console.error('SyncPlug: Error saving settings', error);
      showStatus('Error saving settings', 'error');
    }
  }

  // Test connection to Syncthing
  async function testConnection() {
    try {
      testBtn.disabled = true;
      testBtn.textContent = 'Testing...';

      const settings = {
        apiKey: apiKeyInput.value,
        port: parseInt(portInput.value) || 8384
      };

      // Send message to background script to test connection
      const response = await chrome.runtime.sendMessage({
        action: 'testConnection',
        settings: settings
      });

      if (response.success) {
        showStatus('Connection successful!', 'success');
      } else {
        showStatus(`Connection failed: ${response.error}`, 'error');
      }
    } catch (error) {
      console.error('SyncPlug: Error testing connection', error);
      showStatus('Error testing connection', 'error');
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = 'Test Connection';
    }
  }

  // Update status display
  function updateStatusDisplay(data) {
    // Update connection status badge
    if (data.lastPollSuccess) {
      statusBadge.className = 'status-badge online';
      statusBadge.textContent = 'Online';
    } else {
      statusBadge.className = 'status-badge unknown';
      statusBadge.textContent = 'Unknown';
    }

    // Update last successful poll
    if (data.lastPollSuccess) {
      const date = new Date(data.lastPollSuccess);
      lastSuccessEl.textContent = `Last successful poll: ${date.toLocaleTimeString()}`;
    }

    // Update device info
    if (data.lastDeviceID) {
      const shortID = data.lastDeviceID.substring(0, 8);
      deviceInfoEl.textContent = `Device ID: ${shortID}...`;
    }

    // Update connections info
    if (data.connectedDevices !== undefined) {
      connectionsInfoEl.textContent = `Connected devices: ${data.connectedDevices}`;
    }

    // Update last update time
    lastUpdateEl.textContent = `Status updated: ${new Date().toLocaleTimeString()}`;
  }

  // Show status message
  function showStatus(message, type) {
    statusDiv.textContent = message;
    statusDiv.className = `status ${type}`;
  }

  // Listen for status updates from background script
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'statusUpdate') {
      updateStatusDisplay(request.data);
    }
  });
});

console.log('SyncPlug: Popup script loaded');