// Dev servers on the phone: a button in the thread menu, a sheet to start and stop, and a section in the thread list.
export const SERVERS_CSS = String.raw`
.server-row { align-items: center; min-height: 52px; padding: 8px 16px; }
.server-main { flex: 1; min-width: 0; }
.server-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14.5px; font-weight: 500; letter-spacing: -0.01em; }
.server-sub { margin-top: 2px; font-size: 12.5px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.server-open { flex: none; padding: 11px 14px; border-radius: 999px; background: var(--surface-2); color: var(--blue); font: 600 13.5px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; text-decoration: none; }
#server-sheet h3 { margin-bottom: 4px; overflow-wrap: anywhere; }
.server-state { display: flex; align-items: center; gap: 8px; min-height: 20px; margin-bottom: 14px; font-size: 14px; color: var(--text-2); }
.server-state.bad { color: #ff6961; }
.server-log { max-height: 30dvh; margin: 0 0 14px; padding: 10px 12px; overflow: auto; border-radius: 10px; background: var(--bg); color: var(--text-2); font: 11.5px/1.5 ui-monospace, "SF Mono", Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.server-buttons { display: grid; gap: 8px; }
.server-buttons .s-btn { display: grid; place-items: center; min-height: 48px; font-size: 15px; text-decoration: none; }
.server-buttons .danger { color: #ff6961; }
.menu-btn.serving { color: var(--green, #30d158); }
`;

export const SERVER_BUTTON_HTML = `<button type="button" class="menu-btn" id="thread-server-btn" onclick="openThreadServer()" aria-label="Open on phone" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/></svg>
        </button>`;

export const SERVER_SHEET_HTML = `<div class="sheet-bg" id="server-sheet" onclick="if(event.target===this)closeServerSheet()">
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="server-title">
    <h3 id="server-title"></h3>
    <div id="server-body"></div>
  </div>
</div>`;

