# SyncPlug

A Chrome extension (Manifest V3) that monitors your local [Syncthing](https://syncthing.net/) instance and shows live sync status via the toolbar badge.

## Features

- **Smart badge colours** — green / yellow / red / grey based on real folder and device state
- **Per-folder status** — idle, syncing, scanning, error, with out-of-sync file count
- **Per-device connectivity** — lists all remote devices and whether they're connected
- **Two-view popup** — Status tab (live overview) and Settings tab (config)
- **Custom port support** — works with any Syncthing port, not just 8384
- **Efficient polling** — uses `chrome.alarms` (not `setInterval`) so it survives service-worker suspension

## Badge Colour Logic

| Colour | Meaning |
|--------|---------|
| 🟢 Green | All folders idle, zero out-of-sync files, all devices connected |
| 🟡 Yellow | Files pending sync (actively syncing), or exactly one device disconnected |
| 🔴 Red | Folder in error state, failed items present, or multiple devices disconnected |
| ⚫ Grey | No API key configured, Syncthing unreachable, or auth failure |

When out-of-sync files exist, the badge also shows a count (capped at 99).

## Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** → select the `syncplug/` folder
5. Pin the extension to your toolbar for easy access

## Configuration

1. Click the SyncPlug icon → go to the **Settings** tab
2. Enter your **API key** — find it in the Syncthing Web GUI under Actions → Settings → GUI → API Key
3. Set the **port** if your Syncthing instance runs on something other than 8384
4. Adjust the **poll interval** (default 30 s; minimum 5 s)
5. Click **Save Settings** — an immediate re-poll is triggered automatically

## Usage

After saving settings the extension polls Syncthing on each alarm tick. Open the popup to see:

- A summary bar (colour-coded) with a plain-English description
- A **Folders** list — each folder shows its state and pending file count
- A **Devices** list — each device shows connected / disconnected status
- An **Open Syncthing UI** button that opens `http://localhost:{port}` in a new tab

## API Endpoints Used

| Endpoint | Purpose |
|----------|---------|
| `GET /rest/system/connections` | Device connectivity and transfer rates |
| `GET /rest/config/folders` | Folder list and labels |
| `GET /rest/config/devices` | Device names |
| `GET /rest/db/status?folder=ID` | Per-folder state, needFiles, errors |
| `GET /rest/system/status` | Connection test only |

## Technical Details

- Manifest V3 service worker (`background.js`)
- `chrome.alarms` for polling — survives service-worker lifecycle
- Settings stored in `chrome.storage.sync`; live status stored in `chrome.storage.local`
- Popup live-updates via `chrome.storage.onChanged` — no polling needed in UI
- Vanilla JavaScript, no frameworks, no build step

## Permissions

| Permission | Reason |
|-----------|--------|
| `storage` | Persist settings and sync status |
| `alarms` | Schedule periodic polling |
| `http://localhost/*` | Access Syncthing REST API on any port |

## Troubleshooting

| Badge | Likely cause |
|-------|-------------|
| Grey (no text) | No API key set, or Syncthing is not running |
| Grey (after saving key) | Wrong API key — check the Syncthing GUI settings |
| Yellow with a number | Files are out of sync but actively being fixed |
| Red with a number | Sync error or multiple devices disconnected |

## Security

SyncPlug communicates exclusively with your local Syncthing instance. It has no access to external hosts — Chrome enforces this via the `host_permissions` declaration, which is restricted to `localhost`.

Your API key is stored in `chrome.storage.sync` and never leaves the browser. The extension only makes `GET` requests to read status — it never modifies your Syncthing configuration.

### Hardened Setup (Optional)

For users who want an extra layer of protection, you can run a reverse proxy (e.g. nginx) in front of Syncthing that only permits `GET` requests to the specific endpoints SyncPlug uses:

- `/rest/system/connections`
- `/rest/system/status`
- `/rest/config/folders`
- `/rest/config/devices`
- `/rest/db/status`

This ensures that even a compromised extension cannot alter your Syncthing configuration.

**Debug logs:**
- Background worker: `chrome://extensions` → click *Inspect views: service worker* under SyncPlug
- Popup: right-click the extension icon → *Inspect popup*

## Development

All source files are plain JS/HTML — load the folder as an unpacked extension and reload after edits.

```
syncplug/
├── manifest.json    # Extension config (MV3)
├── background.js    # Service worker: polling, badge logic
├── storage.js       # chrome.storage helpers
├── popup.html       # Two-view popup UI
├── popup.js         # Popup logic (status rendering + settings form)
└── icons/           # 16/32/48/128 px PNGs
```
