// A new thread is a chat that has not started yet: write first, and the session starts with the first message.
export const NEW_THREAD_CSS = String.raw`
#screen-thread.draft #mode-btn, #screen-thread.draft #thread-action-btn, #screen-thread.draft #th-logo { display: none !important; }
.draft-page { display: grid; gap: 10px; margin-top: auto; }
.draft-agents { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); padding: 4px; border-radius: 20px; background: var(--surface); }
.draft-thumb { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc((100% - 8px) / 3); border-radius: 16px; background: var(--surface-2); box-shadow: inset 0 0 0 0.5px var(--sep-strong); transition: transform 320ms var(--ease); }
.draft-agent { appearance: none; position: relative; display: grid; justify-items: center; gap: 7px; min-width: 0; padding: 14px 6px 12px; border: 0; background: transparent; color: var(--text-2); font: 500 14px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; letter-spacing: -0.01em; cursor: pointer; transition: transform 160ms var(--ease), color 200ms ease-out; }
.draft-agent:active { transform: scale(0.96); }
.draft-agent[aria-checked="true"] { color: var(--text); }
.draft-agent img { width: 26px; height: 26px; object-fit: contain; opacity: 0.55; transition: opacity 200ms ease-out; }
.draft-agent[aria-checked="true"] img { opacity: 1; }
.draft-left { font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; min-height: 15px; }
.draft-left.ok { color: var(--text-2); }
.draft-left.warn { color: var(--warn); }
.draft-left.bad { color: var(--bad); }
.draft-options { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.draft-option { appearance: none; display: flex; align-items: center; gap: 8px; min-width: 0; height: 48px; padding: 0 14px; border: 0; border-radius: 16px; background: var(--surface); color: var(--text); font: 500 14px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; letter-spacing: -0.01em; cursor: pointer; transition: transform 160ms var(--ease), background 160ms ease-out; }
.draft-option:active { transform: scale(0.975); background: var(--surface-2); }
.draft-option span { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; }
.draft-option svg { flex: none; width: 18px; height: 18px; stroke: var(--text-2); fill: none; stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round; }
.draft-option svg:last-child { width: 12px; height: 12px; stroke-width: 2.2; }
.folder-list { max-height: 56vh; max-height: 56dvh; margin-bottom: 0; }
.folder-list .model-option { min-height: 54px; }
.folder-list .model-option span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.folder-list small { display: block; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; font-weight: 400; color: var(--text-2); }
@media (prefers-reduced-motion: reduce) { .draft-thumb, .draft-agent, .draft-agent img, .draft-option { transition: none; } }
`;

