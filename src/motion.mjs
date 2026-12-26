// Movement for the whole app: screens, sheets, lists and messages. String.raw keeps the browser code free of double escaping.
// The chat at rest: nothing written, attached or being written. The bottom is then laid out for a right thumb.
const REST = '#screen-thread:not(.over-app):not(.composing):not(:has(#attach-preview.show)):not(:has(#thread-dock[style*="none"])):has(#prompt:placeholder-shown)';

export const MOTION_CSS = String.raw`
:root { --ease: cubic-bezier(0.32, 0.72, 0, 1); }

/* Thread header */
.thread-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  padding: 4px 8px 4px 16px;
  background: var(--bg);
  border-bottom: 0.5px solid var(--sep);
  flex: none;
}
.thread-head { flex: 1; min-width: 0; }
.thread-parent-title {
  margin-top: 2px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-2);
}
#screen-thread { padding-bottom: env(safe-area-inset-bottom); }
html.kb-open #screen-thread { padding-bottom: 0; }
.chat-stream { -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 22px), transparent); }

/* The thread menu: one flat row under the message field, folded away while writing */
.thread-menu { flex: none; display: grid; grid-template-rows: 1fr; transition: grid-template-rows 260ms var(--ease), opacity 180ms ease-out; }
.thread-menu-clip { min-height: 0; overflow: hidden; }
.thread-menu-row { display: flex; align-items: center; height: 46px; padding: 0 12px 2px; }
.composing .thread-menu { grid-template-rows: 0fr; opacity: 0; pointer-events: none; visibility: hidden; }
.menu-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 48px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: transform 160ms var(--ease), background 160ms ease-out, color 160ms ease-out;
}
.menu-btn[hidden] { display: none; }
.menu-btn:active { transform: scale(0.92); background: var(--surface-2); color: var(--text); }
.menu-btn svg { width: 22px; height: 22px; flex: none; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.menu-btn.model-trigger { flex: 0 1 auto; width: auto; min-width: 0; gap: 5px; margin-right: auto; padding: 0 10px; font: 500 14px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; letter-spacing: -0.01em; }
.menu-btn.model-trigger span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.menu-btn.model-trigger svg { width: 12px; height: 12px; stroke-width: 2.2; opacity: 0.7; }
.menu-btn.model-trigger:disabled { transform: none; background: transparent; cursor: default; }
.menu-btn.model-trigger:disabled svg { display: none; }
.menu-btn.model-trigger[style*="none"] { display: inline-flex !important; visibility: hidden; }
#screen-thread.draft #th-model-btn { visibility: hidden; }

/* At rest: a one-line message field with the voice button beside it, under the thumb */
${REST} .composer { z-index: 2; background: transparent; }
${REST} .capsule { flex-direction: row; align-items: center; gap: 4px; min-height: 48px; margin-right: 58px; padding: 2px 14px 2px 3px; border-radius: 999px; }
${REST} .composer-tools { display: contents; }
${REST} .composer-left { order: -1; }
${REST} .prompt-input { flex: 1; min-width: 0; }
${REST} .send-circle { display: none; }
${REST} .mic-btn {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 48px;
  height: 48px;
  border: 0.5px solid rgba(100, 175, 255, 0.35);
  border-radius: 50%;
  background: linear-gradient(180deg, rgb(28, 142, 255), rgb(10, 118, 238));
  color: #fff;
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.38), 0 6px 18px rgba(10, 132, 255, 0.28);
}
${REST} .mic-btn svg { width: 22px; height: 22px; }
${REST} .mic-btn:active, ${REST} .mic-btn.pressed { transform: scale(0.95); }
${REST} .mic-btn.pressed, ${REST} .mic-btn[aria-expanded="true"] { border-color: rgba(255, 130, 120, 0.4); background: linear-gradient(180deg, #f0564b, #d63a30); color: #fff; box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.3), 0 8px 24px rgba(240, 86, 75, 0.3); }
${REST} .voice-panel { transform-origin: calc(100% - 24px) bottom; }
${REST} .voice-panel::after { right: 18px; }

/* Model sheet */
.model-list { display: grid; max-height: 42vh; max-height: 42dvh; overflow-y: auto; overscroll-behavior: contain; margin: 0 -12px 14px; }
.model-option {
  appearance: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 46px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--text-2);
  font: 500 16px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
  text-align: left;
  cursor: pointer;
  transition: background 160ms ease-out, color 160ms ease-out;
}
.model-option:active { background: var(--surface-2); }
.model-option[aria-checked="true"] { color: var(--text); }
.model-option svg {
  width: 19px;
  height: 19px;
  stroke: var(--blue);
  fill: none;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0;
  transform: scale(0.5);
  transition: opacity 140ms ease-out, transform 260ms var(--ease);
}
.model-option[aria-checked="true"] svg { opacity: 1; transform: none; }
.effort-seg { position: relative; grid-auto-columns: minmax(max-content, 1fr); overflow-x: auto; scrollbar-width: none; }
.effort-seg::-webkit-scrollbar { display: none; }
.effort-seg:empty { display: none; }
.effort-seg button { position: relative; min-height: 38px; padding: 0 9px; transition: color 160ms ease-out; }
.effort-seg button.active { background: transparent; }
.seg-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  border-radius: 8px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 0.5px var(--sep-strong);
}
.seg-thumb.ready { transition: transform 280ms var(--ease), width 280ms var(--ease); }

/* Sheets stay laid out while closed, so they can move both ways */
.sheet-bg {
  display: flex;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  transition: opacity 240ms ease-out, visibility 0s 320ms;
}
.sheet-bg.open { visibility: visible; opacity: 1; pointer-events: auto; transition: opacity 240ms ease-out, visibility 0s; }
.sheet { transform: translateY(100%); transition: transform 320ms var(--ease); }
.sheet-bg.open .sheet { transform: none; transition-duration: 420ms; }
.sheet::before { content: ''; display: block; width: 36px; height: 5px; margin: -8px auto 13px; border-radius: 3px; background: var(--sep-strong); }
.s-btn, .send-circle, .key-chip, .prompt-opt, .act-btn, .nav-btn { transition: transform 160ms var(--ease), background 160ms ease-out, color 160ms ease-out, opacity 160ms ease-out; }
.s-btn:active, .key-chip:active, .prompt-opt:active { transform: scale(0.975); }
.send-circle:active, .act-btn:active, .nav-btn:active { transform: scale(0.9); }

.jump-btn { display: inline-flex; opacity: 0; visibility: hidden; transform: translateY(8px) scale(0.85); transition: opacity 180ms ease-out, transform 260ms var(--ease), visibility 180ms; }
.jump-btn.show { opacity: 1; visibility: visible; transform: none; }
.keys.open { animation: rise 240ms var(--ease); }
.attach-item.new { animation: rise 280ms var(--ease); }
@keyframes rise { from { opacity: 0; transform: translateY(8px); } }

#threads-body.reordering .tb-section:not(.collapsed) .tb-sec-clip { overflow: visible; }

.skeleton { display: grid; gap: 12px; padding: 4px 0; }
.skeleton i { height: 14px; border-radius: 7px; background: var(--surface-2); animation: pulse-soft 1.4s ease-in-out infinite; }
.skeleton i:nth-child(1) { width: 82%; }
.skeleton i:nth-child(2) { width: 94%; animation-delay: 90ms; }
.skeleton i:nth-child(3) { width: 58%; animation-delay: 180ms; }
.skeleton i:nth-child(4) { width: 46%; height: 40px; margin: 12px 0; border-radius: 18px; justify-self: end; animation-delay: 270ms; }
.skeleton i:nth-child(5) { width: 90%; animation-delay: 360ms; }
.skeleton i:nth-child(6) { width: 70%; animation-delay: 450ms; }
@keyframes pulse-soft { 50% { opacity: 0.45; } }

#screen-thread.thread-ghost { z-index: 31; pointer-events: none; }
#screen-thread.moving { box-shadow: -16px 0 36px rgba(0, 0, 0, 0.7); will-change: transform; }

@media (prefers-reduced-motion: reduce) {
  .thread-menu, .menu-btn, .model-option, .model-option svg, .effort-seg button, .seg-thumb.ready, .sheet-bg, .sheet-bg.open,
  .sheet, .jump-btn, .s-btn, .send-circle, .key-chip, .prompt-opt, .act-btn, .nav-btn { transition: none; }
  .keys.open, .attach-item.new, .skeleton i { animation: none; }
}
`;

