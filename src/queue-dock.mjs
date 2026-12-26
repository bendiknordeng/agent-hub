// The queue above the composer. String.raw keeps the browser code free of double escaping.
export const QUEUE_CSS = String.raw`
.queue-dock { flex: none; padding: 8px 12px 0; background: var(--bg); }
.queue-dock[hidden] { display: none; }
.queue-dock + .composer { border-top: 0; }
.queue-card { overflow: hidden; border: 0.5px solid var(--sep-strong); border-radius: 18px; background: var(--surface); }
.queue-top { display: flex; align-items: center; justify-content: space-between; min-height: 36px; padding: 0 4px 0 14px; font-size: 12.5px; font-weight: 500; color: var(--text-2); }
.queue-top button { appearance: none; min-height: 36px; padding: 0 12px; border: 0; background: transparent; color: var(--blue); font: 500 13px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; cursor: pointer; }
.queue-rows { position: relative; max-height: 30vh; max-height: 30dvh; overflow-y: auto; overscroll-behavior: contain; }
.queue-row { position: relative; display: flex; align-items: center; min-height: 48px; background: var(--surface); border-top: 0.5px solid var(--sep); transition: opacity 180ms ease-out, background 180ms ease-out; }
.queue-row.sending { opacity: 0.5; pointer-events: none; }
.queue-row.editing { background: var(--surface-2); }
.queue-row.dragging { z-index: 2; background: var(--surface-2); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55); }
.queue-row button { appearance: none; flex: none; display: grid; place-items: center; width: 44px; height: 48px; padding: 0; border: 0; background: transparent; color: var(--text-2); cursor: pointer; transition: transform 160ms var(--ease), color 160ms ease-out; }
.queue-row button:active { transform: scale(0.88); color: var(--text); }
.queue-row button[hidden] { display: none; }
.queue-row svg { width: 19px; height: 19px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.queue-row .queue-grip { width: 34px; color: var(--text-3); touch-action: none; cursor: grab; }
.queue-row .queue-text { display: block; place-items: normal; flex: 1; min-width: 0; height: auto; min-height: 48px; padding: 8px 4px 8px 14px; color: var(--text); font: 400 15px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; text-align: left; }
.queue-row .queue-grip:not([hidden]) + .queue-text { padding-left: 0; }
.queue-row .queue-text:active { transform: none; }
.queue-text span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; }
.queue-text small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.3; color: var(--text-2); }
.queue-text small:empty { display: none; }
.queue-text small.bad { color: var(--red, #ff453a); }
.queue-row .queue-send { color: var(--blue); }
`;

