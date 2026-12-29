import { DEFAULTS, getConfig } from '../config.js';

const FIELDS = Object.keys(DEFAULTS);
const field = name => document.getElementById(name);
const statusEl = document.getElementById('status');
const buttons = [document.getElementById('save-btn'), document.getElementById('rebuild-btn')];

const config = await getConfig();
FIELDS.forEach(f => { field(f).value = config[f]; });

buttons[0].addEventListener('click', async () => {
  await chrome.storage.sync.set(Object.fromEntries(FIELDS.map(f => [f, field(f).value.trim()])));
  showStatus('Saved!');
  setTimeout(() => showStatus(''), 2000);
});

// The background does the work, so it goes on if the popup is closed.
buttons[1].addEventListener('click', async () => {
  buttons.forEach(b => { b.disabled = true; });
  showStatus('Rebuilding…');
  const { error, total } = await chrome.runtime.sendMessage({ type: 'REBUILD' });
  showStatus(error ? 'Rebuild failed: ' + error : `Done! ${total} files.`, !!error);
  buttons.forEach(b => { b.disabled = false; });
});

function showStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? 'error' : '';
}
