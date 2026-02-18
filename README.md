# SyncPlug

A Chrome extension for monitoring and controlling your local Syncthing instance.

## Features

- Real-time status monitoring via browser badge
- Configurable API key and port settings
- Adjustable polling interval
- Connection testing capability
- Detailed status information display

## Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable "Developer mode" in the top right corner
4. Click "Load unpacked" and select the syncplug directory
5. Pin the extension to your toolbar for easy access

## Configuration

1. Click the SyncPlug icon in your toolbar
2. Enter your Syncthing API key (found in Syncthing Web GUI → Actions → Settings → GUI → API Key)
3. Adjust the port if your Syncthing instance runs on a different port (default: 8384)
4. Set your preferred polling interval (default: 30 seconds)
5. Enable/disable notifications as desired
6. Click "Save Settings"

## Usage

Once configured, SyncPlug will automatically monitor your Syncthing instance and display its status via the badge icon:

- Green (ON): Connected and synchronized
- Red (OFF/DOWN/ERR): Disconnected or error
- Orange (KEY/AUTH): Authentication issue
- Grey (...): Initializing or unknown status

Click the extension icon to view detailed status information and configuration options.

## Technical Details

- Built using Chrome Extension Manifest V3
- Uses `chrome.alarms` API for efficient polling (not `setInterval`)
- Stores settings using `chrome.storage.sync` API
- Communicates with Syncthing via REST API at `http://localhost:8384/rest/`
- No external dependencies or build tools required

## Permissions

- `storage`: Save and load extension settings
- `alarms`: Schedule periodic polling of Syncthing API
- `notifications`: Display status notifications (optional)
- `http://localhost:8384/*`: Access to local Syncthing instance

## Development

This extension uses vanilla JavaScript with no frameworks or build tools. All files are loaded directly as an unpacked extension.

To modify:
1. Edit the relevant files (`manifest.json`, `background.js`, `popup.html`, `popup.js`, `storage.js`)
2. Reload the extension in `chrome://extensions`
3. Test your changes

## Troubleshooting

- **Red "DOWN" badge**: Ensure Syncthing is running on your local machine
- **Red "OFF" badge**: Check your API key and port settings
- **Orange "KEY" badge**: API key is missing or invalid
- **Orange "AUTH" badge**: Authentication failed (check API key)
- **Grey "..." badge**: Extension is initializing

For further assistance, check the console logs in:
1. Background script: `chrome://extensions` → Inspect views for SyncPlug
2. Popup script: Right-click extension icon → Inspect popup