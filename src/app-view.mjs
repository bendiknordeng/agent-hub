// The web app a thread works on, shown full screen inside Agent Hub. A floating button opens the message field over it.
export const APP_VIEW_CSS = String.raw`
.menu-btn.app-up { color: var(--text); }
.row-app { appearance: none; flex: none; align-self: center; display: grid; place-items: center; width: 44px; height: 44px; margin: -8px 0; padding: 0; border: 0; background: transparent; color: var(--blue); cursor: pointer; transition: transform 160ms var(--ease); }
.row-app:active { transform: scale(0.9); }
.row-app svg { width: 21px; height: 21px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
#app-view { position: fixed; inset: 0; z-index: 50; box-sizing: border-box; padding-top: env(safe-area-inset-top); background: #000; visibility: hidden; opacity: 0; transform: translateY(24px) scale(0.98); pointer-events: none; transition: transform 300ms var(--ease), opacity 200ms ease-out, visibility 0s 300ms; }
#app-view.open { visibility: visible; opacity: 1; transform: none; pointer-events: auto; transition: transform 340ms var(--ease), opacity 200ms ease-out, visibility 0s; }
#app-view.cover { padding-top: 0; }
#app-frames { position: relative; width: 100%; height: 100%; }
#app-frames iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: #000; }
#app-frames iframe:not(.shown) { visibility: hidden; }
#app-wait { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; gap: 14px; padding: 32px; background: #000; color: var(--text-2); font-size: 15px; text-align: center; transition: opacity 200ms ease-out; }
#app-wait[hidden] { display: none; }
#app-wait .tb-spin { width: 22px; height: 22px; }
#app-wait strong { color: var(--text); font-size: 17px; font-weight: 600; }
#app-wait pre { box-sizing: border-box; width: 100%; max-height: 40dvh; margin: 0; padding: 12px; overflow: auto; border-radius: 12px; background: var(--surface); font: 11.5px/1.5 ui-monospace, "SF Mono", Menlo, monospace; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; }
#app-wait small { max-width: 100%; overflow: hidden; color: var(--text-3); font-size: 12px; white-space: nowrap; text-overflow: ellipsis; }
#app-bubble { position: absolute; top: 0; left: 0; display: grid; width: 50px; overflow: hidden; border: 0.5px solid rgba(255, 255, 255, 0.2); border-radius: 25px; background: rgba(24, 25, 31, 0.86); -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35); touch-action: none; }
#app-view #app-bubble.settling { transition: transform 280ms var(--ease); }
#app-bubble button { appearance: none; position: relative; display: grid; place-items: center; width: 100%; height: 50px; padding: 0; border: 0; background: transparent; color: #fff; touch-action: none; cursor: pointer; }
#app-bubble button:active { background: rgba(255, 255, 255, 0.12); }
#app-bubble button + button { border-top: 0.5px solid rgba(255, 255, 255, 0.16); }
#app-bubble svg { width: 22px; height: 22px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
#app-back i { position: absolute; top: 9px; right: 9px; width: 11px; height: 11px; border-radius: 50%; border: 2px solid #18191f; background: var(--blue); opacity: 0; transform: scale(0.4); transition: opacity 160ms ease-out, transform 220ms var(--ease); }
#app-back.working i { opacity: 1; transform: none; background: var(--green, #30d158); }
#app-back.answered i { opacity: 1; transform: none; }
/* Chat over the app: the thread's own composer as one floating card. Its shape stays the same while writing and dictating. */
#app-chat { display: none; }
body.app-chat #screen-thread { z-index: 55; padding-bottom: 0 !important; background: transparent; visibility: hidden; pointer-events: none; }
body.app-chat #screen-thread * { pointer-events: none; }
body.app-chat #thread-menu, body.app-chat #keys-row { display: none; }
#screen-thread.over-app #thread-dock { visibility: visible; margin: 0 10px max(10px, env(safe-area-inset-bottom)); padding: 8px; border: 0.5px solid rgba(255, 255, 255, 0.16); border-radius: 26px; background: rgba(24, 25, 31, 0.94); -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.32); color: #fff; transform-origin: var(--app-chat-from, 100%) 100%; animation: app-chat-in 240ms var(--ease); }
html.kb-open #screen-thread.over-app #thread-dock { margin-bottom: 8px; }
#screen-thread.over-app.leaving #thread-dock { opacity: 0; transform: translateY(10px) scale(0.94); transition: opacity 140ms ease-out, transform 160ms ease-out; }
@keyframes app-chat-in { from { opacity: 0; transform: translateY(14px) scale(0.94); } }
body.app-chat #screen-thread #thread-dock, body.app-chat #thread-dock :is(button, textarea, .attach-preview) { pointer-events: auto; }
.over-app #app-chat { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 8px; padding: 0 2px 4px 4px; }
#app-chat button { appearance: none; border: 0; background: transparent; color: rgba(255, 255, 255, 0.6); font: 500 13px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; cursor: pointer; }
#app-chat svg { flex: none; width: 17px; height: 17px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
#app-chat-title { padding: 6px 0 0 8px; min-width: 0; }
#app-chat-title span { min-width: 0; overflow: hidden; color: #fff; font-size: 14px; font-weight: 600; line-height: 1.3; white-space: nowrap; text-overflow: ellipsis; }
#app-chat-title[hidden] { display: none; }
#app-chat-title:not([hidden]) ~ #app-chat-page { grid-row: 2; height: 30px; }
#app-chat-title:not([hidden]) ~ #app-chat-close { grid-area: 1 / 2 / 3 / 3; }
#app-chat-page { justify-self: start; max-width: 100%; display: flex; align-items: center; gap: 7px; min-width: 0; height: 34px; padding: 0 8px; }
#app-chat-page span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#app-chat #app-chat-page[aria-pressed="true"] { color: #fff; }
#app-chat #app-chat-page[aria-pressed="true"] svg { color: #4aa3ff; }
#app-chat-page[aria-pressed="false"] span { text-decoration: line-through; }
#app-chat-close { flex: none; display: grid; place-items: center; width: 40px; height: 34px; padding: 0; }
.over-app .compose-input { display: flex; flex-direction: column-reverse; }
.over-app .capsule { flex-direction: row; align-items: flex-end; gap: 0; min-height: 44px; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; }
.over-app .composer-tools { display: contents; }
.over-app .composer-left { order: -1; }
.over-app .composer-right { gap: 6px; padding: 2px; }
.over-app .act-btn { width: 40px; height: 44px; color: rgba(255, 255, 255, 0.7); }
.over-app .prompt-input { flex: 1; min-width: 0; max-height: 132px; margin: 0 4px 8px 0; padding: 2px 0; color: #fff; }
.over-app .prompt-input::placeholder { color: rgba(255, 255, 255, 0.45); }
.over-app .mic-btn, .over-app .send-circle { width: 40px; height: 40px; }
.over-app .mic-btn { background: rgba(255, 255, 255, 0.12); color: #fff; }
.over-app .mic-btn.pressed, .over-app .mic-btn[aria-expanded="true"] { background: #e5483d; color: #fff; }
.over-app .send-circle { background: var(--blue); color: #fff; transition: opacity 160ms ease-out; }
.over-app:has(#prompt:placeholder-shown):not(:has(#attach-preview.show)) .send-circle { opacity: 0.35; }
.over-app .attach-preview { padding: 2px 4px 8px; }
.over-app .voice-panel { position: static; display: none; width: 100%; margin-bottom: 8px; padding: 10px; border-radius: 18px; background: rgba(255, 255, 255, 0.07); box-shadow: none; transform: none; transition: none; }
.over-app .voice-panel.show { display: grid; }
.over-app .voice-panel::after { display: none; }
/* The queue as its own card above the message field */
.over-app #queue-dock:not([hidden]) { --surface: transparent; --surface-2: rgb(54, 55, 64); visibility: visible; margin: 0 10px 8px; padding: 0; border: 0.5px solid rgba(255, 255, 255, 0.16); border-radius: 22px; background: rgba(24, 25, 31, 0.94); -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.32); overflow: hidden; }
.over-app .queue-card { border: 0; }
.over-app.leaving #queue-dock { opacity: 0; transition: opacity 140ms ease-out; }
body.app-chat #screen-thread :is(#queue-dock, .queue-rows, #queue-action, .queue-row:not(.sending) button) { pointer-events: auto; }
#app-back.queued i { top: 6px; right: 5px; display: grid; place-items: center; box-sizing: border-box; width: auto; min-width: 18px; height: 18px; padding: 0 5px; border: 0; border-radius: 9px; background: var(--blue); color: #fff; font: 600 11px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; opacity: 1; transform: none; }
#app-bubble { transition: opacity 160ms ease-out; }
body.app-chat #app-bubble { opacity: 0; pointer-events: none; }
#app-back .app-sent { display: none; }
#app-back.sent svg { display: none; }
#app-back.sent .app-sent { display: block; color: #4ade80; }

/* The agent's answer, as a notification over the app */
#app-reply { position: absolute; top: calc(env(safe-area-inset-top) + 8px); left: 10px; right: 10px; padding: 13px 16px; border: 0.5px solid rgba(255, 255, 255, 0.16); border-radius: 22px; background: rgba(24, 25, 31, 0.94); -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.32); color: #fff; font: 15px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; text-align: left; overflow-wrap: anywhere; touch-action: none; cursor: pointer; opacity: 0; visibility: hidden; transform: translateY(-24px); transition: transform 300ms var(--ease), opacity 180ms ease-out, visibility 0s 300ms; }
#app-reply.show { opacity: 1; visibility: visible; transform: none; transition: transform 340ms var(--ease), opacity 180ms ease-out, visibility 0s; }
#app-reply span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 4; }
@media (prefers-reduced-motion: reduce) { #screen-thread.over-app #thread-dock { animation: none; } #screen-thread.over-app.leaving #thread-dock, #app-reply, #app-reply.show, #app-view, #app-view.open, #app-bubble.settling { transition: none; } }
`;