export const NEW_THREAD_JS = String.raw`
const AGENTS = ['claude', 'codex', 'agy'];
const AGENT_NAMES = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' };
const FOLDER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4.5l2 2.5H19a2 2 0 0 1 2 2z"/></svg>';
const MODEL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/></svg>';
const DOWN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
let folders = [];

// Unsent text belongs to the thread it was written in.
const unsentTexts = new Map();
const unsentKey = (item) => (item.draft ? 'new' : item.provider + ':' + (item.id || item.tmuxName || ''));
function keepUnsentText() {
  if (!openItem) return;
  if (promptEl.value.trim()) unsentTexts.set(unsentKey(openItem), promptEl.value);
  else unsentTexts.delete(unsentKey(openItem));
}
function showUnsentText(item) {
  promptEl.value = unsentTexts.get(unsentKey(item)) || '';
  autoSizePrompt();
}

// The last agent, folder and model per agent are the best guess for the next thread.
function lastChoices() {
  try { return JSON.parse(localStorage.getItem('new-thread')) || {}; } catch { return {}; }
}
function rememberChoices(item) {
  const saved = lastChoices();
  const models = { ...saved.models, [item.provider]: { model: item.model, effort: item.effort } };
  try { localStorage.setItem('new-thread', JSON.stringify({ provider: item.provider, cwd: item.rawCwd, models })); } catch {}
}

function setDraftModel(item, model, effort) {
  const cat = MODEL_CATALOG[item.provider];
  const chosen = cat.models.find((m) => m.id === model) || cat.models.find((m) => m.id === cat.defaultModel) || cat.models[0];
  item.model = chosen.id;
  item.effort = [effort, cat.defaultEffort].find((level) => chosen.efforts.includes(level)) || chosen.efforts[0] || '';
  item.modelLabel = [chosen.label, item.effort].filter(Boolean).join(' · ');
}

function setDraftAgent(item, provider) {
  item.provider = provider;
  const saved = lastChoices().models?.[provider];
  setDraftModel(item, saved?.model, saved?.effort);
}

const folderName = (cwd) => (cwd === '~' ? 'Home' : String(cwd).split('/').filter(Boolean).at(-1) || cwd);

window.openNewThread = () => {
  if (navAnimation) return;
  const saved = lastChoices();
  const item = { id: 'draft', draft: true, kind: 'main', title: 'New thread', status: 'active', resumable: true, children: [], rawCwd: saved.cwd || '', cwd: saved.cwd || '' };
  setDraftAgent(item, AGENTS.includes(saved.provider) ? saved.provider : 'claude');
  void openThread(item, []);
  // iOS only opens the keyboard while the tap is still being handled.
  promptEl.focus({ preventScroll: true });
  void refreshModelCatalog(() => {
    if (!openItem?.draft) return;
    setDraftModel(openItem, openItem.model, openItem.effort);
    updateDraft();
  });
  if (!lastUsageData || Date.now() - lastUsageAt > 30_000) fetchUsage(false);
  void loadFolders();
};

async function loadFolders() {
  try {
    const r = await fetch('/api/folders');
    if (!r.ok) return;
    folders = (await r.json()).folders;
  } catch { return; }
  if (!openItem?.draft) return;
  if (!folders.includes(openItem.rawCwd)) openItem.rawCwd = openItem.cwd = folders[0];
  updateDraft();
}

function showDraft() {
  let html = '<div class="draft-page"><div class="draft-agents" role="radiogroup" aria-label="Agent"><i class="draft-thumb"></i>';
  for (const provider of AGENTS) {
    html += '<button type="button" class="draft-agent" role="radio" data-agent="' + provider + '"><img src="' + LOGOS[provider] + '" alt=""><span>' + AGENT_NAMES[provider] + '</span><span class="draft-left"></span></button>';
  }
  html += '</div><div class="draft-options">' +
    '<button type="button" class="draft-option" id="draft-folder" onclick="openFolders()" aria-label="Folder">' + FOLDER_ICON + '<span></span>' + DOWN_ICON + '</button>' +
    '<button type="button" class="draft-option" id="draft-model" onclick="openModelModal()" aria-label="Model">' + MODEL_ICON + '<span></span>' + DOWN_ICON + '</button></div></div>';
  chatEl.innerHTML = html;
  for (const button of chatEl.querySelectorAll('.draft-agent')) {
    // Keeps the keyboard up while choosing.
    button.addEventListener('pointerdown', (e) => e.preventDefault());
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!openItem?.draft) return;
      setDraftAgent(openItem, button.dataset.agent);
      updateDraft();
    });
  }
  updateDraft();
}

function updateDraft() {
  const page = chatEl.querySelector('.draft-page');
  if (!page || !openItem?.draft) return;
  page.querySelector('.draft-thumb').style.transform = 'translateX(' + AGENTS.indexOf(openItem.provider) * 100 + '%)';
  for (const button of page.querySelectorAll('.draft-agent')) {
    const quota = providerQuotaSummary(button.dataset.agent);
    button.setAttribute('aria-checked', String(button.dataset.agent === openItem.provider));
    const left = button.querySelector('.draft-left');
    left.className = 'draft-left ' + quota.cls;
    left.textContent = quota.text;
  }
  page.querySelector('#draft-folder span').textContent = openItem.rawCwd ? folderName(openItem.rawCwd) : '';
  page.querySelector('#draft-model span').textContent = openItem.modelLabel;
}

window.openFolders = () => {
  if (!openItem?.draft) return;
  promptEl.blur();
  const list = document.getElementById('folder-list');
  list.replaceChildren(...folders.map((cwd) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'model-option';
    option.setAttribute('role', 'radio');
    option.setAttribute('aria-checked', String(cwd === openItem.rawCwd));
    option.innerHTML = '<span>' + esc(folderName(cwd)) + '<small>' + esc(cwd) + '</small></span>' + CHECK_ICON;
    option.onclick = () => {
      openItem.rawCwd = openItem.cwd = cwd;
      updateDraft();
      closeFolders();
    };
    return option;
  }));
  document.getElementById('folder-sheet').classList.add('open');
};
window.closeFolders = () => document.getElementById('folder-sheet').classList.remove('open');

// Starts the session behind a draft. The open item becomes the real thread, so the screen carries on.
async function startDraft(item) {
  const r = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: item.provider, model: item.model, effort: item.effort, cwd: item.rawCwd || undefined }),
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok || !result.name) throw new Error(result.error || 'Could not start the thread.');
  rememberChoices(item);
  unsentTexts.delete('new');
  Object.assign(item, { draft: false, id: 'tmux:' + result.name, tmuxName: result.name, title: 'New ' + AGENT_NAMES[item.provider] + ' session', cwd: result.cwd || item.cwd });
  if (openItem === item) {
    const logo = document.getElementById('th-logo');
    logo.src = LOGOS[item.provider];
    logo.style.display = 'block';
    document.getElementById('th-title').textContent = item.title;
    document.getElementById('thread-action-btn').hidden = false;
    updateThreadModelHeader(item);
    threadScreen().classList.remove('draft');
  }
  fetchThreads(true);
}
`;