export const MOTION_JS = String.raw`
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const SKELETON = '<div class="skeleton" role="status" aria-label="Loading"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
const UNDER_SHIFT = 26;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let navAnimation = null;

// Resolves when the movement is over, also when it was interrupted.
function animate(el, frames, duration = 320, options = {}) {
  if (!el || reducedMotion.matches || document.hidden) return Promise.resolve();
  const animation = el.animate(frames, { duration, easing: EASE, fill: 'both', ...options });
  return animation.finished.catch(() => {}).then(() => animation.cancel());
}

function trackNav(...moves) {
  const done = Promise.all(moves).then(() => { if (navAnimation === done) navAnimation = null; });
  navAnimation = done;
  return done;
}

const threadScreen = () => document.getElementById('screen-thread');
const overviewScreens = () => [document.getElementById('main-header'), document.getElementById('screen-' + tab), document.getElementById('tabbar')];
const screensBelow = () => (threadLayers.length ? [threadLayers.at(-1).layer] : overviewScreens());

function underFrame(progress) {
  return { transform: 'translateX(' + -UNDER_SHIFT * (1 - progress) + '%)', opacity: 0.5 + progress * 0.5 };
}

function placeScreensBelow(progress) {
  for (const el of screensBelow()) Object.assign(el.style, progress === null ? { transform: '', opacity: '' } : underFrame(progress));
}

function slideThreadIn() {
  const el = threadScreen();
  el.classList.add('moving');
  return trackNav(
    animate(el, [{ transform: 'translateX(100%)' }, { transform: 'none' }], 420).then(() => el.classList.remove('moving')),
    ...screensBelow().map((below) => animate(below, [underFrame(1), underFrame(0)], 420)),
  );
}

// Rises from the + button. The screen stays inside the window, so iOS can open the keyboard at once.
function raiseDraft() {
  return trackNav(animate(threadScreen(), [{ opacity: 0, transform: 'translateY(56px)' }, { opacity: 1, transform: 'none' }], 360));
}

function copyThreadScreen(className) {
  const live = threadScreen();
  const copy = live.cloneNode(true);
  copy.classList.remove('moving');
  copy.classList.add(className);
  copy.style.transform = '';
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  // Last in the document, so id lookups still find the live screen first.
  document.querySelector('.app').appendChild(copy);
  for (const id of ['chat-stream', 'console']) copy.querySelector('#' + id).scrollTop = document.getElementById(id).scrollTop;
  copy.querySelector('#prompt').value = promptEl.value;
  return copy;
}

// The app moves on at once; a copy of the old screen slides away on top of it.
function slideThreadAway(change) {
  if (reducedMotion.matches || document.hidden) { change(); return; }
  const ghost = copyThreadScreen('thread-ghost');
  ghost.classList.add('moving');
  change();
  const below = openItem ? [threadScreen()] : overviewScreens();
  trackNav(
    animate(ghost, [{ transform: 'none' }, { transform: 'translateX(100%)' }], 380).then(() => ghost.remove()),
    ...below.map((el) => animate(el, [underFrame(0), underFrame(1)], 380)),
  );
}

window.goHome = () => {
  if (!openItem || navAnimation) return;
  slideThreadAway(() => closeThread({ toOverview: true }));
};

window.goToMainThread = () => {
  if (!openItem || !threadParents.length || navAnimation) return;
  const seen = unseenParents === 0 ? threadLayers[0] : null;
  slideThreadAway(() => openThread(threadParents[0], [], { restore: seen, still: true }));
};

(function setupBackSwipe() {
  const el = threadScreen();
  let swipe = null;

  // Away from the left edge, a sideways drag may belong to something else: a control with its own gesture,
  // the text being written, or a wide block that is scrolled sideways.
  function takenByContent(target) {
    if (target === document.activeElement && target === promptEl) return true;
    if (!window.getSelection().isCollapsed) return true;
    for (let node = target; node && node !== el; node = node.parentElement) {
      if (node.scrollLeft > 0 || getComputedStyle(node).touchAction === 'none') return true;
    }
    return false;
  }

  function release(back) {
    const { dx } = swipe;
    const width = window.innerWidth;
    swipe = null;
    const rest = back ? (width - dx) / width : dx / width;
    const duration = 180 + 200 * rest;
    const below = screensBelow();
    trackNav(
      animate(el, [{ transform: 'translateX(' + dx + 'px)' }, { transform: back ? 'translateX(100%)' : 'none' }], duration),
      ...below.map((under) => animate(under, [underFrame(dx / width), underFrame(back ? 1 : 0)], duration)),
    );
    el.style.transform = back ? 'translateX(100%)' : '';
    navAnimation.then(() => {
      placeScreensBelow(null);
      el.style.transform = '';
      el.classList.remove('moving');
      if (back) closeThread();
    });
  }

  el.addEventListener('touchstart', (e) => {
    swipe = null;
    if (!openItem || shownApp || navAnimation || e.touches.length !== 1) return;
    const edge = e.touches[0].clientX <= 34;
    if (!edge && takenByContent(e.target)) return;
    swipe = { edge, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, active: false };
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!swipe || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - swipe.x;
    const dy = Math.abs(e.touches[0].clientY - swipe.y);
    if (!swipe.active) {
      if (dy > (swipe.edge ? 16 : 10) && dy > dx) { swipe = null; return; }
      if (!swipe.edge && (dx < -10 || Date.now() - swipe.t > 450)) { swipe = null; return; }
      if (dx <= (swipe.edge ? 8 : 14) || (!swipe.edge && dx < dy * 1.5)) return;
      // Start from here, so the page does not jump the distance it took to recognise the swipe.
      swipe.x += dx;
      swipe.active = true;
      el.classList.add('moving');
    }
    e.preventDefault();
    swipe.dx = Math.max(0, Math.min(window.innerWidth, e.touches[0].clientX - swipe.x));
    el.style.transform = 'translateX(' + swipe.dx + 'px)';
    placeScreensBelow(swipe.dx / window.innerWidth);
  }, { passive: false });
  el.addEventListener('touchcancel', () => { if (swipe?.active) release(false); swipe = null; }, { passive: true });
  el.addEventListener('touchend', () => {
    if (!swipe?.active) { swipe = null; return; }
    const { dx, t } = swipe;
    release(dx > Math.min(110, window.innerWidth * 0.28) || (dx > 40 && dx / Math.max(1, Date.now() - t) > 0.35));
  }, { passive: true });
})();

(function setupSheetDrag() {
  for (const [id, close] of [['folder-sheet', 'closeFolders'], ['model-sheet', 'closeModelModal'], ['thread-action-sheet', 'closeThreadActions']]) {
    const sheet = document.querySelector('#' + id + ' .sheet');
    let drag = null;
    sheet.addEventListener('touchstart', (e) => {
      const scroller = e.target.closest('.model-list');
      drag = e.touches.length === 1 && !(scroller && scroller.scrollTop > 0)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dy: 0, active: false } : null;
    }, { passive: true });
    sheet.addEventListener('touchmove', (e) => {
      if (!drag) return;
      const dy = e.touches[0].clientY - drag.y;
      if (!drag.active) {
        if (dy < -6 || Math.abs(e.touches[0].clientX - drag.x) > 12) { drag = null; return; }
        if (dy < 6) return;
        drag.active = true;
        sheet.style.transition = 'none';
      }
      e.preventDefault();
      drag.dy = Math.max(0, dy);
      sheet.style.transform = 'translateY(' + drag.dy + 'px)';
    }, { passive: false });
    const end = () => {
      if (!drag?.active) { drag = null; return; }
      const { dy, t } = drag;
      drag = null;
      sheet.style.transition = '';
      if (dy > 90 || (dy > 30 && dy / Math.max(1, Date.now() - t) > 0.5)) window[close]();
      requestAnimationFrame(() => { sheet.style.transform = ''; });
    };
    sheet.addEventListener('touchend', end, { passive: true });
    sheet.addEventListener('touchcancel', end, { passive: true });
  }
})();

// The composer opens up while a message is written. It waits for the finger to lift, so a tap on Send still lands.
(function setupThreadMenu() {
  const capsule = document.getElementById('composer-capsule');
  const setComposing = (on) => {
    const screen = threadScreen();
    if (screen.classList.contains('composing') === on) return;
    const before = capsule.offsetHeight;
    screen.classList.toggle('composing', on);
    const after = capsule.offsetHeight;
    if (before && before !== after) animate(capsule, [{ height: before + 'px' }, { height: after + 'px' }], 260);
    animate(document.getElementById('mic-btn'), [{ opacity: 0, transform: 'scale(0.7)' }, { opacity: 1, transform: 'none' }], 260);
  };
  let pressing = false;
  let timer = null;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!pressing && document.activeElement !== promptEl) setComposing(false);
    }, 120);
  };
  promptEl.addEventListener('focus', () => { clearTimeout(timer); setComposing(true); });
  promptEl.addEventListener('blur', settle);
  window.addEventListener('pointerdown', () => { pressing = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => { pressing = false; if (document.activeElement !== promptEl) settle(); }, true);
  }
  chatEl.addEventListener('click', () => { if (document.activeElement === promptEl) promptEl.blur(); });
  new ResizeObserver(() => { if (openItem && viewMode === 'chat') scrollToBottom(false); }).observe(chatEl);
})();

chatEl.addEventListener('click', (e) => {
  const fold = e.target.closest('summary')?.parentElement;
  if (!fold) return;
  requestAnimationFrame(() => {
    if (fold.open) animate(fold.querySelector('.tool-items'), [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], 240);
  });
});

const CHAT_BLOCKS = ['.msg', '.prompt-card', '.queue-block'];
function chatSnapshot() {
  return { loading: Boolean(chatEl.querySelector('.skeleton')), counts: CHAT_BLOCKS.map((s) => chatEl.querySelectorAll(s).length) };
}

function animateChatChange(before) {
  if (codexHistory?.anchor) return;
  if (before.loading) {
    animate(chatEl, [{ opacity: 0 }, { opacity: 1 }], 260);
    return;
  }
  CHAT_BLOCKS.forEach((selector, i) => {
    for (const el of [...chatEl.querySelectorAll(selector)].slice(before.counts[i])) {
      animate(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 320);
    }
  });
}

let lastThreadsHtml = null;
function setThreadsHtml(html) {
  if (html === lastThreadsHtml) return;
  const first = lastThreadsHtml === null;
  lastThreadsHtml = html;
  const visible = !openItem && tab === 'threads' && !navAnimation;
  const keyed = () => threadsBody.querySelectorAll('[data-key]');
  const before = new Map();
  if (visible) for (const el of keyed()) before.set(el.dataset.key, el.getBoundingClientRect().top);
  threadsBody.innerHTML = html;
  if (!visible) return;
  const moves = [];
  for (const el of keyed()) {
    const top = el.getBoundingClientRect().top;
    if (top > window.innerHeight && !(before.get(el.dataset.key) < window.innerHeight)) continue;
    moves.push({ el, top, old: before.get(el.dataset.key) });
  }
  moves.forEach(({ el, top, old }, i) => {
    if (first || old === undefined) {
      animate(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 360, { delay: first ? Math.min(i, 12) * 24 : 0 });
    } else if (Math.abs(old - top) > 1) {
      // Rows cross section edges on the way, so the sections must not cut them off meanwhile.
      threadsBody.classList.add('reordering');
      animate(el, [{ transform: 'translateY(' + (old - top) + 'px)' }, { transform: 'none' }], 380).then(() => {
        threadsBody.classList.remove('reordering');
      });
    }
  });
}

let growBarsUntil = 0;
function growBars() {
  if (Date.now() > growBarsUntil) return;
  document.querySelectorAll('#usage-body .bar-fill').forEach((bar, i) => {
    bar.style.transformOrigin = 'left';
    animate(bar, [{ transform: 'scaleX(0)' }, { transform: 'none' }], 620, { delay: Math.min(i, 10) * 35 });
  });
}

function animateTab(name) {
  const from = name === 'usage' ? 28 : -28;
  const frames = [{ opacity: 0, transform: 'translateX(' + from + 'px)' }, { opacity: 1, transform: 'none' }];
  animate(document.getElementById('screen-' + name), frames, 320);
  animate(document.getElementById('nav-title'), frames, 320);
  if (name === 'usage') { growBarsUntil = Date.now() + 700; growBars(); }
}
`;