const APP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.8 18.4h2.4"/></svg>';

export const APP_BUTTON_HTML = `<button type="button" class="menu-btn" id="thread-app-btn" onclick="openThreadApp()" aria-label="Open the app" hidden>${APP_ICON}</button>`;

export const APP_VIEW_HTML = `<div id="app-view" role="dialog" aria-label="App" inert>
  <div id="app-frames"></div>
  <div id="app-wait" role="status"></div>
  <button type="button" id="app-reply" aria-label="Open the conversation"><span></span></button>
  <div id="app-bubble">
    <button type="button" id="app-back" aria-label="Write to the agent">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><svg class="app-sent" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><i></i>
    </button>
    <button type="button" id="app-exit" aria-label="Close the app">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>
  </div>
</div>`;

export const APP_CHAT_HTML = `<div id="app-chat">
        <div class="thread-title-line" id="app-chat-title" hidden><img alt=""><span></span></div>
        <button type="button" id="app-chat-page" aria-pressed="true" onclick="toggleAppPage()"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="m4 16.5 4.7-4.6 3.6 3.4 2.6-2.4 5.1 4.6"/></svg><span></span></button>
        <button type="button" id="app-chat-close" onclick="closeAppChat()" aria-label="Hide the message field"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      </div>`;

export const APP_VIEW_JS = String.raw`
const APP_ICON = '${APP_ICON}';
const MAX_APP_FRAMES = 2;
const APP_BACK_SIZE = 50;
const APP_BACK_GAP = 10;
const appView = document.getElementById('app-view');
const appFrames = document.getElementById('app-frames');
const appWait = document.getElementById('app-wait');
const appBack = document.getElementById('app-back');
const appBubble = document.getElementById('app-bubble');
let shownApp = null;
let appTimer = null;

async function appRequest(action, target) {
  const response = await fetch('/api/apps/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(target),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not open the app.');
  return result;
}

function rowAppHtml(thread, idx) {
  if (!thread.appId) return '';
  return '<button type="button" class="row-app" data-app-idx="' + idx + '" aria-label="Open the app">' + APP_ICON + '</button>';
}

function showAppWait({ title = '', detail = '', log = [], retry = false }) {
  const html = (retry ? '' : '<span class="tb-spin" aria-hidden="true"></span>') +
    (title ? '<strong>' + esc(title) + '</strong>' : '') +
    (log.length ? '<pre>' + esc(log.join('\n')) + '</pre>' : '') +
    (detail ? '<small>' + esc(detail) + '</small>' : '') +
    (retry ? '<button type="button" class="s-btn primary" onclick="retryApp()">Try again</button>' : '');
  if (appWait.dataset.html !== html) {
    appWait.dataset.html = html;
    appWait.innerHTML = html;
  }
  appWait.hidden = false;
}

function showAppFrame(app) {
  let frame = appFrames.querySelector('iframe[data-app="' + app.id + '"]');
  if (frame && frame.dataset.url !== app.url) {
    frame.remove();
    frame = null;
  }
  for (const other of appFrames.children) other.classList.toggle('shown', other === frame);
  applyAppLook(frame);
  if (frame) {
    appWait.hidden = true;
    return;
  }
  while (appFrames.children.length >= MAX_APP_FRAMES) appFrames.firstElementChild.remove();
  frame = document.createElement('iframe');
  frame.dataset.app = app.id;
  frame.dataset.url = app.url;
  frame.allow = 'camera; microphone; clipboard-read; clipboard-write; geolocation; fullscreen';
  frame.className = 'shown';
  frame.addEventListener('load', () => {
    if (shownApp?.id === app.id) appWait.hidden = true;
  });
  frame.name = JSON.stringify({ agentHubInsets: appInsets() });
  frame.src = app.url;
  appFrames.append(frame);
}

/** Follows the app until it is up, and again if it stops while it is on screen. */
async function followApp(view, action) {
  clearTimeout(appTimer);
  try {
    const { app } = await appRequest(action, view.target);
    if (shownApp !== view) return;
    if (app) view.id = app.id;
    if (app?.localPort) view.localUrl = 'http://localhost:' + app.localPort;
    if (app?.status === 'running') {
      if (!view.up) showAppFrame(app);
      view.up = true;
    } else if (app?.status === 'failed') {
      view.up = false;
      dropAppFrame(app.id);
      showAppWait({ title: app.error, log: app.log, retry: true });
      return;
    } else if (view.up || !app || app.status === 'mac') {
      view.up = false;
      if (app) dropAppFrame(app.id);
      if (action === 'find') return followApp(view, 'open');
    } else {
      showAppWait({ title: 'Starting the app', detail: app.log[0] || '' });
    }
  } catch (err) {
    if (shownApp !== view) return;
    if (!view.up) {
      showAppWait({ title: err.message, retry: true });
      return;
    }
  }
  appTimer = setTimeout(() => followApp(view, 'find'), view.up ? 6000 : 1200);
}

function dropAppFrame(id) {
  appFrames.querySelector('iframe[data-app="' + id + '"]')?.remove();
}

function openApp(target) {
  shownApp = { target, id: null, up: false };
  document.activeElement?.blur();
  for (const frame of appFrames.children) frame.classList.remove('shown');
  showAppWait({});
  placeAppBubble();
  appBack.classList.remove('answered');
  appView.inert = false;
  appView.classList.add('open');
  void followApp(shownApp, 'open');
}

window.openThreadApp = () => {
  if (openItem) openApp({ provider: openItem.provider, sessionId: openItem.id });
};

window.retryApp = () => {
  if (!shownApp) return;
  showAppWait({});
  void followApp(shownApp, 'open');
};

window.closeApp = function closeApp() {
  promptEl.blur();
  endAppChat();
  hideAppReply();
  shownApp = null;
  clearTimeout(appTimer);
  appView.classList.remove('open');
  appView.inert = true;
};

const appChatPage = document.getElementById('app-chat-page');
const appChatTitle = document.getElementById('app-chat-title');
const appReply = document.getElementById('app-reply');
const appChatScreen = document.getElementById('screen-thread');
const appAnswers = new Map();
let appAnswerId = 0;
let sendsAppPage = true;

window.addEventListener('message', (event) => {
  if (event.data?.agentHub === 'tap') {
    if (event.source === appFrames.querySelector('iframe.shown')?.contentWindow) appTapped();
    return;
  }
  if (event.data?.agentHub === 'look') {
    const frame = [...appFrames.children].find((item) => item.contentWindow === event.source);
    if (!frame || event.origin !== new URL(frame.dataset.url).origin) return;
    frame.dataset.cover = String(event.data.cover === true);
    frame.dataset.color = CSS.supports('color', event.data.color) ? event.data.color : '';
    if (frame.classList.contains('shown')) applyAppLook(frame);
    return;
  }
  const waiting = appAnswers.get(event.data?.id);
  if (!waiting || event.source !== waiting.frame.contentWindow || event.origin !== new URL(waiting.frame.dataset.url).origin) return;
  appAnswers.delete(event.data.id);
  waiting.resolve(event.data);
});

/** Asks the page inside the app. Answers null when it does not know Agent Hub, for example on a sign-in page. */
function askAppPage(question, limitMs) {
  const frame = appFrames.querySelector('iframe.shown');
  if (!frame) return Promise.resolve(null);
  const id = 'app-' + (appAnswerId += 1);
  return new Promise((resolve) => {
    appAnswers.set(id, { frame, resolve });
    frame.contentWindow.postMessage({ agentHub: question, id }, new URL(frame.dataset.url).origin);
    setTimeout(() => {
      appAnswers.delete(id);
      resolve(null);
    }, limitMs);
  });
}

const appChatOpen = () => document.body.classList.contains('app-chat');

/** With several threads open, the field says which one the message goes to, just as the top of the conversation does. */
function showAppChatTitle() {
  appChatTitle.hidden = threads.filter((item) => item.status === 'active').length < 2;
  const [logo, title] = appChatTitle.children;
  const source = LOGOS[openItem?.provider] || '';
  logo.hidden = !source;
  if (source && logo.getAttribute('src') !== source) logo.src = source;
  title.textContent = document.getElementById('th-title').textContent;
}

async function refreshAppChat() {
  if (!appChatOpen()) return;
  showAppChatTitle();
  const page = await askAppPage('page', 1500);
  const label = page ? page.path.split(/[?#]/)[0] : 'No page to send';
  if (appChatPage.lastElementChild.textContent !== label) appChatPage.lastElementChild.textContent = label;
}

let appChatTimer = null;
function openAppChat() {
  if (!openItem || document.getElementById('thread-dock').style.display === 'none') return closeApp();
  clearTimeout(appChatTimer);
  hideAppReply();
  appChatScreen.style.setProperty('--app-chat-from', appBackSpot.right ? '100%' : '0%');
  appChatScreen.classList.remove('leaving');
  appChatScreen.classList.add('over-app');
  document.body.classList.add('app-chat');
  autoSizePrompt();
  void refreshAppChat();
}

window.closeAppChat = () => {
  if (!appChatOpen() || appChatScreen.classList.contains('leaving')) return;
  promptEl.blur();
  appChatScreen.classList.add('leaving');
  appChatTimer = setTimeout(endAppChat, 160);
};

function endAppChat() {
  clearTimeout(appChatTimer);
  appChatScreen.classList.remove('over-app', 'leaving');
  document.body.classList.remove('app-chat');
}

/** A tap in the app puts an unused message field away. One with text in it stays. */
function appTapped() {
  hideAppReply();
  if (!appChatOpen()) return;
  promptEl.blur();
  if (!voice && !queueEdit && !promptEl.value.trim() && !attachments.length) closeAppChat();
}

let appReplyTimer = null;
function showAppReply() {
  const replies = document.querySelectorAll('#chat-stream .msg.assistant .msg-bubble');
  const text = (replies[replies.length - 1]?.innerText || '').trim();
  if (!text) return;
  appReply.firstElementChild.textContent = text.slice(0, 500);
  appReply.classList.add('show');
  clearTimeout(appReplyTimer);
  appReplyTimer = setTimeout(hideAppReply, 12000);
}

function hideAppReply() {
  clearTimeout(appReplyTimer);
  appReply.classList.remove('show');
}

// Tap to read it in the conversation, or swipe it up to put it away.
let appReplyStart = null;
appReply.addEventListener('pointerdown', (event) => { appReplyStart = event.clientY; });
appReply.addEventListener('pointerup', (event) => {
  const swiped = appReplyStart !== null && appReplyStart - event.clientY > 12;
  appReplyStart = null;
  if (swiped) hideAppReply();
  else closeApp();
});

window.toggleAppPage = () => {
  sendsAppPage = !sendsAppPage;
  appChatPage.setAttribute('aria-pressed', String(sendsAppPage));
};

/** Adds the page on screen and a picture of it to a message written over the app. */
async function withAppPage(text) {
  if (!shownApp || !appChatOpen()) return text;
  // A message that has to wait shows up in the queue above the field, where it can be sent right away.
  if (!willQueue()) {
    closeAppChat();
    appBack.classList.add('sent');
    setTimeout(() => appBack.classList.remove('sent'), 1600);
  }
  if (!sendsAppPage) return text;
  const localUrl = shownApp.localUrl || '';
  // A page without the script, such as the sign-in button, would only keep the message waiting.
  if (!(await askAppPage('page', 1500))) return text;
  const page = await askAppPage('capture', 15000);
  if (!page) return text;
  const lines = ['Page on my screen: ' + [page.title, localUrl + page.path].filter(Boolean).join(' — ')];
  if (page.image) {
    try {
      const response = await fetch('/api/files/attach', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-agent-hub-filename': 'screen.png' },
        body: page.image,
      });
      const file = await response.json();
      if (response.ok) lines.push('See image: ' + file.path);
    } catch {}
  }
  return text + '\n\n' + lines.join('\n');
}

/** Shows the app button only in threads whose folder has an app. */
async function updateAppButton(item) {
  const button = document.getElementById('thread-app-btn');
  button.hidden = true;
  if (item.draft || threadParents.length) return;
  try {
    const found = await appRequest('find', { provider: item.provider, sessionId: item.id });
    if (openItem?.id === item.id) button.hidden = !found.available;
  } catch {}
}

/** After a sign-in on the whole screen, the address says which app to go back to. */
async function reopenAppFromAddress() {
  const id = new URLSearchParams(location.search).get('app');
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  await fetchThreads(true);
  const thread = threads.find((item) => item.appId === id);
  if (thread) void openThread(thread, [], { still: true });
  openApp({ id });
}

let appBackSpot = { right: true, y: 0.62 };
try {
  appBackSpot = { ...appBackSpot, ...JSON.parse(localStorage.getItem('ah_app_back') || '{}') };
} catch {}

function appInsets() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const insets = { top: parseFloat(style.paddingTop), right: parseFloat(style.paddingRight), bottom: parseFloat(style.paddingBottom), left: parseFloat(style.paddingLeft) };
  probe.remove();
  return insets;
}

function appBubbleArea() {
  const insets = appInsets();
  const top = insets.top + APP_BACK_GAP;
  return { top, height: appView.clientHeight - top - insets.bottom - APP_BACK_GAP - appBubble.offsetHeight, width: appView.clientWidth - APP_BACK_SIZE };
}

function moveAppBubble(x, y) {
  appBubble.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
}

function placeAppBubble() {
  const area = appBubbleArea();
  moveAppBubble(appBackSpot.right ? area.width - APP_BACK_GAP : APP_BACK_GAP, area.top + area.height * appBackSpot.y);
}

let bubbleDrag = null;
let bubbleMoved = false;
appBubble.addEventListener('pointerdown', (event) => {
  const box = appBubble.getBoundingClientRect();
  bubbleDrag = { x: event.clientX, y: event.clientY, left: box.left, top: box.top };
  bubbleMoved = false;
  event.target.setPointerCapture(event.pointerId);
  appBubble.classList.remove('settling');
});
appBubble.addEventListener('pointermove', (event) => {
  if (!bubbleDrag) return;
  const dx = event.clientX - bubbleDrag.x;
  const dy = event.clientY - bubbleDrag.y;
  if (!bubbleMoved && Math.hypot(dx, dy) < 8) return;
  bubbleMoved = true;
  moveAppBubble(bubbleDrag.left + dx, bubbleDrag.top + dy);
});
function endBubbleDrag() {
  if (bubbleDrag && bubbleMoved) {
    const box = appBubble.getBoundingClientRect();
    const area = appBubbleArea();
    appBackSpot = { right: box.left > area.width / 2, y: Math.min(1, Math.max(0, (box.top - area.top) / area.height)) };
    localStorage.setItem('ah_app_back', JSON.stringify(appBackSpot));
    appBubble.classList.add('settling');
    placeAppBubble();
  }
  bubbleDrag = null;
}
appBubble.addEventListener('pointerup', endBubbleDrag);
appBubble.addEventListener('pointercancel', endBubbleDrag);
// A drag that ends on a button is not a tap on it.
appBubble.addEventListener('click', (event) => {
  if (bubbleMoved) event.stopPropagation();
  bubbleMoved = false;
}, true);
appBack.addEventListener('click', () => openAppChat());
document.getElementById('app-exit').addEventListener('click', () => closeApp());

window.addEventListener('resize', () => {
  if (!shownApp) return;
  placeAppBubble();
  const frame = appFrames.querySelector('iframe.shown');
  frame?.contentWindow.postMessage({ agentHub: 'insets', insets: appInsets() }, new URL(frame.dataset.url).origin);
});

/** Each app says whether it fills the whole screen itself, and which color its top has. */
function applyAppLook(frame) {
  appView.classList.toggle('cover', frame?.dataset.cover === 'true');
  appView.style.backgroundColor = frame?.dataset.color || '';
}

let agentWasBusy = false;
setInterval(() => {
  if (shownApp && openItem) {
    if (agentWasBusy && !lastChatBusy) {
      appBack.classList.add('answered');
      showAppReply();
    }
    if (lastChatBusy) appBack.classList.remove('answered');
    appBack.classList.toggle('working', lastChatBusy);
    const waiting = outbox.items.length;
    appBack.classList.toggle('queued', waiting > 0);
    appBack.querySelector('i').textContent = waiting || '';
  }
  agentWasBusy = Boolean(openItem) && lastChatBusy;
  void refreshAppChat();
}, 700);
`;
