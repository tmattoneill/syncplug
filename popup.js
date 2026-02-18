// popup.js - Popup UI logic for SyncPlug

document.addEventListener('DOMContentLoaded', async function () {

  // ── Tab switching ────────────────────────────────────────────────
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`view-${tab.dataset.view}`).classList.add('active');
    });
  });

  // ── Element refs ─────────────────────────────────────────────────
  const statusSummary = document.getElementById('status-summary');
  const statusDot     = document.getElementById('status-dot');
  const statusText    = document.getElementById('status-text');
  const folderList    = document.getElementById('folder-list');
  const deviceList    = document.getElementById('device-list');
  const lastUpdatedEl = document.getElementById('last-updated');
  const openBtn       = document.getElementById('open-syncthing');

  const form                 = document.getElementById('config-form');
  const apiKeyInput          = document.getElementById('api-key');
  const portInput            = document.getElementById('port');
  const pollIntervalInput    = document.getElementById('poll-interval');
  const notificationsCheckbox = document.getElementById('notifications');
  const testBtn              = document.getElementById('test-btn');
  const settingsMsg          = document.getElementById('settings-msg');

  // ── Load settings into form ───────────────────────────────────────
  const settings = await chrome.storage.sync.get(['apiKey', 'port', 'pollInterval', 'notifications']);
  if (settings.apiKey)      apiKeyInput.value = settings.apiKey;
  if (settings.port)        portInput.value = settings.port;
  if (settings.pollInterval) pollIntervalInput.value = settings.pollInterval;
  if (settings.notifications !== undefined) notificationsCheckbox.checked = settings.notifications;

  // Open Syncthing UI button
  openBtn.addEventListener('click', () => {
    const port = parseInt(portInput.value) || settings.port || 8384;
    chrome.tabs.create({ url: `http://localhost:${port}` });
  });

  // ── Load and render status ────────────────────────────────────────
  const { syncStatus } = await chrome.storage.local.get('syncStatus');
  renderStatus(syncStatus);

  // Live-update when background writes new status
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.syncStatus) {
      renderStatus(changes.syncStatus.newValue);
    }
  });

  // ── Settings: save ───────────────────────────────────────────────
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await chrome.storage.sync.set({
      apiKey:       apiKeyInput.value.trim(),
      port:         parseInt(portInput.value) || 8384,
      pollInterval: parseInt(pollIntervalInput.value) || 30,
      notifications: notificationsCheckbox.checked
    });
    showMsg('Settings saved.', 'success');
  });

  // ── Settings: test connection ────────────────────────────────────
  testBtn.addEventListener('click', async () => {
    testBtn.disabled = true;
    testBtn.textContent = 'Testing…';
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'testConnection',
        settings: {
          apiKey: apiKeyInput.value.trim(),
          port:   parseInt(portInput.value) || 8384
        }
      });
      showMsg(
        result.success ? 'Connection successful!' : `Failed: ${result.error}`,
        result.success ? 'success' : 'error'
      );
    } catch (_e) {
      showMsg('Could not reach background worker.', 'error');
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = 'Test';
    }
  });

  // ── Helpers ───────────────────────────────────────────────────────
  function showMsg(text, type) {
    settingsMsg.textContent = text;
    settingsMsg.className = `msg ${type}`;
    setTimeout(() => { settingsMsg.className = 'msg'; }, 3000);
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderStatus(status) {
    if (!status) {
      setStatusStyle('grey', 'No data yet — waiting for first poll');
      folderList.innerHTML = '<div class="empty-state">—</div>';
      deviceList.innerHTML = '<div class="empty-state">—</div>';
      return;
    }

    const { state, folders = [], devices = [], totalNeedFiles = 0, lastUpdated } = status;

    // Status summary bar
    switch (state) {
      case 'green':
        setStatusStyle('green', 'All synced');
        break;
      case 'yellow':
        setStatusStyle('yellow', totalNeedFiles > 0
          ? `${totalNeedFiles} item${totalNeedFiles !== 1 ? 's' : ''} pending`
          : 'Partially connected');
        break;
      case 'red':
        setStatusStyle('red', totalNeedFiles > 0
          ? `${totalNeedFiles} items out of sync`
          : 'Error — check folders or devices');
        break;
      case 'blue':
        setStatusStyle('blue', 'Transferring…');
        break;
      case 'no-key':
        setStatusStyle('grey', 'No API key configured — go to Settings');
        break;
      case 'auth-error':
        setStatusStyle('grey', 'Invalid API key');
        break;
      case 'unreachable':
        setStatusStyle('grey', 'Syncthing unreachable');
        break;
      default:
        setStatusStyle('grey', 'Unknown status');
    }

    // Folders
    if (folders.length === 0) {
      folderList.innerHTML = '<div class="empty-state">No folders configured</div>';
    } else {
      folderList.innerHTML = folders.map(f => {
        const stateStr = f.state || 'unknown';
        const cls = ['idle', 'syncing', 'error', 'scanning'].includes(stateStr) ? stateStr : 'unknown';
        const label = f.needFiles > 0 ? `${stateStr} (${f.needFiles})` : stateStr;
        return `<div class="folder-item">
          <span class="item-name" title="${esc(f.id)}">${esc(f.label || f.id)}</span>
          <span class="folder-state ${cls}">${esc(label)}</span>
        </div>`;
      }).join('');
    }

    // Devices
    if (devices.length === 0) {
      deviceList.innerHTML = '<div class="empty-state">No remote devices</div>';
    } else {
      deviceList.innerHTML = devices.map(d => {
        const cls   = d.connected ? 'connected' : 'disconnected';
        const label = d.connected ? 'Connected' : 'Disconnected';
        return `<div class="device-item">
          <span class="item-name" title="${esc(d.id)}">${esc(d.name)}</span>
          <span class="device-conn">
            <span class="conn-dot ${cls}"></span>${label}
          </span>
        </div>`;
      }).join('');
    }

    // Last updated timestamp
    if (lastUpdated) {
      lastUpdatedEl.textContent = `Last updated: ${new Date(lastUpdated).toLocaleTimeString()}`;
    }
  }

  function setStatusStyle(color, text) {
    statusSummary.className = `status-summary ${color}`;
    statusDot.className = `status-dot ${color}`;
    statusText.textContent = text;
  }
});