export const SERVERS_JS = String.raw`
const SERVERS_ICON = '<span class="tb-status-icon" style="color:var(--text-3)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="1.8" width="7" height="12.4" rx="1.8"/><path d="M7.4 11.8h1.2"/></svg></span>';
const SERVER_SPIN = '<span class="tb-spin" aria-hidden="true"></span>';
const serverSheet = document.getElementById('server-sheet');
let servers = [];
let serverView = null;
let serverTimer = null;

async function serverRequest(action, body) {
  const response = await fetch('/api/servers/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not reach the server.');
  return result;
}

function serverMemory(server) {
  if (!server.memoryMb) return '';
  return server.memoryMb >= 1000 ? (server.memoryMb / 1024).toFixed(1) + ' GB' : server.memoryMb + ' MB';
}

function serverStatusText(server) {
  if (!server) return 'Not running';
  if (server.status === 'starting') return 'Starting …';
  if (server.status === 'stopping') return 'Stopping …';
  if (server.status === 'failed') return server.error || 'The server stopped.';
  return [server.status === 'mac' ? 'Only on the Mac' : 'Ready', serverMemory(server)].filter(Boolean).join(' · ');
}

function serverTitle(server) {
  const thread = threads.find((item) => item.worktree && item.worktree === server.name);
  return thread?.issue?.title || server.name;
}

function serversSectionHtml() {
  if (!servers.length || filter === 'hidden') return '';
  const open = !collapsedLanes.has('servers');
  const rows = servers.map((server) =>
    '<div class="row server-row" role="button" tabindex="0" data-key="server:' + esc(server.id) + '" data-server="' + esc(server.id) + '">' +
      '<div class="server-main"><div class="server-name">' + esc(serverTitle(server)) + '</div><div class="server-sub">' + esc(serverStatusText(server)) + '</div></div>' +
      (server.status === 'running' ? '<a class="server-open" href="' + esc(server.url) + '" target="_blank" rel="noopener">Open</a>' : CHEV) +
    '</div>');
  return '<section class="tb-section' + (open ? '' : ' collapsed') + '">' +
    '<button type="button" class="tb-sec-head" data-key="lane:servers" data-lane-toggle="servers" aria-expanded="' + open + '">' + SERVERS_ICON +
    '<span class="tb-sec-title">Servers</span><span class="tb-sec-count">' + servers.length + '</span>' +
    '<svg class="tb-sec-chev" viewBox="0 0 16 16"><polyline points="4 6 8 10 12 6"/></svg></button>' +
    '<div class="tb-sec-body"><div class="tb-sec-clip">' + rows.join('') + '</div></div></section>';
}

function renderServerSheet() {
  const { server, title, busy, error } = serverView;
  const status = server?.status;
  const waiting = busy || status === 'starting' || status === 'stopping';
  document.getElementById('server-title').textContent = title;
  let html = '<div class="server-state' + (error || status === 'failed' ? ' bad' : '') + '" role="status">' + (waiting ? SERVER_SPIN : '') + esc(error || busy || serverStatusText(server)) + '</div>';
  if (server?.log?.length) html += '<pre class="server-log">' + esc(server.log.join('\n')) + '</pre>';
  html += '<div class="server-buttons">';
  if (!busy) {
    if (status === 'running') html += '<a class="s-btn primary" href="' + esc(server.url) + '" target="_blank" rel="noopener">Open</a>';
    if (!status) html += '<button type="button" class="s-btn primary" data-server-act="start">Start server</button>';
    if (status === 'failed') html += '<button type="button" class="s-btn primary" data-server-act="start">Try again</button>';
    if (status === 'mac') html += '<button type="button" class="s-btn primary" data-server-act="start">Restart for the phone</button>';
    if (['running', 'starting', 'mac'].includes(status)) html += '<button type="button" class="s-btn danger" data-server-act="stop">Stop server</button>';
    if (status === 'failed') html += '<button type="button" class="s-btn" data-server-act="stop">Remove from list</button>';
  }
  html += '<button type="button" class="s-btn" onclick="closeServerSheet()">Close</button></div>';
  const body = document.getElementById('server-body');
  if (body.dataset.html === html) return;
  body.dataset.html = html;
  body.innerHTML = html;
}

async function refreshServerSheet() {
  const view = serverView;
  if (!view) return;
  if (!view.busy) {
    try {
      const found = await serverRequest('find', view.target);
      if (serverView !== view || view.busy) return;
      view.server = found.server;
      renderServerSheet();
    } catch {}
  }
  if (serverView !== view) return;
  clearTimeout(serverTimer);
  serverTimer = setTimeout(refreshServerSheet, 2000);
}

function openServerSheet(target, title, server = null, busy = '') {
  serverView = { target, title, server, busy, error: '' };
  renderServerSheet();
  serverSheet.classList.add('open');
}

window.openThreadServer = async () => {
  if (!openItem) return;
  openServerSheet({ provider: openItem.provider, sessionId: openItem.id }, openItem.issue?.title || openItem.worktree || openItem.repoName || 'Server', null, 'Checking …');
  serverView.busy = '';
  await refreshServerSheet();
};

window.closeServerSheet = () => {
  serverView = null;
  clearTimeout(serverTimer);
  serverSheet.classList.remove('open');
  if (openItem) void updateServerButton(openItem);
};

document.getElementById('server-body').addEventListener('click', async (event) => {
  const action = event.target.closest('[data-server-act]')?.dataset.serverAct;
  const view = serverView;
  if (!action || !view || view.busy) return;
  view.error = '';
  view.busy = action === 'start' ? 'Starting …' : 'Stopping …';
  renderServerSheet();
  try {
    const result = await serverRequest(action, action === 'stop' ? { id: view.server.id } : view.target);
    view.server = action === 'start' ? result.server : { ...view.server, status: 'stopping' };
    if (action === 'stop' && serverView === view) return closeServerSheet();
  } catch (err) {
    view.error = err.message;
  } finally {
    view.busy = '';
  }
  if (serverView === view) renderServerSheet();
});

/** Shows the phone button only in threads whose folder has something to run. */
async function updateServerButton(item) {
  const button = document.getElementById('thread-server-btn');
  if (item.draft || threadParents.length) {
    button.hidden = true;
    return;
  }
  try {
    const found = await serverRequest('find', { provider: item.provider, sessionId: item.id });
    if (!openItem || openItem.id !== item.id) return;
    button.hidden = !found.available;
    button.classList.toggle('serving', found.server?.status === 'running');
  } catch {}
}
`;
