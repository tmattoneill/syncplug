// storage.js - Storage utility functions for SyncPlug

// Default settings
const DEFAULT_SETTINGS = {
  apiKey: '',
  port: 8384,
  pollInterval: 30, // seconds
  notifications: true
};

// Load settings from storage
async function loadSettings() {
  try {
    const settings = await chrome.storage.sync.get(Object.keys(DEFAULT_SETTINGS));

    // Apply defaults for any missing settings
    const mergedSettings = { ...DEFAULT_SETTINGS, ...settings };

    console.log('SyncPlug: Loaded settings', mergedSettings);
    return mergedSettings;
  } catch (error) {
    console.error('SyncPlug: Error loading settings', error);
    return DEFAULT_SETTINGS;
  }
}

// Save settings to storage
async function saveSettings(settings) {
  try {
    await chrome.storage.sync.set(settings);
    console.log('SyncPlug: Saved settings', settings);
    return true;
  } catch (error) {
    console.error('SyncPlug: Error saving settings', error);
    return false;
  }
}

// Save a single setting
async function saveSetting(key, value) {
  try {
    const setting = {};
    setting[key] = value;
    await chrome.storage.sync.set(setting);
    console.log(`SyncPlug: Saved setting ${key} = ${value}`);
    return true;
  } catch (error) {
    console.error(`SyncPlug: Error saving setting ${key}`, error);
    return false;
  }
}

// Get a single setting
async function getSetting(key) {
  try {
    const result = await chrome.storage.sync.get(key);
    return result[key];
  } catch (error) {
    console.error(`SyncPlug: Error getting setting ${key}`, error);
    return null;
  }
}

// Reset all settings to defaults
async function resetSettings() {
  try {
    await chrome.storage.sync.clear();
    await chrome.storage.sync.set(DEFAULT_SETTINGS);
    console.log('SyncPlug: Settings reset to defaults');
    return DEFAULT_SETTINGS;
  } catch (error) {
    console.error('SyncPlug: Error resetting settings', error);
    return null;
  }
}

// Export functions
export {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  saveSetting,
  getSetting,
  resetSettings
};