export const QUEUE_JS = String.raw`
const queueDock = document.getElementById('queue-dock');
const queueRows = document.getElementById('queue-rows');
const QUEUE_ICONS = {
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h14"/></svg>',
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>',
  remove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',
};
const ATTACHED = /^(?:See (?:image|attachment \((.+?)\))|Page on my screen): .+$/;
let outbox = { rev: 0, paused: false, items: [] };
let outboxWrites = 0;
let queueEdit = null;
let queueUndo = null;
let queueDrag = null;
let queueBlock = '';

const threadRef = (item) => ({ tmuxName: item.tmuxName, provider: item.provider, sessionId: item.id, cwd: item.rawCwd, title: item.title });
const willQueue = () => lastChatBusy || Boolean(activeInteractivePrompt) || (outbox.items.length > 0 && !outbox.paused);

function splitAttachments(text) {
  const lines = String(text).split('\n');
  return {
    body: lines.filter((line) => !ATTACHED.test(line)).join('\n').trim(),
    files: lines.filter((line) => ATTACHED.test(line)),
  };
}

function attachedName(line) {
  if (line.startsWith('Page on my screen: ')) return line.replace(/^.*https?:\/\/[^/]+/, '').split(/[?#]/)[0] || '/';
  return line.match(ATTACHED)[1] || 'Image';
}

function queueLabel(text) {
  const { body, files } = splitAttachments(text);
  const names = files.map(attachedName).join(', ');
  return { body: body || names, note: body ? names : '' };
}

// An answer older than what is on screen, or one that arrives mid-change, would make the list jump back.
function applyOutbox(next, item) {
  if (!next || openItem !== item || outboxWrites || queueDrag || next.rev < outbox.rev) return;
  outbox = next;
  if (queueEdit && !outbox.items.some((entry) => entry.id === queueEdit.id)) finishQueueEdit();
  renderQueueDock();
}

function resetQueueDock() {
  if (queueEdit) {
    if (openItem) void queueRequest(openItem, { action: 'release', id: queueEdit.id }).catch(() => {});
    finishQueueEdit();
  }
  clearTimeout(queueUndo?.timer);
  queueUndo = null;
  queueDrag = null;
  queueBlock = '';
  outbox = { rev: 0, paused: false, items: [] };
  queueRows.replaceChildren();
  queueDock.hidden = true;
}

async function queueRequest(item, change) {
  const r = await fetch('/api/threads/outbox', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...threadRef(item), ...change }),
  });
  const result = await r.json().catch(() => ({}));
  if (!result.outbox) throw new Error(result.error || 'Could not reach the hub.');
  return result;
}

// The list changes at once; the hub's answer then decides.
async function changeQueue(change, apply) {
  const item = openItem;
  if (!item) return;
  apply(outbox);
  renderQueueDock();
  outboxWrites += 1;
  let result = null;
  try {
    result = await queueRequest(item, change);
  } catch (err) {
    result = { error: err.message };
  }
  outboxWrites -= 1;
  if (result.outbox) applyOutbox(result.outbox, item);
  else if (openItem === item) outbox.rev = 0;
  if (result.error && openItem === item) alert(result.error);
  scheduleChatPoll(150);
}

function queueHeading() {
  if (queueUndo) return 'Removed';
  if (outbox.paused) return 'Queue paused';
  if (queueBlock === 'prompt') return 'Queued · waiting for your answer';
  if (queueBlock === 'closed') return 'Queued · session closed';
  return 'Queued';
}

function buildQueueRow(id) {
  const row = document.createElement('div');
  row.className = 'queue-row';
  row.dataset.id = id;
  row.innerHTML = '<button type="button" class="queue-grip" aria-label="Move">' + QUEUE_ICONS.grip + '</button>' +
    '<button type="button" class="queue-text" aria-label="Edit"><span></span><small></small></button>' +
    '<button type="button" class="queue-send" aria-label="Send now">' + QUEUE_ICONS.send + '</button>' +
    '<button type="button" class="queue-remove">' + QUEUE_ICONS.remove + '</button>';
  row.querySelector('.queue-text').onclick = () => startQueueEdit(id);
  row.querySelector('.queue-send').onclick = () => sendQueued(id);
  row.querySelector('.queue-remove').onclick = () => { if (queueEdit?.id === id) cancelQueueEdit(); else removeQueued(id); };
  row.querySelector('.queue-grip').addEventListener('pointerdown', (e) => startQueueDrag(e, row));
  return row;
}

function renderQueueDock() {
  const wasHidden = queueDock.hidden;
  const existing = new Map([...queueRows.children].map((row) => [row.dataset.id, { row, top: row.offsetTop }]));
  const rows = outbox.items.map((item) => {
    const row = existing.get(item.id)?.row || buildQueueRow(item.id);
    const editing = queueEdit?.id === item.id;
    const { body, note } = queueLabel(item.text);
    const small = row.querySelector('small');
    row.querySelector('.queue-text span').textContent = body;
    let status = note;
    if (item.held) status = 'On hold';
    if (editing) status = 'Editing';
    if (item.sending) status = 'Sending …';
    if (item.error) status = item.error;
    small.textContent = status;
    small.classList.toggle('bad', Boolean(item.error));
    row.classList.toggle('sending', Boolean(item.sending));
    row.classList.toggle('editing', editing);
    row.querySelector('.queue-grip').hidden = outbox.items.length < 2;
    row.querySelector('.queue-send').hidden = editing;
    row.querySelector('.queue-remove').setAttribute('aria-label', editing ? 'Cancel edit' : 'Remove');
    return row;
  });
  // Moving a node that already sits right would drop its focus and any tap in progress.
  for (const { row } of existing.values()) if (!rows.includes(row)) row.remove();
  rows.forEach((row, i) => { if (queueRows.children[i] !== row) queueRows.insertBefore(row, queueRows.children[i] || null); });
  queueDock.hidden = !rows.length && !queueUndo;
  document.getElementById('queue-title').textContent = queueHeading();
  const action = document.getElementById('queue-action');
  action.textContent = 'Pause';
  if (outbox.paused) action.textContent = 'Resume';
  if (queueUndo) action.textContent = 'Undo';
  if (queueDock.hidden) return;
  if (wasHidden) {
    animate(queueDock, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 280);
    return;
  }
  for (const row of rows) {
    const before = existing.get(row.dataset.id);
    if (!before) animate(row, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 280);
    else if (before.top !== row.offsetTop) animate(row, [{ transform: 'translateY(' + (before.top - row.offsetTop) + 'px)' }, { transform: 'none' }], 280);
  }
}

window.queueHeaderAction = () => {
  if (queueUndo) {
    const { item, index, timer } = queueUndo;
    clearTimeout(timer);
    queueUndo = null;
    void changeQueue({ action: 'restore', text: item.text, index }, (box) => box.items.splice(index, 0, item));
    return;
  }
  const pause = !outbox.paused;
  void changeQueue({ action: pause ? 'pause' : 'resume' }, (box) => { box.paused = pause; });
};

function removeQueued(id) {
  const index = outbox.items.findIndex((item) => item.id === id);
  if (index < 0) return;
  clearTimeout(queueUndo?.timer);
  const timer = setTimeout(() => { queueUndo = null; renderQueueDock(); }, 6000);
  queueUndo = { item: outbox.items[index], index, timer };
  void changeQueue({ action: 'remove', id }, (box) => box.items.splice(index, 1));
}

function sendQueued(id) {
  void changeQueue({ action: 'send', id }, (box) => {
    const item = box.items.find((entry) => entry.id === id);
    if (item) item.sending = true;
  });
}

function startQueueEdit(id) {
  const item = outbox.items.find((entry) => entry.id === id);
  if (!item || item.sending || item.local) return;
  if (queueEdit?.id === id) { promptEl.focus(); return; }
  if (queueEdit) cancelQueueEdit();
  const { body, files } = splitAttachments(item.text);
  queueEdit = { id, files, draft: promptEl.value };
  promptEl.value = body;
  autoSizePrompt();
  promptEl.focus();
  void changeQueue({ action: 'hold', id }, () => { item.held = true; });
}

function finishQueueEdit() {
  promptEl.value = queueEdit.draft;
  queueEdit = null;
  autoSizePrompt();
}

function cancelQueueEdit() {
  const { id } = queueEdit;
  finishQueueEdit();
  void changeQueue({ action: 'release', id }, (box) => {
    const item = box.items.find((entry) => entry.id === id);
    if (item) item.held = false;
  });
}

function saveQueueEdit(typed) {
  const { id, files } = queueEdit;
  const text = [splitAttachments(typed).body, [...files, ...splitAttachments(typed).files].join('\n')].filter(Boolean).join('\n\n');
  if (!text) return;
  finishQueueEdit();
  void changeQueue({ action: 'edit', id, text }, (box) => {
    const item = box.items.find((entry) => entry.id === id);
    if (item) Object.assign(item, { text, held: false, error: '' });
  });
}

function startQueueDrag(e, row) {
  if (outbox.items.length < 2 || queueDrag) return;
  e.preventDefault();
  const grip = e.currentTarget;
  const rows = [...queueRows.children];
  const from = rows.indexOf(row);
  const tops = rows.map((el) => el.offsetTop);
  const height = row.offsetHeight;
  let to = from;
  queueDrag = row;
  try { grip.setPointerCapture(e.pointerId); } catch {}
  row.classList.add('dragging');
  for (const el of rows) if (el !== row) el.style.transition = 'transform 220ms ' + EASE;
  const move = (ev) => {
    const last = rows.length - 1;
    const dy = Math.max(-tops[from], Math.min(tops[last] + rows[last].offsetHeight - height - tops[from], ev.clientY - e.clientY));
    row.style.transform = 'translateY(' + dy + 'px)';
    const middle = tops[from] + dy + height / 2;
    to = from;
    rows.forEach((el, i) => {
      const center = tops[i] + el.offsetHeight / 2;
      if (i > from && middle > center - height / 2) to = Math.max(to, i);
      if (i < from && middle < center + height / 2) to = Math.min(to, i);
    });
    rows.forEach((el, i) => {
      if (el === row) return;
      let shift = 0;
      if (i > from && i <= to) shift = -height;
      if (i < from && i >= to) shift = height;
      el.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
    });
  };
  const end = (ev) => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('pointercancel', end);
    row.classList.remove('dragging');
    for (const el of rows) { el.style.transition = ''; el.style.transform = ''; }
    queueDrag = null;
    if (ev.type === 'pointercancel' || to === from) return;
    // The rows already stand in their new places, so put the nodes there before the redraw compares positions.
    const others = rows.filter((el) => el !== row);
    others.splice(to, 0, row);
    queueRows.replaceChildren(...others);
    const id = row.dataset.id;
    void changeQueue({ action: 'move', id, index: to }, (box) => {
      const item = box.items.splice(box.items.findIndex((entry) => entry.id === id), 1)[0];
      box.items.splice(to, 0, item);
    });
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

// The chat is not fetched while the terminal is open, so the queue asks for itself.
setInterval(async () => {
  const item = openItem;
  if (!item || viewMode !== 'raw' || !outbox.items.length || document.hidden) return;
  try {
    const result = await queueRequest(item, { action: 'view' });
    applyOutbox(result.outbox, item);
  } catch {}
}, 2000);

let sendChain = Promise.resolve();
let localId = 0;

// Shown the moment you press send. Messages go to the hub one after another, in the order they were written.
// The complete text may arrive later, such as when a picture of the page is on its way.
function sendThreadMessage(item, text, complete = text) {
  const here = openItem === item;
  const queued = here && willQueue();
  const echo = { text, state: 'sending' };
  const local = { id: 'local-' + (localId += 1), text, local: true, sending: true };
  if (queued) {
    outbox.items.push(local);
    outboxWrites += 1;
    renderQueueDock();
    queueRows.scrollTop = queueRows.scrollHeight;
  } else if (here && chatSupported && viewMode === 'chat') showSending(echo);

  const run = sendChain.then(async () => {
    let result = {};
    try {
      const fullText = await complete;
      echo.text = fullText;
      local.text = fullText;
      if (item.draft) await startDraft(item);
      const response = await fetch('/api/threads/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...threadRef(item), text: fullText, enter: true, busy: queued }),
      });
      result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || 'Could not send message.');
    } finally {
      if (queued) outboxWrites -= 1;
      if (openItem === item) {
        outbox.items = outbox.items.filter((entry) => entry !== local);
        if (!result.ok || result.queued) pendingEcho = pendingEcho.filter((entry) => entry !== echo);
        else if (queued && chatSupported && viewMode === 'chat') showSending(echo);
        if (result.outbox && !outboxWrites) applyOutbox(result.outbox, item);
        renderQueueDock();
        if (item.draft) showDraft();
        lastChatSig = '';
        lastBaseSig = '';
        scheduleChatPoll(250);
      }
    }
    if (result.tmuxName) item.tmuxName = result.tmuxName;
  });
  sendChain = run.catch(() => {});
  return run;
}

function showSending(echo) {
  chatEl.querySelector('.empty-msg, .skeleton, .draft-page')?.remove();
  const before = chatSnapshot();
  pendingEcho.push(echo);
  lastChatSig = '';
  const msg = document.createElement('div');
  msg.className = 'msg user sending';
  msg.innerHTML = '<div class="msg-bubble">' + renderMdLite(echo.text) + '</div>';
  const status = document.createElement('div');
  status.className = 'work-card';
  status.innerHTML = '<div class="work-top"><i class="dot live"></i><span>' + (lastChatPendingSession ? 'Starting session …' : 'Sending …') + '</span></div>';
  chatEl.append(msg, status);
  animateChatChange(before);
  scrollToBottom(true);
}
`;
