import { LIGHTBOX_CSS, LIGHTBOX_HTML, LIGHTBOX_JS } from "./lightbox.mjs";
import { MOTION_CSS, MOTION_JS } from "./motion.mjs";
import { QUEUE_CSS, QUEUE_JS } from "./queue-dock.mjs";
import { RECENT_CSS, RECENT_JS } from "./recent.mjs";
import { NEW_THREAD_CSS, NEW_THREAD_JS } from "./new-thread.mjs";
import { APP_BUTTON_HTML, APP_CHAT_HTML, APP_VIEW_CSS, APP_VIEW_HTML, APP_VIEW_JS } from "./app-view.mjs";
import { SEARCH_BAR_HTML, SEARCH_BUTTON_HTML, SEARCH_CSS, SEARCH_JS } from "./search-ui.mjs";

export const MANIFEST = JSON.stringify({
  name: "Agent Hub",
  short_name: "Agent Hub",
  description: "Threads and usage quotas for Claude, Codex, and Antigravity",
  start_url: "/",
  display: "standalone",
  background_color: "#000000",
  theme_color: "#000000",
  icons: [
    { src: "/apple-touch-icon.png?v=3", sizes: "180x180", type: "image/png" },
    { src: "/icon-512.png?v=3", sizes: "512x512", type: "image/png", purpose: "any maskable" },
  ],
});

export const SERVICE_WORKER = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let data = { title: 'Agent Hub', body: '', tag: 'agent-hub', url: '/' };
  try {
    if (e.data) data = { ...data, ...e.data.json() };
  } catch {}
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/apple-touch-icon.png?v=3',
      badge: '/apple-touch-icon.png?v=3',
      tag: data.tag,
      renotify: true,
      data: { url: data.url || '/' },
    })
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = clients.find((c) => new URL(c.url).origin === target.origin);
    if (client) {
      client.postMessage({ type: 'open-thread', url: target.href });
      return client.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
`;

export const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Agent Hub">
<meta name="theme-color" content="#000000">
<link rel="icon" type="image/png" href="/favicon.png?v=3">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3">
<link rel="manifest" href="/manifest.webmanifest">
<title>Agent Hub</title>
<style>
:root {
  --bg: #000000;
  --surface: #0e0e11;
  --surface-2: #18181c;
  --sep: rgba(255, 255, 255, 0.085);
  --sep-strong: rgba(255, 255, 255, 0.14);
  --text: #f5f5f7;
  --text-2: #a1a1aa;
  --text-3: #63636e;
  --blue: #0a84ff;
  --ok: #30d158;
  --warn: #ffd60a;
  --bad: #ff453a;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html {
  margin: 0;
  width: 100%;
  height: 100%;
  height: 100lvh;
  background: var(--bg);
  overflow: hidden;
  overscroll-behavior: none;
}
body {
  position: fixed;
  inset: 0;
  margin: 0;
  width: 100%;
  height: 100%;
  background: var(--bg);
  color: var(--text);
  font: 15px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif;
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
  overscroll-behavior: none;
}
.app {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  padding-top: env(safe-area-inset-top);
}
html.kb-open .app,
html.kb-open #screen-thread {
  top: var(--vvt, 0px);
  bottom: auto;
  height: var(--vvh, 100dvh);
}

/* Native iOS Top Bar */
.navbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px 8px;
  background: var(--bg);
  flex: none;
}
.nav-title {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1.1;
}
.nav-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.nav-btn {
  position: relative;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 100ms ease, color 100ms ease;
}
.nav-btn:active { background: var(--surface-2); color: var(--text); }
.nav-btn.primary { color: var(--blue); }
.nav-btn.active { color: var(--text); background: var(--surface-2); }
.nav-btn svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.nav-btn .badge-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
  display: none;
}
.nav-btn.on .badge-dot { display: block; }
.nav-btn.spin svg { animation: spin 0.65s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Clean Provider Filter Bar */
.filters {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 4px 16px 0;
  border-bottom: 0.5px solid var(--sep);
  overflow-x: auto;
  scrollbar-width: none;
  flex: none;
}
.filters::-webkit-scrollbar { display: none; }
.filter-tab {
  position: relative;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-3);
  padding: 8px 0 10px;
  font: 500 13.5px/1 -apple-system, sans-serif;
  cursor: pointer;
  white-space: nowrap;
  transition: color 120ms ease;
}
.filter-tab.active {
  color: var(--text);
  font-weight: 600;
}
.filter-tab.active::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1.5px;
  background: var(--text);
  border-radius: 1px;
}

.screen { display: none; flex: 1; min-height: 0; flex-direction: column; }
.screen.active { display: flex; }
#screen-thread {
  position: fixed;
  inset: 0;
  z-index: 30;
  padding-top: env(safe-area-inset-top);
  background: var(--bg);
  touch-action: pan-y;
}
#screen-thread.thread-layer { z-index: 29; pointer-events: none; }

/* Pull to refresh */
.ptr {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 0;
  overflow: hidden;
  color: var(--text-3);
  font-size: 12px;
  font-weight: 500;
  transition: height 0.16s ease, opacity 0.16s ease;
  opacity: 0;
  flex: none;
}
.ptr.pulling { transition: none; opacity: 1; }
.ptr.loading { height: 32px; opacity: 1; color: var(--text-2); }

.scroll-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  padding-bottom: 96px;
}

/* Native Edge-to-Edge iOS List */
.sec-label {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 18px 16px 6px;
  font-size: 11.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-3);
}
.sec-label:first-child { padding-top: 12px; }
.sec-sub { font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--text-3); font-size: 12px; }

.thread-group { position: relative; }
.thread-group::after {
  content: "";
  display: block;
  margin-left: 52px;
  height: 0.5px;
  background: var(--sep);
}
.thread-group:last-child::after { display: none; }

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px 12px 10px;
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 90ms ease;
}
.row:active { background: var(--surface-2); }
.row.unread { background: rgba(10, 132, 255, 0.075); }
.row.unread:active { background: rgba(10, 132, 255, 0.14); }
.row-swipe { position: relative; overflow: hidden; }
.row-swipe[data-close] { --close-width: 108px; touch-action: pan-y; }
.row-swipe[data-close] > .row {
  position: relative;
  background: var(--bg);
  transition: transform 180ms cubic-bezier(.22, 1, .36, 1), background 90ms ease;
}
.row-swipe[data-close] > .row.unread { background: #071321; }
.row-swipe[data-close] > .row:active { background: var(--surface-2); }
.row-swipe[data-revealed] > .row { transform: translateX(calc(-1 * var(--close-width))); }
.row-swipe.dragging > .row { transition: none; }
.row-swipe-action {
  position: absolute;
  inset: 6px 8px 6px auto;
  width: calc(var(--close-width) - 12px);
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 12px;
  background: #752824;
  color: #fff;
  font: 600 13px/1.2 -apple-system, sans-serif;
  cursor: pointer;
}
.row-swipe-action:active { background: #983c36; }
.row-swipe-action:disabled { opacity: .65; cursor: wait; }
.thread-close-error { margin: 6px 16px 10px; color: #ff8982; font-size: 13px; }
@media (prefers-reduced-motion: reduce) {
  .row-swipe[data-close] > .row { transition: none; }
}
.unread-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: transparent;
  flex: none;
}
.row.unread .unread-dot { background: var(--blue); }
.sec-action {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--blue);
  font: 500 11.5px/1 -apple-system, sans-serif;
  text-transform: none;
  letter-spacing: 0;
  padding: 2px 0;
  cursor: pointer;
}
.tab-badge {
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 99px;
  background: var(--blue);
  color: #fff;
  font: 700 10.5px/17px -apple-system, sans-serif;
  text-align: center;
  font-variant-numeric: tabular-nums;
  display: none;
  box-shadow: 0 1px 6px rgba(10, 132, 255, 0.45);
}
.tab-badge.show { display: inline-flex; align-items: center; justify-content: center; }

.logo-wrap {
  position: relative;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.logo-wrap img { width: 21px; height: 21px; object-fit: contain; display: block; }
.logo-wrap .live-dot {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ok);
  border: 1.5px solid var(--bg);
}

.row-main { flex: 1; min-width: 0; }
.row-top { display: flex; align-items: baseline; gap: 8px; }
.row-title {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 500;
  color: #d4d4d8;
  letter-spacing: -0.015em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.row.unread .row-title {
  font-weight: 700;
  color: #ffffff;
}
.row-time {
  font-size: 12.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.row-working { flex: none; display: inline-flex; align-items: center; gap: 4px; color: var(--text-2); font-size: 11px; }
.row-working .dot { width: 5px; height: 5px; }
.row.unread .row-time {
  color: var(--blue);
  font-weight: 600;
}
.row-sub {
  font-size: 13px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}
.row.unread .row-sub {
  color: #e4e4e7;
}
.chev {
  width: 14px;
  height: 14px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
  opacity: 0.65;
}

/* Nested Subthreads */
.sub-list {
  display: flex;
  flex-direction: column;
  margin: -2px 16px 10px 28px;
  padding-left: 16px;
  border-left: 1px solid var(--sep-strong);
}
.sub-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  width: 100%;
  text-align: left;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.sub-row:active { background: var(--surface-2); }
.sub-row.unread .sub-title { font-weight: 700; color: #fff; }
.sub-row.unread .row-time { color: var(--blue); font-weight: 600; }
.dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; flex: none; background: var(--text-3); }
.dot.live { background: var(--ok); animation: pulse 1.8s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.3; } }
.sub-logo { position: relative; width: 16px; height: 16px; flex: none; display: inline-flex; align-items: center; justify-content: center; opacity: 0.85; }
.sub-logo img { width: 14px; height: 14px; object-fit: contain; display: block; }
.sub-logo.live::after { content: ""; position: absolute; right: -2px; bottom: -2px; width: 5px; height: 5px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 1.5px var(--bg, #000); }
.working { flex: none; display: inline-flex; align-items: center; gap: 2px; height: 12px; padding: 0 2px; }
.working i { width: 3px; height: 3px; border-radius: 50%; background: var(--ok); animation: working-bounce 1.2s ease-in-out infinite; }
.working i:nth-child(2) { animation-delay: 0.15s; }
.working i:nth-child(3) { animation-delay: 0.3s; }
@keyframes working-bounce { 0%, 60%, 100% { transform: translateY(0); opacity: 0.5; } 30% { transform: translateY(-3px); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .working i { animation: none; opacity: 0.9; } }
.sub-main { flex: 1; min-width: 0; }
.sub-title { font-size: 13.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub-sub { font-size: 12px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* Clean Flat Status Sections (Mobile-first) */
.tb-topbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 8px 16px 0;
}
.tb-section {
  display: flex;
  flex-direction: column;
}
.tb-section + .tb-section {
  margin-top: 10px;
}
.tb-sec-head {
  appearance: none;
  border: 0;
  border-top: 0.5px solid var(--sep);
  border-bottom: 0.5px solid var(--sep);
  background: rgba(255, 255, 255, 0.038);
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  color: #d4d4d8;
  font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
  letter-spacing: 0.01em;
  text-align: left;
  cursor: pointer;
}
.tb-section:first-child .tb-sec-head { border-top: 0; }
.tb-sec-head:active { background: rgba(255, 255, 255, 0.075); }
.tb-status-icon {
  width: 14px;
  height: 14px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tb-status-icon svg { width: 14px; height: 14px; display: block; }
.tb-sec-title {
  flex: 1;
  min-width: 0;
  color: #d4d4d8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tb-sec-count {
  flex: none;
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
.tb-sec-chev {
  width: 12px;
  height: 12px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tb-section.collapsed .tb-sec-chev { transform: rotate(-90deg); }
.tb-sec-body {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition: grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}
.tb-section.collapsed .tb-sec-body {
  grid-template-rows: 0fr;
  opacity: 0;
  pointer-events: none;
}
.tb-sec-clip {
  min-height: 0;
  overflow: hidden;
}
@media (prefers-reduced-motion: reduce) {
  .tb-sec-body, .tb-sec-chev { transition: none; }
}
.tb-proj-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px 3px 28px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-3);
  text-align: left;
}
.tb-proj-head svg { width: 12px; height: 12px; flex: none; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.tb-proj-head span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.row.tb-row {
  align-items: flex-start;
  padding: 11px 16px 11px 10px;
  gap: 10px;
}
.row.tb-row .unread-dot { margin-top: 7px; }
.row.tb-row .logo-wrap { margin-top: 1px; }
.row.tb-row .chev { margin-top: 5px; }
.tb-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  text-align: left;
}
.tb-row-top {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
}
.tb-row-title {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.32;
  letter-spacing: -0.015em;
  color: #e4e4e7;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
  text-align: left;
}
.row.tb-row.unread .tb-row-title { font-weight: 700; color: #ffffff; }
.tb-row-top .working { margin-top: 4px; }
.tb-row-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--text-2);
  min-width: 0;
}
.tb-key {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  text-decoration: none;
  flex: none;
}
.tb-key:active { color: var(--text); text-decoration: underline; }
.tb-dot-sep { color: var(--text-3); flex: none; }
.tb-meta-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-3);
}
.tb-diff {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font: 500 11.5px/1 var(--mono);
  font-variant-numeric: tabular-nums;
  flex: none;
  margin-left: auto;
}
.tb-diff-add { color: var(--ok); }
.tb-diff-del { color: var(--bad); }
.tb-row-ship {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  width: 100%;
  margin-top: 1px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--text-2);
  min-width: 0;
}
.tb-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--text);
  font-weight: 500;
  text-decoration: none;
  flex: none;
}
.tb-link:active { text-decoration: underline; }
.tb-link svg, .tb-row-ship svg {
  width: 12px;
  height: 12px;
  flex: none;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tb-pr-status {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  color: var(--text-2);
}
.tb-spin {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.22);
  border-top-color: var(--text-2);
  animation: spin 0.75s linear infinite;
  flex: none;
}
.tb-check-bad { color: var(--bad); font-weight: 500; flex: none; margin-left: auto; }
.tb-check-pending { display: inline-flex; align-items: center; gap: 4px; color: var(--text-2); flex: none; margin-left: auto; }
.tb-deploy-ok { display: inline-flex; align-items: center; gap: 4px; color: var(--ok); font-weight: 500; flex: none; }
.tb-deploy-bad { display: inline-flex; align-items: center; gap: 4px; color: var(--bad); font-weight: 500; flex: none; }
.tb-queued-pill {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: #64b5ff;
}

.empty-msg { padding: 36px 20px; text-align: center; color: var(--text-3); font-size: 14px; }

/* Thread Detail View */
.thread-title-line { display: flex; align-items: center; gap: 7px; }
.thread-title-line img { width: 16px; height: 16px; object-fit: contain; flex: none; }
.thread-head-text {
  min-width: 0;
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.thread-tools { grid-area: tools; display: flex; align-items: center; }
.thread-tools .nav-btn { width: 44px; height: 44px; }
.effort-seg {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  background: var(--bg);
  border: 0.5px solid var(--sep-strong);
  border-radius: 10px;
  padding: 2px;
  gap: 2px;
}
.effort-seg button {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  padding: 8px 4px;
  border-radius: 8px;
  font: 500 13px/1 -apple-system, sans-serif;
  cursor: pointer;
  text-transform: capitalize;
}
.effort-seg button.active {
  background: var(--surface-2);
  color: var(--text);
  font-weight: 600;
}

/* Agent work above the composer */
.subagent-bar {
  display: none;
  flex-direction: column;
  gap: 3px;
  padding: 6px 16px;
  background: var(--bg);
  border-top: 0.5px solid var(--sep);
  flex: none;
}
.subagent-bar.show { display: flex; }
.subagent-bar [hidden] { display: none; }
.subagent-bar .work-label { color: var(--text-3); font-size: 11px; padding: 3px 0; }
.work-disclosure {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.work-disclosure svg {
  flex: none;
  width: 13px;
  height: 13px;
  fill: none;
  stroke: var(--text-3);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 190ms ease;
}
.work-disclosure[aria-expanded="true"] svg { transform: rotate(90deg); }
.work-disclosure-status { margin-left: auto; color: var(--text-3); font-size: 11px; font-weight: 400; }
.work-panel {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 190ms ease, opacity 150ms ease;
}
.work-disclosure[aria-expanded="true"] + .work-panel { grid-template-rows: 1fr; opacity: 1; }
.work-panel-clip { min-height: 0; overflow: hidden; }
.work-panel-content { max-height: min(23vh, 164px); overflow-y: auto; }
@media (prefers-reduced-motion: reduce) {
  .work-panel, .work-disclosure svg { transition: none; }
}
.work-entries { display: grid; }
.sub-inline {
  flex: none;
  appearance: none;
  border: 0;
  border-bottom: 0.5px solid var(--sep);
  background: transparent;
  color: var(--text-2);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  min-height: 36px;
  font: 500 13px/1.2 -apple-system, sans-serif;
  cursor: pointer;
  text-align: left;
}
.sub-inline.task { font-size: 11px; color: var(--text-3); min-height: 26px; border-bottom: 0; }
.sub-inline:active { background: var(--surface-2); }
.sub-inline.live:not(.task) { color: var(--text); }
.sub-inline-meta { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.sub-inline-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub-inline-model { font-size: 11px; color: var(--text-3); margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.thread-body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.chat-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 16px 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.msg { display: flex; flex-direction: column; max-width: 100%; flex: 0 0 auto; }
.msg.user { align-items: flex-end; }
.msg.assistant { align-items: flex-start; }
.msg-bubble {
  max-width: 84%;
  font-size: 15px;
  line-height: 1.48;
  word-break: break-word;
}
.msg-bubble > :first-child { margin-top: 0; }
.msg-bubble > :last-child { margin-bottom: 0; }
.msg-bubble p { margin: 0 0 8px; }
.msg-bubble h1, .msg-bubble h2, .msg-bubble h3, .msg-bubble h4 {
  margin: 12px 0 5px;
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.3;
}
.msg-bubble h1 { font-size: 18px; }
.msg-bubble h2 { font-size: 16.5px; }
.msg-bubble h3 { font-size: 15.5px; }
.msg-bubble h4 { font-size: 14.5px; }
.msg-bubble ul, .msg-bubble ol {
  margin: 4px 0 8px;
  padding-left: 20px;
}
.msg-bubble li { margin: 2px 0; }
.msg-bubble li + li { margin-top: 4px; }
.msg-bubble blockquote {
  margin: 6px 0 8px;
  padding: 2px 0 2px 10px;
  border-left: 2.5px solid var(--sep-strong);
  color: var(--text-2);
}
.msg-bubble hr {
  border: 0;
  border-top: 0.5px solid var(--sep-strong);
  margin: 10px 0;
}
.msg-bubble a {
  color: var(--blue);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.msg-bubble .md-table-wrap {
  margin: 8px 0;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
.msg-bubble table {
  border-collapse: collapse;
  width: 100%;
  font-size: 13px;
  line-height: 1.4;
}
.msg-bubble th, .msg-bubble td {
  text-align: left;
  padding: 5px 8px;
  border-bottom: 0.5px solid var(--sep-strong);
  vertical-align: top;
}
.msg-bubble th { font-weight: 600; color: var(--text); }
.msg.user .msg-bubble {
  padding: 9px 14px;
  border-radius: 18px 18px 4px 18px;
  background: var(--blue);
  color: #fff;
}
.msg.user.sending .msg-bubble { opacity: 0.78; }
.msg-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 3px;
}
.msg.user .msg-actions { justify-content: flex-end; }
.msg.assistant .msg-actions { justify-content: flex-start; }
.msg-copy {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 6px;
  font: 500 11.5px/1 -apple-system, sans-serif;
  cursor: pointer;
  min-height: 28px;
}
.msg-copy:active { background: var(--surface-2); color: var(--text); }
.msg-copy.copied { color: var(--ok); }
.msg-copy svg { width: 13px; height: 13px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.stream-caret {
  display: inline-block;
  width: 6px;
  height: 14px;
  margin-left: 3px;
  vertical-align: -2px;
  border-radius: 1.5px;
  background: var(--text-2);
  animation: caret-blink 0.9s steps(2, start) infinite;
}
@keyframes caret-blink { 50% { opacity: 0.15; } }
.prompt-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 14px;
  border-radius: 16px;
  background: var(--surface);
  border: 1px solid var(--sep-strong);
  flex: 0 0 auto;
}
.prompt-tabs {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.prompt-q {
  font-size: 14.5px;
  line-height: 1.42;
  font-weight: 500;
  color: var(--text);
}
.prompt-opts {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.prompt-opt {
  appearance: none;
  width: 100%;
  text-align: left;
  border: 0.5px solid var(--sep-strong);
  background: var(--surface-2);
  color: var(--text);
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: pointer;
  min-height: 44px;
}
.prompt-opt:active { opacity: 0.72; }
.prompt-opt.active { border-color: rgba(10, 132, 255, 0.7); background: rgba(10, 132, 255, 0.14); }
.prompt-opt.checked { border-color: rgba(48, 209, 88, 0.7); background: rgba(48, 209, 88, 0.12); }
.prompt-opt-head {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
}
.prompt-opt-num {
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.prompt-opt-desc {
  font-size: 12.5px;
  line-height: 1.35;
  color: var(--text-2);
  padding-left: 18px;
}
.prompt-custom-row {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 2px;
}
.prompt-custom-row input {
  flex: 1;
  min-width: 0;
  background: var(--bg);
  color: var(--text);
  border: 0.5px solid var(--sep-strong);
  border-radius: 10px;
  padding: 9px 11px;
  font: 15px/1.25 -apple-system, sans-serif;
}
.prompt-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.prompt-foot .s-btn { padding: 8px 13px; font-size: 13px; }
.cli-turn {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 0;
  flex: 0 0 auto;
}
.cli-step {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13.5px;
  line-height: 1.4;
  color: var(--text-2);
}
.cli-step.active {
  color: var(--text);
}
.cli-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-3);
  margin-top: 6px;
  flex: none;
}
.cli-step.active .cli-dot {
  background: var(--text-2);
  animation: pulse 1.6s ease-in-out infinite;
}
.cli-step-text {
  min-width: 0;
  word-break: break-word;
}
.cli-step-detail {
  color: var(--text-3);
  font-size: 12.5px;
}
.cli-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
  font-size: 13.5px;
  line-height: 1.4;
  flex: 0 0 auto;
}
.cli-glyph {
  flex: none;
  width: 12px;
  height: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #e07a5f;
  animation: pulse 1.6s ease-in-out infinite;
}
.cli-glyph svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
  stroke-linecap: round;
}
.cli-status[data-provider="codex"] .cli-glyph,
.cli-status[data-provider="codex"] .cli-status-verb { color: #64d2ff; }
.cli-status[data-provider="agy"] .cli-glyph,
.cli-status[data-provider="agy"] .cli-status-verb { color: #5e9eff; }
.cli-status-text {
  min-width: 0;
  word-break: break-word;
}
.cli-status-verb {
  color: #e07a5f;
  font-weight: 500;
}
.cli-status-meta {
  color: var(--text-3);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  margin-left: 5px;
}
@media (prefers-reduced-motion: reduce) {
  .cli-step.active .cli-dot, .cli-glyph { animation: none; }
}
.msg.user .msg-bubble code {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}
.msg.user .msg-bubble pre {
  background: rgba(0, 0, 0, 0.22);
  border-color: rgba(255, 255, 255, 0.2);
  color: #f4f4f6;
}
.msg.user .msg-bubble a { color: #fff; }
.msg.user .msg-bubble blockquote {
  border-left-color: rgba(255, 255, 255, 0.5);
  color: rgba(255, 255, 255, 0.9);
}
.msg.user .msg-bubble hr { border-top-color: rgba(255, 255, 255, 0.3); }
.msg.assistant .msg-bubble {
  max-width: 100%;
  color: #ececef;
}
.msg-bubble code {
  font-family: var(--mono);
  font-size: 12.5px;
  background: var(--surface-2);
  padding: 1px 5px;
  border-radius: 5px;
}
.msg-bubble pre {
  margin: 8px 0;
  padding: 10px 12px;
  background: var(--surface);
  border: 0.5px solid var(--sep);
  border-radius: 10px;
  font: 12px/1.45 var(--mono);
  white-space: pre;
  overflow-x: auto;
}
.msg-bubble pre code {
  background: transparent;
  padding: 0;
  border-radius: 0;
  font-size: inherit;
  color: inherit;
}
${LIGHTBOX_CSS}
.tool-fold {
  margin-top: 4px;
  max-width: 100%;
}
.msg:not(:has(.msg-bubble)) .tool-fold {
  margin-top: 0;
}
.tool-fold > summary {
  list-style: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 2px 0;
  font-size: 13.5px;
  line-height: 1.4;
  color: var(--text-2);
}
.tool-fold > summary::-webkit-details-marker { display: none; }
.tool-fold > summary .cli-dot { margin-top: 0; }
.tool-fold > summary .chev { width: 12px; height: 12px; transition: transform 150ms ease; opacity: 0.5; }
.tool-fold[open] > summary .chev { transform: rotate(90deg); }
.tool-fold.cli-step-fold { margin-top: 0; }
.tool-fold.cli-step-fold.active > summary { color: var(--text); }
.tool-fold.cli-step-fold.active > summary .cli-dot {
  background: var(--text-2);
  animation: pulse 1.6s ease-in-out infinite;
}
.tool-latest {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: inherit;
}
.tool-count {
  flex: none;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
.tool-items {
  margin: 5px 0 2px 2px;
  padding: 2px 0 2px 12px;
  border-left: 1px solid var(--sep-strong);
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--text-2);
}
.tool-step {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  word-break: break-word;
}
.tool-step .cli-dot {
  width: 4px;
  height: 4px;
  margin-top: 7px;
}
.step-note {
  font: 13px/1.42 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
  color: var(--text-2);
  word-break: break-word;
  padding: 2px 0;
}
.msg-updates {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
  padding-left: 10px;
  border-left: 2px solid var(--sep-strong);
  width: 100%;
}
.update-item {
  font-size: 13.5px;
  line-height: 1.44;
  color: var(--text-2);
  word-break: break-word;
}
.update-item > :first-child { margin-top: 0; }
.update-item > :last-child { margin-bottom: 0; }
.update-item p { margin: 0 0 6px; }
.update-item code {
  font-family: var(--mono);
  font-size: 12px;
  background: var(--surface-2);
  padding: 1px 4px;
  border-radius: 4px;
}
.work-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 2px 0;
  flex: 0 0 auto;
}
.work-top {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
}
.work-elapsed {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
.work-action {
  padding-left: 14px;
  font: 12px/1.35 var(--mono);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.queue-block {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  flex: 0 0 auto;
  margin-top: 2px;
}
.queue-head {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-3);
  padding-right: 4px;
}
.queue-action {
  appearance: none;
  border: 0.5px solid var(--sep-strong);
  background: var(--surface-2);
  color: var(--blue);
  font: 500 11px/1 -apple-system, sans-serif;
  padding: 4px 9px;
  border-radius: 999px;
  cursor: pointer;
}
.queue-action:active { opacity: 0.65; }
.msg-bubble.queued {
  padding: 9px 14px;
  border-radius: 18px 18px 4px 18px;
  background: var(--surface-2);
  border: 0.5px solid var(--sep-strong);
  color: var(--text-2);
  max-width: 84%;
}

.console {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  font: 11px/1.4 var(--mono);
  white-space: pre;
  color: #e4e4e7;
}
.jump-btn {
  position: absolute;
  right: 14px;
  bottom: 12px;
  display: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text);
  border: 0.5px solid var(--sep-strong);
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
  cursor: pointer;
}
.jump-btn svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

/* Native iOS Messages-style Composer */
.composer {
  position: relative;
  flex: none;
  background: var(--bg);
  padding: 8px 12px;
}
.keys { display: none; gap: 6px; overflow-x: auto; padding-bottom: 8px; scrollbar-width: none; }
.keys.open { display: flex; }
.keys::-webkit-scrollbar { display: none; }
.key-chip {
  flex: none;
  appearance: none;
  border: 0.5px solid var(--sep-strong);
  background: var(--surface);
  color: var(--text-2);
  border-radius: 7px;
  padding: 6px 10px;
  font: 500 12px/1 var(--mono);
}
.key-chip:active { background: var(--surface-2); color: var(--text); }
.capsule {
  display: flex;
  flex-direction: column;
  gap: 14px;
  background: var(--surface);
  border: 0.5px solid var(--sep-strong);
  border-radius: 22px;
  padding: 13px 12px 10px 15px;
  transition: border-color 120ms ease, background 120ms ease;
}
.capsule.hidden { display: none; }
.composer-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.composer-left, .composer-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.act-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  cursor: pointer;
}
.act-btn:active { background: var(--surface-2); color: var(--text); }
.act-btn svg { width: 22px; height: 22px; stroke: currentColor; fill: none; stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round; }
.send-circle:disabled { opacity: .45; cursor: wait; }
.mic-btn {
  appearance: none;
  border: 0;
  background: var(--surface-2);
  color: var(--text);
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.mic-btn {
  width: 44px;
  height: 44px;
  transition: background 120ms ease, color 120ms ease, transform 120ms ease;
}
.mic-btn:active, .mic-btn.pressed, .mic-btn[aria-expanded="true"] {
  background: #302024;
  color: #ff9b91;
}
.mic-btn.pressed { transform: scale(.9); }
.mic-btn svg, .voice-panel svg {
  width: 19px;
  height: 19px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.compose-input { position: relative; }
.voice-panel {
  --voice-accent: #ff9b91;
  position: absolute;
  bottom: calc(100% + 12px);
  right: 0;
  z-index: 3;
  width: min(324px, 100%);
  box-sizing: border-box;
  display: grid;
  gap: 12px;
  padding: 13px;
  border-radius: 24px;
  background: #202023;
  color: #f8f7f8;
  box-shadow: 0 12px 34px rgba(0, 0, 0, .48);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(7px) scale(.97);
  transform-origin: calc(100% - 80px) bottom;
  transition: transform 170ms cubic-bezier(.2,.8,.3,1), opacity 140ms, visibility 140ms;
}
.voice-panel.show {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: none;
}
.voice-panel::after {
  content: '';
  position: absolute;
  right: 77px;
  bottom: -5px;
  width: 11px;
  height: 11px;
  border-radius: 2px;
  background: inherit;
  transform: rotate(45deg);
  pointer-events: none;
}
.voice-panel.hold { width: min(248px, 100%); pointer-events: none; }
.voice-panel[data-intent="send"] { --voice-accent: #a3e6c5; }
.voice-panel[data-intent="cancel"] { --voice-accent: #ff8a82; }
.voice-top { display: flex; align-items: center; gap: 9px; }
.voice-state-icon {
  width: 29px;
  height: 29px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, .08);
  color: var(--voice-accent);
}
.voice-state-icon svg { width: 15px; height: 15px; }
.voice-state-icon svg[hidden] { display: none; }
.voice-heading { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 2px; }
.voice-title { font-size: 14px; line-height: 1.2; font-weight: 650; }
.voice-hint { color: #b9b7be; font-size: 12px; line-height: 1.3; }
.voice-time { color: #e2dfe5; font: 500 12px/1 var(--mono); }
.voice-dismiss {
  display: grid;
  place-items: center;
  border: 0;
  margin: -4px -4px -4px 0;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: transparent;
  color: #b9b7be;
  cursor: pointer;
}
.voice-dismiss:hover, .voice-dismiss:active { background: rgba(255, 255, 255, .09); color: #fff; }
.voice-dismiss[hidden], .voice-hint[hidden], .voice-time[hidden] { display: none; }
.voice-wave {
  display: none;
  width: 100%;
  height: 28px;
  border-radius: 12px;
  background: rgba(0, 0, 0, .16);
  color: var(--voice-accent);
}
.voice-panel.recording .voice-wave { display: block; }
.voice-actions {
  display: none;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.voice-panel.actions .voice-actions { display: grid; }
.voice-action {
  min-height: 44px;
  border: 0;
  border-radius: 13px;
  background: rgba(255, 255, 255, .08);
  color: #fff;
  font: 600 13px/1.2 -apple-system, sans-serif;
  cursor: pointer;
}
.voice-action.primary { background: #f3f1f5; color: #161519; }
.voice-action:active { opacity: .75; }
.voice-action[hidden] { display: none; }
.voice-action[hidden] + .voice-action { grid-column: 1 / -1; }
@media (prefers-reduced-motion: reduce) {
  .mic-btn, .voice-panel { transition: none; }
  .mic-btn.pressed { transform: none; }
}
.attach-preview {
  display: none;
  align-items: center;
  gap: 8px;
  padding: 0 2px 8px;
  overflow-x: auto;
  scrollbar-width: none;
}
.attach-preview.show { display: flex; }
.attach-preview::-webkit-scrollbar { display: none; }
.attachment-file-icon {
  display: grid; flex: none; place-items: center; width: 34px; height: 34px;
  border-radius: 7px; background: var(--surface-2); color: var(--text-2);
}
.attachment-file-icon svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.attach-item {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--surface);
  border: 0.5px solid var(--sep-strong);
  border-radius: 10px;
  padding: 4px 8px 4px 4px;
  font-size: 11.5px;
  color: var(--text-2);
}
.attach-item img { width: 38px; height: 38px; border-radius: 7px; object-fit: cover; }
.attach-remove {
  appearance: none;
  border: 0;
  background: var(--surface-2);
  color: var(--text);
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 11px;
  cursor: pointer;
}
.drop-overlay {
  display: none;
  position: absolute;
  inset: 8px;
  z-index: 45;
  border-radius: 18px;
  border: 2px dashed var(--blue);
  background: rgba(10, 132, 255, 0.14);
  backdrop-filter: blur(6px);
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  pointer-events: none;
}
#screen-thread.drag-over .drop-overlay { display: flex; }
.prompt-input {
  width: 100%;
  min-height: 28px;
  resize: none;
  background: transparent;
  color: var(--text);
  border: 0;
  outline: none;
  padding: 2px 2px 4px;
  font: 16px/1.45 -apple-system, sans-serif;
  max-height: 180px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.prompt-input::placeholder { color: var(--text-3); }
.send-circle {
  appearance: none;
  border: 0;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--text);
  color: #000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  cursor: pointer;
}
.send-circle:active { opacity: 0.75; }
.send-circle svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; }

/* Clean Native Quotas List */
.usage-updated {
  padding: 6px 16px 2px;
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.usage-row {
  padding: 12px 16px;
  border-bottom: 0.5px solid var(--sep);
}
.usage-row:last-child { border-bottom: 0; }
.usage-top { display: flex; align-items: center; gap: 12px; }
.usage-meta { flex: 1; min-width: 0; }
.usage-name { font-size: 15px; font-weight: 500; }
.usage-sub { font-size: 12.5px; color: var(--text-2); margin-top: 1px; }
.usage-val { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; flex: none; }
.usage-val.ok { color: var(--ok); }
.usage-val.warn { color: var(--warn); }
.usage-val.bad { color: var(--bad); }
.usage-val.blue { color: var(--blue); }
.bar-track { height: 3px; background: var(--surface-2); border-radius: 99px; overflow: hidden; margin-top: 9px; margin-left: 36px; }
.bar-fill { height: 100%; border-radius: 99px; }
.bar-fill.ok { background: var(--ok); }
.bar-fill.warn { background: var(--warn); }
.bar-fill.bad { background: var(--bad); }

/* Floating Liquid Glass Bottom Dock */
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 14px 18px max(14px, env(safe-area-inset-bottom));
  pointer-events: none;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.45) 58%, rgba(0, 0, 0, 0) 100%);
}
.tabbar.hidden { display: none; }
.tab-dock {
  position: relative;
  pointer-events: auto;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  padding: 4px;
  width: min(256px, calc(100% - 62px));
  height: 52px;
  border-radius: 999px;
  background: rgba(24, 25, 31, 0.74);
  backdrop-filter: saturate(200%) blur(28px);
  -webkit-backdrop-filter: saturate(200%) blur(28px);
  border: 0.5px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    inset 0 0.5px 0 rgba(255, 255, 255, 0.2),
    inset 0 -0.5px 0 rgba(0, 0, 0, 0.45),
    0 12px 32px rgba(0, 0, 0, 0.65);
}
.tab-slider {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc(50% - 4px);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.08) 100%);
  border: 0.5px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    inset 0 0.5px 0 rgba(255, 255, 255, 0.22),
    0 4px 12px rgba(0, 0, 0, 0.35);
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}
.tab-dock[data-active="usage"] .tab-slider {
  transform: translateX(100%);
}
.tab-item {
  position: relative;
  z-index: 1;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 12px;
  border-radius: 999px;
  font: 600 13px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
  letter-spacing: -0.01em;
  cursor: pointer;
  transition: color 180ms ease, transform 120ms ease;
}
.tab-item:active { transform: scale(0.95); }
.tab-item svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tab-item.active { color: #ffffff; }
.tab-item.active svg { transform: scale(1.06); }
.tab-fab {
  pointer-events: auto;
  appearance: none;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 0.5px solid rgba(100, 175, 255, 0.35);
  background: linear-gradient(180deg, rgba(28, 142, 255, 0.92) 0%, rgba(10, 118, 238, 0.92) 100%);
  backdrop-filter: saturate(180%) blur(24px);
  -webkit-backdrop-filter: saturate(180%) blur(24px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  cursor: pointer;
  box-shadow:
    inset 0 0.5px 0 rgba(255, 255, 255, 0.38),
    0 10px 26px rgba(10, 132, 255, 0.38),
    0 4px 12px rgba(0, 0, 0, 0.55);
  transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), filter 140ms ease;
}
.tab-fab:active { transform: scale(0.92); filter: brightness(0.92); }
.tab-fab svg {
  width: 22px;
  height: 22px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
@media (prefers-reduced-motion: reduce) {
  .tab-slider, .tab-item, .tab-item svg, .tab-fab { transition: none; }
}

/* Native Bottom Sheet */
.sheet-bg {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(6px);
  display: none;
  align-items: flex-end;
  justify-content: center;
  z-index: 60;
}
.sheet {
  width: 100%;
  max-width: 540px;
  background: var(--surface);
  border-top: 0.5px solid var(--sep-strong);
  border-radius: 20px 20px 0 0;
  padding: 18px 16px max(18px, env(safe-area-inset-bottom));
}
.sheet h3 { margin: 0 0 14px; font-size: 17px; font-weight: 600; letter-spacing: -0.02em; }
.field { margin-bottom: 12px; }
.field label { display: block; font-size: 12px; color: var(--text-2); margin-bottom: 5px; }
.field input, .field select {
  width: 100%;
  background: var(--bg);
  color: var(--text);
  border: 0.5px solid var(--sep-strong);
  border-radius: 10px;
  padding: 11px 12px;
  font: 16px/1.2 -apple-system, sans-serif;
}
.sheet-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; }
.s-btn {
  appearance: none;
  border: 0.5px solid var(--sep-strong);
  background: var(--surface-2);
  color: var(--text);
  border-radius: 10px;
  padding: 9px 16px;
  font: 500 14px/1 -apple-system, sans-serif;
}
.s-btn.primary { background: var(--blue); border-color: var(--blue); color: #fff; font-weight: 600; }
.attachment-hint { margin: 0 4px 6px; color: var(--text-2); font-size: 12px; }
.attachment-hint:empty { display: none; }
.thread-actions { display: grid; gap: 6px; }
.thread-actions button { min-height: 44px; text-align: left; }
.thread-actions button.danger { color: #ff6961; }
.close-thread-summary { margin: -6px 0 16px; color: var(--text-2); overflow-wrap: anywhere; }
.close-thread-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.close-thread-buttons .s-btn { min-height: 44px; }
.close-thread-buttons .danger { background: #752824; border-color: #752824; color: #fff; }
#close-thread-confirmation .thread-close-error { margin: 0 0 12px; }
.load-history { align-self: center; margin: 6px 0; }
#thread-action-btn[hidden], #filters-bar[hidden], #hidden-filter[hidden], .thread-actions[hidden], .thread-actions [hidden] { display: none; }
${MOTION_CSS}
${QUEUE_CSS}
${NEW_THREAD_CSS}
${RECENT_CSS}
${SEARCH_CSS}
${APP_VIEW_CSS}
</style>
</head>
<body>
<div class="app">
  <header class="navbar" id="main-header">
    <div class="nav-title" id="nav-title">Agent Hub</div>${SEARCH_BAR_HTML}
    <div class="nav-actions">${SEARCH_BUTTON_HTML}
      <button class="nav-btn" id="project-group-btn" onclick="toggleProjectGrouping()" aria-label="Group by project" title="Group by project">
        <svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
      </button>
      <button class="nav-btn" id="push-btn" onclick="togglePush()" aria-label="Notifications">
        <svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
        <i class="badge-dot"></i>
      </button>
      <button class="nav-btn" id="refresh-btn" onclick="manualRefresh()" aria-label="Refresh">
        <svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
      </button>
    </div>
  </header>

  <section class="screen active" id="screen-threads">
    <div class="filters" id="filters-bar" hidden>
      <button class="filter-tab active" data-filter="all" onclick="setFilter('all')">All</button>
      <button class="filter-tab" data-filter="hidden" id="hidden-filter" onclick="setFilter('hidden')">Hidden</button>
    </div>
    <div class="ptr" id="ptr-threads">Pull down to refresh</div>
    <p class="thread-close-error" id="thread-list-close-error" role="alert" hidden></p>
    <div class="scroll-body" id="threads-body"></div>
  </section>

  <section class="screen" id="screen-thread">
    <header class="thread-nav" id="thread-nav">
      <div class="thread-head">
        <div class="thread-title-line">
          <img id="th-logo" alt="">
          <h1 class="thread-head-text" id="th-title"></h1>
        </div>
        <div class="thread-parent-title" id="thread-parent-title" hidden></div>
      </div>
      <div class="thread-tools">
        <button class="nav-btn" id="mode-btn" style="display:none" onclick="toggleViewMode()" aria-label="Toggle between Chat and Raw terminal">
          <svg viewBox="0 0 24 24"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
        </button>
        <button class="nav-btn" id="keys-btn" style="display:none" onclick="toggleKeys()" aria-label="Special keys">
          <svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><line x1="6" y1="10" x2="6.01" y2="10"/><line x1="10" y1="10" x2="10.01" y2="10"/><line x1="14" y1="10" x2="14.01" y2="10"/><line x1="18" y1="10" x2="18.01" y2="10"/><line x1="7" y1="14" x2="17" y2="14"/></svg>
        </button>
      </div>
    </header>
    <div class="drop-overlay">Drop image here to attach</div>
    <div class="thread-body">
      <div class="chat-stream" id="chat-stream"></div>
      <pre class="console" id="console" style="display:none"></pre>
      <button class="jump-btn" id="jump-btn" onclick="scrollToBottom(true)" aria-label="Jump to bottom">
        <svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
    </div>
    <div class="subagent-bar" id="subagent-strip">
      <button type="button" class="work-disclosure" id="work-disclosure" aria-expanded="true" aria-controls="work-panel">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
        <span>Subagents &amp; background tasks</span>
        <span class="work-disclosure-status" id="work-disclosure-status"></span>
      </button>
      <div class="work-panel" id="work-panel">
        <div class="work-panel-clip">
          <div class="work-panel-content">
            <section id="subagent-work" hidden aria-labelledby="subagent-work-label">
              <div class="work-label" id="subagent-work-label">Subagents</div>
              <div class="work-entries" id="subagent-entries"></div>
            </section>
            <section id="background-work" hidden aria-labelledby="background-work-label">
              <div class="work-label" id="background-work-label">Background tasks</div>
              <div class="work-entries" id="background-work-entries"></div>
            </section>
          </div>
        </div>
      </div>
    </div>
    <section class="queue-dock" id="queue-dock" aria-label="Queue" hidden>
      <div class="queue-card">
        <div class="queue-top"><span id="queue-title" role="status"></span><button type="button" id="queue-action" onclick="queueHeaderAction()"></button></div>
        <div class="queue-rows" id="queue-rows"></div>
      </div>
    </section>
    <div class="composer" id="thread-dock">
      ${APP_CHAT_HTML}
      <div class="keys" id="keys-row">
        <button class="key-chip" onclick="sendSpecial('Enter')">Enter</button>
        <button class="key-chip" onclick="sendSpecial('Escape')">Esc</button>
        <button class="key-chip" onclick="sendSpecial('C-c')">Ctrl+C</button>
        <button class="key-chip" onclick="sendSpecial('Up')">↑</button>
        <button class="key-chip" onclick="sendSpecial('Down')">↓</button>
        <button class="key-chip" onclick="sendSpecial('Tab')">Tab</button>
        <button class="key-chip" onclick="sendLiteral('y')">y</button>
        <button class="key-chip" onclick="sendLiteral('n')">n</button>
      </div>
      <p class="attachment-hint" id="attachment-hint" role="status"></p>
      <div class="attach-preview" id="attach-preview"></div>
      <input type="file" id="file-input" multiple hidden onchange="handleFilePick(this)">
      <div class="compose-input">
        <div class="capsule" id="composer-capsule">
          <textarea id="prompt" class="prompt-input" rows="1" placeholder="Message" enterkeyhint="send"></textarea>
          <div class="composer-tools">
            <div class="composer-left">
              <button type="button" class="act-btn" onclick="document.getElementById('file-input').click()" aria-label="Attach images or files" title="Attach">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 13 6.5-6.5a3 3 0 0 1 4.2 4.2l-8 8a5 5 0 0 1-7-7l8-8"/><path d="m7 14 7.5-7.5"/></svg>
              </button>
            </div>
            <div class="composer-right">
              <button type="button" class="mic-btn" id="mic-btn" aria-label="Tap or hold to dictate" aria-expanded="false" aria-controls="voice-panel">
                <svg id="mic-ico" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
              </button>
              <button type="button" class="send-circle" id="send-button" onclick="sendPrompt()" aria-label="Send">
                <svg viewBox="0 0 24 24"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
              </button>
            </div>
          </div>
        </div>
        <div class="voice-panel" id="voice-panel" aria-hidden="true">
          <div class="voice-top">
            <span class="voice-state-icon" aria-hidden="true">
              <svg id="voice-record-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/></svg>
              <svg id="voice-send-icon" viewBox="0 0 24 24" hidden><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
              <svg id="voice-cancel-icon" viewBox="0 0 24 24" hidden><path d="m6 6 12 12M18 6 6 18"/></svg>
            </span>
            <div class="voice-heading">
              <span class="voice-title" id="voice-label" role="status"></span>
              <span class="voice-hint" id="voice-hint"></span>
            </div>
            <span class="voice-time" id="voice-time" aria-hidden="true"></span>
            <button type="button" class="voice-dismiss" id="voice-dismiss" onclick="cancelDictation()" aria-label="Cancel dictation">
              <svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg>
            </button>
          </div>
          <canvas class="voice-wave" id="voice-wave" aria-hidden="true"></canvas>
          <div class="voice-actions">
            <button type="button" class="voice-action" id="voice-draft" onclick="finishDictation('draft')">Insert draft</button>
            <button type="button" class="voice-action primary" id="voice-send" onclick="finishDictation('send')">Send now</button>
          </div>
        </div>
      </div>
    </div>
    <nav class="thread-menu" id="thread-menu" aria-label="Thread menu">
      <div class="thread-menu-clip"><div class="thread-menu-row">
        <button type="button" class="menu-btn model-trigger" id="th-model-btn" onclick="openModelModal()">
          <span id="th-model-text"></span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        ${APP_BUTTON_HTML}
        <button type="button" class="menu-btn" id="thread-action-btn" onclick="openThreadActions()" aria-label="Thread actions" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg>
        </button>
        <button type="button" class="menu-btn" id="thread-main-btn" onclick="goToMainThread()" aria-label="Main thread" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 20h-6a4 4 0 0 1-4-4V5"/><path d="m4.5 9.5 4.5-5 4.5 5"/></svg>
        </button>
        <button type="button" class="menu-btn" id="thread-home-btn" onclick="goHome()" aria-label="Home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/></svg>
        </button>
      </div></div>
    </nav>
  </section>

  ${APP_VIEW_HTML}

  <section class="screen" id="screen-usage">
    <div class="ptr" id="ptr-usage">Pull down to refresh</div>
    <div class="scroll-body" id="usage-body"><div class="empty-msg">Loading quotas...</div></div>
  </section>

  <nav class="tabbar" id="tabbar">
    <div class="tab-dock" id="tab-dock" data-active="threads">
      <div class="tab-slider" aria-hidden="true"></div>
      <button class="tab-item active" data-tab="threads" onclick="setTab('threads')">
        <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span>Threads</span>
        <span class="tab-badge" id="tab-unread-badge"></span>
      </button>
      <button class="tab-item" data-tab="usage" onclick="setTab('usage')">
        <svg viewBox="0 0 24 24"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>
        <span>Quotas</span>
      </button>
    </div>
    <button type="button" class="tab-fab" onclick="openNewThread()" aria-label="New thread">
      <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    </button>
  </nav>
</div>

${LIGHTBOX_HTML}
<div class="sheet-bg" id="folder-sheet" onclick="if(event.target===this)closeFolders()">
  <div class="sheet">
    <h3>Folder</h3>
    <div id="folder-list" class="model-list folder-list" role="radiogroup" aria-label="Folder"></div>
  </div>
</div>

<div class="sheet-bg" id="model-sheet" onclick="if(event.target===this)closeModelModal()">
  <div class="sheet">
    <h3>Model &amp; reasoning</h3>
    <div class="field">
      <div id="edit-model" class="model-list" role="radiogroup" aria-label="Model"></div>
    </div>
    <div class="field">
      <label>Reasoning</label>
      <div class="effort-seg" id="edit-effort-seg"></div>
    </div>
    <div class="sheet-actions">
      <button class="s-btn" onclick="closeModelModal()">Cancel</button>
      <button class="s-btn primary" id="apply-model-btn" onclick="applyThreadModel()">Apply</button>
    </div>
  </div>
</div>


<div class="sheet-bg" id="thread-action-sheet" onclick="if(event.target===this)closeThreadActions()">
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="thread-action-title">
    <h3 id="thread-action-title">Thread actions</h3>
    <div class="thread-actions" id="thread-actions-menu">
      <button type="button" class="s-btn" id="thread-close" onclick="showCloseThreadConfirmation()">Close session</button>
      <button type="button" class="s-btn" id="thread-hide" onclick="manageThread('hide')">Hide from thread list</button>
      <button type="button" class="s-btn" id="thread-show" onclick="manageThread('show')">Show in thread list</button>
      <button type="button" class="s-btn danger" id="thread-delete" onclick="manageThread('delete')">Delete history</button>
      <button type="button" class="s-btn" onclick="closeThreadActions()">Cancel</button>
    </div>
    <div id="close-thread-confirmation" hidden>
      <p class="close-thread-summary"><strong id="close-thread-name"></strong><br>Message history will be kept.</p>
      <p class="thread-close-error" id="thread-sheet-close-error" role="alert" hidden></p>
      <div class="close-thread-buttons">
        <button type="button" class="s-btn" id="cancel-close-thread" onclick="closeThreadActions()">Cancel</button>
        <button type="button" class="s-btn danger" id="confirm-close-thread" onclick="manageThread('close')">Close session</button>
      </div>
    </div>
  </div>
</div>

<script>
let threads = [];
let filter = 'all';
let tab = 'threads';
let openItem = null;
let threadParents = [];
// How many of threadParents were never shown, because the subthread was opened straight from the list.
let unseenParents = 0;
let threadLayers = [];
let activeChildren = [];
let lastSubagentMarkup = '';
let lastBackgroundMarkup = '';
let workPreferenceKey = null;
let viewMode = 'chat';
let chatSupported = false;
let pendingEcho = [];
let lastChatBusy = false;
let lastChatPendingSession = false;
let managingThread = false;
let attachments = [];
let voice = null;
let wakeLock = null;
let keepAwakeVideo = null;
let messageCopyTexts = [];
let micGesture = null;
let audioCtx = null;
let voiceSamples = [];
let waveRaf = null;
const readingThreads = new Set();
let codexHistory = null;
let rowSwipe = null;
let suppressedRow = null;
let revealedClose = null;
let closingRow = null;

function isThreadUnread(item) {
  return item?.kind === 'main' && Boolean(item.readyAtMs && item.readyAtMs > (item.readAtMs || 0));
}

async function acknowledgeRead(items) {
  const pending = items.filter((item) => isThreadUnread(item) && !readingThreads.has(item.id));
  if (!pending.length) return;
  const updates = pending.map(({ provider, id, readyAtMs }) => ({ provider, id, readyAtMs }));
  for (const update of updates) readingThreads.add(update.id);
  try {
    const response = await fetch('/api/threads/read', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ threads: updates }),
    });
    if (!response.ok) return;
    for (const update of updates) {
      for (const item of [...threads, openItem]) {
        if (item?.id === update.id && item.provider === update.provider) {
          item.readAtMs = Math.max(item.readAtMs || 0, update.readyAtMs);
        }
      }
    }
    if (!openItem) renderThreads();
  } catch {
    // The visible thread can retry on its next refresh.
  } finally {
    for (const update of updates) readingThreads.delete(update.id);
  }
}

function markVisibleThreadRead() {
  if (!openItem || document.visibilityState !== 'visible' || viewMode !== 'chat' || !autoFollow) return;
  void acknowledgeRead([openItem]);
}

window.markAllRead = () => acknowledgeRead(threads.filter((thread) => !thread.hidden));
let activeTurnStartMs = null;
let activeBusyTick = null;
let sendingQueuedState = null;
let lastQueuedTexts = [];
let chatTimer = null;
let chatPollInFlight = false;
let lastChatSig = '';
let lastBaseSig = '';
let lastStreamingText = '';
let lastLiveToolLabel = '';
let liveWorkOpen = false;
let activeInteractivePrompt = null;
let activeCustomPromptIdx = null;
let respondingPrompt = false;
let es = null;
let autoFollow = true;

const WORKING = '<span class="working" role="img" aria-label="Working"><i></i><i></i><i></i></span>';
const LOGOS = {
  claude: '/assets/claude.svg',
  codex: '/assets/codex.svg',
  agy: '/assets/agy.png',
};
let lastUsageData = null;
let lastUsageAt = 0;

let MODEL_CATALOG = __MODEL_CATALOG__;

async function refreshModelCatalog(onChange) {
  try {
    const r = await fetch('/api/models');
    if (!r.ok) return;
    const next = await r.json();
    if (JSON.stringify(next) === JSON.stringify(MODEL_CATALOG)) return;
    MODEL_CATALOG = next;
    onChange();
  } catch {
    // Offline: keep the list the page was loaded with.
  }
}

let selectedEditEffort = 'high';
const CHEV = '<svg class="chev" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>';
const COPY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const KEEP_AWAKE_VIDEO_SRC = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMqbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlV0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHNbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABeG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAThzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMACDxYuSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAApAAAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAABAAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAAChgAAAAoAAAAUc3RjbwAAAAAAAAABAAADWgAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjMuMS4xMDIAAAAIZnJlZQAAAphtZGF0AAACcAYF//9s3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTAgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MToweDExMSBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MCBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MCBrZXlpbnQ9MjUwIGtleWludF9taW49MSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAAA5liIQFv///D0UAAU9/gAAAAAZBmjgK+oA=';

function copyButtonHtml(text) {
  const idx = messageCopyTexts.length;
  messageCopyTexts.push(String(text || ''));
  return '<div class="msg-actions"><button type="button" class="msg-copy" data-copy-idx="' + idx + '" aria-label="Copy message">' + COPY_ICON + '<span>Copy</span></button></div>';
}

const threadsBody = document.getElementById('threads-body');
const chatEl = document.getElementById('chat-stream');
const consoleEl = document.getElementById('console');
const modeBtn = document.getElementById('mode-btn');
const keysBtn = document.getElementById('keys-btn');
const jumpBtn = document.getElementById('jump-btn');
const promptEl = document.getElementById('prompt');

${LIGHTBOX_JS}
${MOTION_JS}
${QUEUE_JS}
${NEW_THREAD_JS}
${RECENT_JS}
${SEARCH_JS}
${APP_VIEW_JS}
function esc(s) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function ago(ms) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return s + 's';
  if (s < 3600) return Math.round(s / 60) + 'm';
  if (s < 86400) return Math.round(s / 3600) + 'h';
  return Math.round(s / 86400) + 'd';
}

function logoHtml(provider, isLive) {
  const img = LOGOS[provider] ? '<img src="' + LOGOS[provider] + '" alt="">' : '<span style="font:600 12px/1 var(--mono);color:var(--text-2)">&gt;_</span>';
  return '<div class="logo-wrap">' + img + (isLive ? '<i class="live-dot"></i>' : '') + '</div>';
}

const ANSI_COLORS = {
  30: '#52525b', 31: '#ff453a', 32: '#30d158', 33: '#ffd60a',
  34: '#0a84ff', 35: '#bf5af2', 36: '#64d2ff', 37: '#e4e4e7',
  90: '#63636e', 91: '#ff6961', 92: '#63e6be', 93: '#ffe566',
  94: '#66b2ff', 95: '#da8fff', 96: '#8be9fd', 97: '#ffffff',
};

function ansiToHtml(raw) {
  const parts = String(raw || '').split(/(\x1b\\[[0-9;]*m)/g);
  let out = '', color = null, bold = false, dim = false;
  for (const part of parts) {
    const m = part.match(/^\x1b\\[([0-9;]*)m$/);
    if (m) {
      for (const code of (m[1] || '0').split(';').map(Number)) {
        if (code === 0) { color = null; bold = false; dim = false; }
        else if (code === 1) bold = true;
        else if (code === 2) dim = true;
        else if (code === 22) { bold = false; dim = false; }
        else if (code === 39) color = null;
        else if (ANSI_COLORS[code]) color = ANSI_COLORS[code];
      }
      continue;
    }
    const clean = part.replace(/\x1b\\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\\][^\\x07]*\\x07/g, '');
    if (!clean) continue;
    const st = [];
    if (color) st.push('color:' + color);
    if (bold) st.push('font-weight:600');
    if (dim) st.push('opacity:.65');
    out += st.length ? '<span style="' + st.join(';') + '">' + esc(clean) + '</span>' : esc(clean);
  }
  return out;
}

function renderInlineMd(raw) {
  const tick = String.fromCharCode(96);
  const tokens = [];
  let s = esc(raw).replace(new RegExp(tick + '([^' + tick + '\\n]+)' + tick, 'g'), (_, code) => {
    const idx = tokens.length;
    tokens.push('<code>' + code + '</code>');
    return '\\u0000C' + idx + '\\u0000';
  });
  s = s.replace(/\\[([^\\]]+)\\]\\(([^)\\s]+)\\)/g, (_, label, url) => {
    const idx = tokens.length;
    if (/^https?:\\/\\//i.test(url)) {
      tokens.push('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>');
    } else {
      tokens.push('<code>' + label + '</code>');
    }
    return '\\u0000C' + idx + '\\u0000';
  });
  s = s.replace(/\\*\\*([^\\n*]+?)\\*\\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^\\n_]+?)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^\\n~]+?)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[\\s(])\\*([^\\s*](?:[^*]*?[^\\s*])?)\\*(?=[\\s).,;:!?]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\\s(])_([^\\s_](?:[^_]*?[^\\s_])?)_(?=[\\s).,;:!?]|$)/g, '$1<em>$2</em>');
  return s.replace(/\\u0000C(\\d+)\\u0000/g, (_, idx) => tokens[Number(idx)] || '');
}

function renderMdBlocks(chunk) {
  const lines = String(chunk || '').replace(/\\r\\n/g, '\\n').split('\\n');
  const out = [];
  let i = 0;
  const isTableSep = (line) => /^\\s*\\|?(?:\\s*:?-{3,}:?\\s*\\|)+\\s*:?-{3,}:?\\s*\\|?\\s*$/.test(line);
  const splitRow = (line) => line.trim().replace(/^\\|/, '').replace(/\\|$/, '').split('|').map((c) => c.trim());

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }

    const hMatch = line.match(/^\\s*(#{1,4})\\s+(.+)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      out.push('<h' + lvl + '>' + renderInlineMd(hMatch[2].trim()) + '</h' + lvl + '>');
      i += 1;
      continue;
    }

    if (/^\\s*(?:[-*_]\\s*){3,}$/.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = splitRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(splitRow(lines[i]));
        i += 1;
      }
      let tbl = '<div class="md-table-wrap"><table><thead><tr>';
      for (const h of headers) tbl += '<th>' + renderInlineMd(h) + '</th>';
      tbl += '</tr></thead><tbody>';
      for (const r of bodyRows) {
        tbl += '<tr>';
        for (let c = 0; c < headers.length; c += 1) tbl += '<td>' + renderInlineMd(r[c] || '') + '</td>';
        tbl += '</tr>';
      }
      tbl += '</tbody></table></div>';
      out.push(tbl);
      continue;
    }

    if (/^\\s*>\\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\\s*>\\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\\s*>\\s?/, ''));
        i += 1;
      }
      out.push('<blockquote>' + qLines.map((l) => renderInlineMd(l)).join('<br>') + '</blockquote>');
      continue;
    }

    if (/^\\s*[-*•]\\s+/.test(line)) {
      const items = [];
      while (i < lines.length) {
        const lm = lines[i].match(/^\\s*[-*•]\\s+(.*)$/);
        if (lm) {
          items.push(lm[1]);
          i += 1;
        } else if (items.length && /^\\s{2,}\\S/.test(lines[i]) && !/^\\s*(?:#|\\d+\\.\\s|>)/.test(lines[i])) {
          items[items.length - 1] += ' ' + lines[i].trim();
          i += 1;
        } else if (!lines[i].trim()) {
          let k = i;
          while (k < lines.length && !lines[k].trim()) k += 1;
          if (k < lines.length && /^\\s*[-*•]\\s+/.test(lines[k])) {
            i = k;
          } else {
            break;
          }
        } else {
          break;
        }
      }
      out.push('<ul>' + items.map((it) => '<li>' + renderInlineMd(it) + '</li>').join('') + '</ul>');
      continue;
    }

    const firstOl = line.match(/^\\s*(\\d+)\\.\\s+(.*)$/);
    if (firstOl) {
      const startNum = Number(firstOl[1]) || 1;
      const items = [];
      while (i < lines.length) {
        const lm = lines[i].match(/^\\s*(\\d+)\\.\\s+(.*)$/);
        if (lm) {
          items.push({ num: Number(lm[1]) || (items.length + startNum), text: lm[2], subItems: [] });
          i += 1;
        } else if (items.length) {
          const subBullet = lines[i].match(/^\\s{2,}[-*•]\\s+(.*)$/);
          if (subBullet) {
            items[items.length - 1].subItems.push(subBullet[1]);
            i += 1;
          } else if (/^\\s{2,}\\S/.test(lines[i]) && !/^\\s*(?:#|>)/.test(lines[i])) {
            const cur = items[items.length - 1];
            if (cur.subItems.length) cur.subItems[cur.subItems.length - 1] += ' ' + lines[i].trim();
            else cur.text += ' ' + lines[i].trim();
            i += 1;
          } else if (!lines[i].trim()) {
            let k = i;
            while (k < lines.length && !lines[k].trim()) k += 1;
            if (k < lines.length && (/^\\s*\\d+\\.\\s+/.test(lines[k]) || /^\\s{2,}[-*•]\\s+/.test(lines[k]))) {
              i = k;
            } else {
              break;
            }
          } else {
            break;
          }
        } else {
          break;
        }
      }
      const olOpen = startNum !== 1 ? '<ol start="' + startNum + '">' : '<ol>';
      const liHtml = items.map((it) => {
        const sub = it.subItems.length
          ? '<ul>' + it.subItems.map((s) => '<li>' + renderInlineMd(s) + '</li>').join('') + '</ul>'
          : '';
        return '<li value="' + it.num + '">' + renderInlineMd(it.text) + sub + '</li>';
      }).join('');
      out.push(olOpen + liHtml + '</ol>');
      continue;
    }

    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\\s*(?:#{1,4}\\s|[-*•]\\s|\\d+\\.\\s|>\\s?|(?:[-*_]\\s*){3,}$)/.test(lines[i])
    ) {
      if (lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) break;
      pLines.push(lines[i]);
      i += 1;
    }
    if (pLines.length) {
      out.push('<p>' + pLines.map((l) => renderInlineMd(l)).join('<br>') + '</p>');
    } else {
      out.push('<p>' + renderInlineMd(line) + '</p>');
      i += 1;
    }
  }
  return out.join('');
}

function renderMdLite(text) {
  const fence = String.fromCharCode(96, 96, 96);
  const parts = String(text || '').split(new RegExp('(' + fence + '[\\\\s\\\\S]*?' + fence + ')', 'g'));
  return parts.map((p) => {
    if (p.startsWith(fence) && p.endsWith(fence) && p.length >= 6) {
      const inner = p.slice(3, -3).replace(/^[a-z0-9_+-]*\\r?\\n/i, '');
      return '<pre><code>' + esc(inner) + '</code></pre>';
    }
    return renderMdBlocks(p);
  }).join('');
}

window.setTab = (name) => {
  if (openItem) closeThread({ toOverview: true });
  const changed = tab !== name;
  if (changed) closeSearch();
  tab = name;
  document.getElementById('search-btn').hidden = name !== 'threads';
  document.getElementById('nav-title').textContent = name === 'usage' ? 'Quotas' : 'Agent Hub';
  for (const el of document.querySelectorAll('.screen')) {
    el.classList.toggle('active', el.id === 'screen-' + name);
  }
  const dock = document.getElementById('tab-dock');
  if (dock) dock.dataset.active = name;
  for (const el of document.querySelectorAll('.tab-item')) {
    el.classList.toggle('active', el.dataset.tab === name);
  }
  syncProjectGroupBtn();
  if (changed) animateTab(name);
  if (name === 'usage') fetchUsage(false);
};

window.setFilter = (f) => {
  revealCloseAction(null);
  filter = f;
  for (const el of document.querySelectorAll('.filter-tab')) {
    el.classList.toggle('active', el.dataset.filter === f);
  }
  renderThreads();
};

let groupByProject = localStorage.getItem('ah_group_by_project') === '1';
let recentOpen = false;
let collapsedLanes = new Set();
let sectionAnimUntil = 0;
try {
  const savedLanes = JSON.parse(localStorage.getItem('ah_collapsed_lanes') || '[]');
  if (Array.isArray(savedLanes)) collapsedLanes = new Set(savedLanes);
} catch {}

function syncProjectGroupBtn() {
  const btn = document.getElementById('project-group-btn');
  if (!btn) return;
  btn.classList.toggle('active', groupByProject);
  btn.hidden = tab !== 'threads';
}

window.toggleProjectGrouping = () => {
  groupByProject = !groupByProject;
  try { localStorage.setItem('ah_group_by_project', groupByProject ? '1' : '0'); } catch {}
  syncProjectGroupBtn();
  renderThreads();
};

function toggleLaneCollapse(laneKey, btnEl) {
  let nextCollapsed = false;
  if (laneKey === 'recent') {
    recentOpen = !recentOpen;
    nextCollapsed = !recentOpen;
  } else {
    if (collapsedLanes.has(laneKey)) {
      collapsedLanes.delete(laneKey);
      nextCollapsed = false;
    } else {
      collapsedLanes.add(laneKey);
      nextCollapsed = true;
    }
    try { localStorage.setItem('ah_collapsed_lanes', JSON.stringify([...collapsedLanes])); } catch {}
  }
  const section = btnEl ? btnEl.closest('section.tb-section') : null;
  if (section) {
    sectionAnimUntil = Date.now() + 260;
    section.classList.toggle('collapsed', nextCollapsed);
    if (laneKey === 'recent') section.querySelector('.tb-sec-body').inert = nextCollapsed;
    btnEl.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
  } else {
    renderThreads();
  }
}

function laneKindForThread(s) {
  if (s.issue && s.issue.status && s.issue.status.name) {
    const st = s.issue.status;
    return {
      key: 'status:' + (st.type || '') + ':' + st.name,
      kind: 'status',
      type: st.type || '',
      title: st.name,
      color: st.color || '#8e9299',
      position: Number(st.position) || 0,
    };
  }
  if (s.issueKey) {
    return { key: 'unknownStatus', kind: 'unknown', type: '', title: 'Unknown status', color: '#8e9299', position: 0 };
  }
  return { key: 'otherTabs', kind: 'other', type: '', title: 'Other threads', color: '#8e9299', position: 0 };
}

function laneOrder(lane) {
  if (lane.kind === 'other') return 8;
  if (lane.kind === 'unknown') return 7;
  if (lane.type === 'triage') return 0;
  if (lane.type === 'backlog') return 1;
  if (lane.type === 'unstarted') return 2;
  if (lane.type === 'started') return 3;
  if (lane.type === 'completed') return 4;
  if (lane.type === 'canceled' || lane.type === 'duplicate') return 5;
  return 6;
}

function linearStatusIconHtml(lane) {
  const color = esc(lane.color || '#8e9299');
  if (lane.kind === 'other') {
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 5 7 8.5 3 12"/><line x1="8.5" y1="12" x2="13" y2="12"/></svg></span>';
  }
  if (lane.kind === 'unknown') {
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="6"/><path d="M6.4 6.2a1.7 1.7 0 1 1 2.5 1.5c-.6.3-.9.7-.9 1.3" stroke-linecap="round"/><circle cx="8" cy="11.4" r="0.6" fill="currentColor" stroke="none"/></svg></span>';
  }
  if (lane.type === 'backlog') {
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="1.8 2.4" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"/></svg></span>';
  }
  if (lane.type === 'started') {
    const pct = Math.max(0.25, Math.min(0.85, lane.progress || 0.5));
    const rad = (-90 + 360 * pct) * Math.PI / 180;
    const x = (8 + 3.8 * Math.cos(rad)).toFixed(2);
    const y = (8 + 3.8 * Math.sin(rad)).toFixed(2);
    const large = pct > 0.5 ? 1 : 0;
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 8 L8 4.2 A3.8 3.8 0 ' + large + ' 1 ' + x + ' ' + y + ' Z" fill="currentColor"/></svg></span>';
  }
  if (lane.type === 'completed') {
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5" fill="currentColor"/><path d="M5.2 8.2 7.1 10.1 10.9 6.1" fill="none" stroke="#14171d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  }
  if (lane.type === 'canceled' || lane.type === 'duplicate') {
    return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5" fill="currentColor"/><path d="M5.7 5.7 10.3 10.3M10.3 5.7 5.7 10.3" fill="none" stroke="#14171d" stroke-width="1.8" stroke-linecap="round"/></svg></span>';
  }
  return '<span class="tb-status-icon" style="color:' + color + '"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="5.6"/></svg></span>';
}

function stripIssuePrefix(title, issueKey) {
  const raw = String(title || '').trim();
  if (!issueKey) return raw;
  const upper = raw.toUpperCase();
  if (!upper.startsWith(issueKey.toUpperCase())) return raw;
  const rest = raw.slice(issueKey.length).replace(/^[\\s\\-–—:·]+/, '').trim();
  return rest || raw;
}

function providerCaption(provider) {
  if (provider === 'claude') return 'Claude';
  if (provider === 'codex') return 'Codex';
  if (provider === 'agy') return 'Antigravity';
  return 'Terminal';
}

function closeKey(s) {
  return s?.tmuxName || (s?.bgJob ? 'job:' + s.bgJob : '');
}

function renderActiveRow(s, idx) {
  const unread = isThreadUnread(s);
  const kids = (s.children || []).map((item, index) => ({ item, index })).filter(({ item }) => item.kind !== 'task');
  const canClose = ['claude', 'codex', 'agy'].includes(s.provider) && Boolean(closeKey(s));
  const revealed = canClose && closeKey(s) === revealedClose;
  const closing = canClose && closeKey(s) === closingRow;
  const swipeAttributes = canClose ? ' data-close="' + esc(closeKey(s)) + '"' : '';
  const closeAction = canClose ? '<button type="button" class="row-swipe-action" data-close-idx="' + idx + '"' +
    (revealed ? '' : ' inert') + (closing ? ' disabled' : '') + '>' +
    (closing ? 'Closing …' : 'Close session') + '</button>' : '';

  const rowTitle = (s.issue && s.issue.title) ? s.issue.title : stripIssuePrefix(s.title, s.issueKey);

  let keyHtml = '';
  if (s.issueKey) {
    const issueUrl = (s.issue && s.issue.url) ? s.issue.url : ('https://linear.app/issue/' + encodeURIComponent(s.issueKey));
    keyHtml = '<a class="tb-key" href="' + esc(issueUrl) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + esc(s.issueKey) + '</a>';
  }

  const metaParts = [];
  if (s.modelLabel) metaParts.push(s.modelLabel);
  if (!s.issueKey) {
    const cleanBranch = s.branch && s.branch !== 'main' && s.branch !== 'master' ? s.branch : '';
    if (cleanBranch) metaParts.push(cleanBranch);
    else if (s.cwd) metaParts.push(s.cwd);
  }
  const metaText = metaParts.join(' · ');

  const diff = s.diff && (s.diff.added > 0 || s.diff.removed > 0) ? s.diff : null;
  const diffHtml = diff
    ? '<span class="tb-diff"><span class="tb-diff-add">+' + diff.added + '</span><span class="tb-diff-del">−' + diff.removed + '</span></span>'
    : '';

  const metaLineHtml = (keyHtml || metaText || diffHtml)
    ? '<div class="tb-row-meta">' +
        keyHtml +
        (keyHtml && metaText ? '<span class="tb-dot-sep">·</span>' : '') +
        (metaText ? '<span class="tb-meta-text">' + esc(metaText) + '</span>' : '') +
        diffHtml +
      '</div>'
    : '';

  const shipLines = [];
  if (s.pullRequest) {
    const pr = s.pullRequest;
    const prLink = '<a class="tb-link" href="' + esc(pr.url) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' +
      '<svg viewBox="0 0 16 16"><circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="12.5" r="1.5"/><line x1="4.5" y1="5" x2="4.5" y2="11"/><path d="M9.5 3.5h1a1 1 0 0 1 1 1V11"/></svg>' +
      '<span>' + esc(pr.reference) + '</span></a>';
    const statusParts = [pr.statusLabel];
    if (Array.isArray(pr.reviewers) && pr.reviewers.length) statusParts.push(pr.reviewers.join(', '));
    let checkHtml = '';
    if (pr.failedLint) checkHtml = '<span class="tb-check-bad">Lint failed</span>';
    else if (pr.failedChecksCount > 0) checkHtml = '<span class="tb-check-bad">Checks failed</span>';
    else if (pr.checksPending) checkHtml = '<span class="tb-check-pending"><span class="tb-spin" aria-hidden="true"></span>Checks</span>';
    shipLines.push(
      '<div class="tb-row-ship">' + prLink + '<span class="tb-pr-status">' + esc(statusParts.join(' · ')) + '</span>' + checkHtml + '</div>',
    );
  }
  if (s.deployment) {
    const dep = s.deployment;
    let depHtml = '';
    if (dep.state === 'queued') {
      depHtml = '<span>Web deploy queued</span>';
    } else if (dep.state === 'deploying') {
      depHtml = '<span class="tb-check-pending" style="margin-left:0"><span class="tb-spin" aria-hidden="true"></span>Deploying Web</span>';
    } else if (dep.state === 'deployed') {
      const t = dep.atMs ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(dep.atMs)) : '';
      depHtml = '<span class="tb-deploy-ok"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><path d="M5.5 8.2 7.2 9.9 10.6 6.3"/></svg>Web deployed</span>' + (t ? '<span class="tb-dot-sep">·</span><span>' + esc(t) + '</span>' : '');
    } else if (dep.state === 'failed') {
      depHtml = '<span class="tb-deploy-bad">Web deploy failed</span>';
    }
    if (depHtml) shipLines.push('<div class="tb-row-ship">' + depHtml + '</div>');
  }
  if (s.queuedCount > 0) {
    shipLines.push('<div class="tb-row-ship"><span class="tb-queued-pill">' + s.queuedCount + ' queued</span></div>');
  }

  let out = '<div class="thread-group" data-key="' + esc(s.provider + ':' + s.id) + '"><div class="row-swipe"' + swipeAttributes + (revealed ? ' data-revealed' : '') + '>' +
    closeAction +
    '<div class="row tb-row' + (unread ? ' unread' : '') + '" role="button" tabindex="0" data-idx="' + idx + '" data-child="-1">' +
      '<i class="unread-dot"></i>' +
      logoHtml(s.provider, true) +
      '<div class="tb-row-main">' +
        '<div class="tb-row-top"><span class="tb-row-title">' + esc(rowTitle) + '</span>' + (s.working ? WORKING : '') + '</div>' +
        metaLineHtml +
        shipLines.join('') +
      '</div>' + (rowAppHtml(s, idx) || CHEV) +
    '</div></div>';

  if (kids.length) {
    out += '<div class="sub-list">';
    for (const { item: k, index } of kids) {
      const kUnread = isThreadUnread(k);
      const dotCls = k.status === 'active' ? 'dot live' : 'dot';
      const kSub = [k.modelLabel, k.lastLine].filter(Boolean).join(' · ');
      out += '<button class="sub-row' + (kUnread ? ' unread' : '') + '" data-idx="' + idx + '" data-child="' + index + '">' +
        (LOGOS[k.provider] ? '<span class="sub-logo' + (k.status === 'active' ? ' live' : '') + '"><img src="' + LOGOS[k.provider] + '" alt=""></span>' : '<i class="' + dotCls + '"></i>') +
        '<div class="sub-main"><div class="sub-title">' + esc(k.title) + '</div>' +
        (kSub ? '<div class="sub-sub">' + esc(kSub) + '</div>' : '') +
        '</div>' + (k.status === 'active' ? WORKING : '') + CHEV + '</button>';
    }
    out += '</div>';
  }
  out += '</div>';
  return out;
}

function renderThreads() {
  if (rowSwipe || Date.now() < sectionAnimUntil) return;
  syncProjectGroupBtn();
  const filtersBar = document.getElementById('filters-bar');
  const hasHidden = threads.some((thread) => thread.hidden);
  if (!hasHidden && filter === 'hidden') filter = 'all';
  if (filtersBar) filtersBar.hidden = filter !== 'hidden' && !hasHidden;
  let totalUnread = 0;
  for (const t of threads) {
    if (t.hidden) continue;
    if (isThreadUnread(t)) totalUnread += 1;
  }
  const badge = document.getElementById('tab-unread-badge');
  if (badge) {
    badge.textContent = totalUnread > 9 ? '9+' : String(totalUnread);
    badge.classList.toggle('show', totalUnread > 0);
  }

  if (searchQuery()) {
    setThreadsHtml(searchHtml());
    return;
  }

  const filtered = threads.filter((s) => filter === 'hidden' ? s.hidden : !s.hidden && (filter === 'all' || s.provider === filter));
  const activeList = filtered.filter((s) => s.status === 'active');
  const recentList = filtered.filter((s) => s.status !== 'active');

  let html = '';
  if (totalUnread > 0 && filter !== 'hidden') {
    html += '<div class="tb-topbar"><button type="button" class="sec-action" onclick="markAllRead()">Mark all read (' + totalUnread + ')</button></div>';
  }

  if (activeList.length) {
    const laneMap = new Map();
    for (const s of activeList) {
      const meta = laneKindForThread(s);
      if (!laneMap.has(meta.key)) {
        laneMap.set(meta.key, { ...meta, items: [] });
      }
      laneMap.get(meta.key).items.push(s);
    }
    const lanes = [...laneMap.values()].sort((a, b) => {
      const oa = laneOrder(a);
      const ob = laneOrder(b);
      if (oa !== ob) return oa - ob;
      if (a.position !== b.position) return a.position - b.position;
      return a.title.localeCompare(b.title);
    });
    const startedLanes = lanes.filter((l) => l.type === 'started');
    for (let si = 0; si < startedLanes.length; si += 1) {
      startedLanes[si].progress = 0.25 + 0.5 * (si / Math.max(1, startedLanes.length - 1));
    }

    for (const lane of lanes) {
      const isCollapsed = collapsedLanes.has(lane.key);
      const colCls = isCollapsed ? ' collapsed' : '';
      html += '<section class="tb-section' + colCls + '">' +
        '<button type="button" class="tb-sec-head" data-key="lane:' + esc(lane.key) + '" data-lane-toggle="' + esc(lane.key) + '" aria-expanded="' + (isCollapsed ? 'false' : 'true') + '">' +
          linearStatusIconHtml(lane) +
          '<span class="tb-sec-title">' + esc(lane.title) + '</span>' +
          '<span class="tb-sec-count">' + lane.items.length + '</span>' +
          '<svg class="tb-sec-chev" viewBox="0 0 16 16"><polyline points="4 6 8 10 12 6"/></svg>' +
        '</button><div class="tb-sec-body"><div class="tb-sec-clip">';

      if (groupByProject && lane.kind !== 'other') {
        const projMap = new Map();
        for (const s of lane.items) {
          const proj = s.issue?.project || null;
          const pk = proj?.id || '';
          if (!projMap.has(pk)) {
            projMap.set(pk, { id: pk, title: proj?.name || 'No project', color: proj?.color || '', items: [] });
          }
          projMap.get(pk).items.push(s);
        }
        const sections = [...projMap.values()].sort((a, b) => {
          if (!a.id && b.id) return 1;
          if (a.id && !b.id) return -1;
          return a.title.localeCompare(b.title);
        });
        for (const sec of sections) {
          const folderColor = sec.color ? ' style="color:' + esc(sec.color) + '"' : '';
          html += '<div class="tb-proj-head"><svg viewBox="0 0 24 24"' + folderColor + '><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span>' + esc(sec.title) + '</span></div>';
          for (const s of sec.items) html += renderActiveRow(s, threads.indexOf(s));
        }
      } else {
        for (const s of lane.items) html += renderActiveRow(s, threads.indexOf(s));
      }
      html += '</div></div></section>';
    }
  }

  html += recentSectionHtml(recentList);
  if (!activeList.length && !recentList.length) {
    html = '<div class="empty-msg">No threads yet.</div>';
  }
  setThreadsHtml(html);
}

threadsBody.addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  const laneBtn = e.target.closest('button[data-lane-toggle]');
  if (laneBtn) {
    toggleLaneCollapse(laneBtn.dataset.laneToggle, laneBtn);
    return;
  }
  const closeAction = e.target.closest('button[data-close-idx]');
  if (closeAction) {
    const wrapper = closeAction.closest('.row-swipe[data-revealed]');
    const item = threads[Number(closeAction.dataset.closeIdx)];
    if (wrapper && item && closeKey(item) === wrapper.dataset.close) void manageThread('close', item);
    return;
  }
  const appButton = e.target.closest('button[data-app-idx]');
  if (appButton) {
    const item = threads[Number(appButton.dataset.appIdx)];
    if (item) {
      void openThread(item, [], { still: true });
      openApp({ provider: item.provider, sessionId: item.id });
    }
    return;
  }
  const btn = e.target.closest('[data-idx]');
  if (!btn) return;
  if (suppressedRow === btn) { suppressedRow = null; return; }
  if (btn.parentElement.hasAttribute('data-revealed')) {
    revealCloseAction(null);
    return;
  }
  const idx = Number(btn.dataset.idx);
  const childIdx = Number(btn.dataset.child);
  const parent = threads[idx];
  if (!parent) return;
  const target = childIdx >= 0 && parent.children ? parent.children[childIdx] : parent;
  if (!target) return;
  if (target.kind === 'task') {
    openThread(parent);
    return;
  }
  openThread(target, childIdx >= 0 ? [parent] : [], { unseen: childIdx >= 0 ? 1 : 0 });
});

function revealCloseAction(wrapper) {
  const previous = threadsBody.querySelector('.row-swipe[data-revealed]');
  if (previous && previous !== wrapper) {
    previous.removeAttribute('data-revealed');
    previous.querySelector('.row-swipe-action').inert = true;
  }
  revealedClose = wrapper?.dataset.close || null;
  if (wrapper) {
    wrapper.setAttribute('data-revealed', '');
    wrapper.querySelector('.row-swipe-action').inert = false;
  }
}

window.addEventListener('pointerdown', (event) => {
  if (revealedClose && !event.target.closest('.row-swipe[data-revealed]')) revealCloseAction(null);
});

threadsBody.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0 || managingThread) return;
  const row = event.target.closest('.row-swipe[data-close] > .row');
  if (!row) return;
  const wrapper = row.parentElement;
  const width = parseFloat(getComputedStyle(wrapper).getPropertyValue('--close-width'));
  const startOffset = wrapper.hasAttribute('data-revealed') ? width : 0;
  rowSwipe = { pointer: event.pointerId, row, width, startOffset, x: event.clientX, y: event.clientY, offset: startOffset, active: false };
});

window.addEventListener('pointermove', (event) => {
  const swipe = rowSwipe;
  if (!swipe || event.pointerId !== swipe.pointer) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  if (!swipe.active) {
    const scroll = Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx);
    const pastEdge = !swipe.startOffset && dx > 10;
    if (scroll || pastEdge) { rowSwipe = null; return; }
    if (Math.abs(dx) <= 10 || Math.abs(dx) <= Math.abs(dy) * 1.3) return;
    swipe.active = true;
    swipe.row.parentElement.classList.add('dragging');
    swipe.row.setPointerCapture(event.pointerId);
  }
  swipe.offset = Math.max(0, Math.min(swipe.width, swipe.startOffset - dx));
  swipe.row.style.transform = 'translateX(-' + swipe.offset + 'px)';
});

function finishRowSwipe(event) {
  const swipe = rowSwipe;
  if (!swipe || event.pointerId !== swipe.pointer) return;
  rowSwipe = null;
  if (!swipe.active) return;
  const wrapper = swipe.row.parentElement;
  wrapper.classList.remove('dragging');
  const revealed = event.type === 'pointerup' ? swipe.offset >= swipe.width / 2 : swipe.startOffset > 0;
  revealCloseAction(revealed ? wrapper : null);
  swipe.row.style.transform = '';
  suppressedRow = swipe.row;
  setTimeout(() => { if (suppressedRow === swipe.row) suppressedRow = null; }, 350);
}

window.addEventListener('pointerup', finishRowSwipe);
window.addEventListener('pointercancel', finishRowSwipe);

async function fetchThreads(force = false) {
  try {
    const r = await fetch(force ? '/api/threads?fresh=1' : '/api/threads');
    if (!r.ok) return;
    const data = await r.json();
    if (rowSwipe) return;
    threads = data.threads || [];
    if (revealedClose && !threads.some((thread) => closeKey(thread) === revealedClose)) revealedClose = null;
    renderThreads();
  } catch {}
}

function stopLive() {
  if (es) { es.close(); es = null; }
  if (chatTimer) { clearTimeout(chatTimer); chatTimer = null; }
  if (activeBusyTick) { clearInterval(activeBusyTick); activeBusyTick = null; }
  activeTurnStartMs = null;
  chatPollInFlight = false;
  lastBaseSig = '';
  lastStreamingText = '';
  lastLiveToolLabel = '';
  liveWorkOpen = false;
  activeInteractivePrompt = null;
  activeCustomPromptIdx = null;
  respondingPrompt = false;
}

function scheduleChatPoll(delayMs = null) {
  if (chatTimer) { clearTimeout(chatTimer); chatTimer = null; }
  if (!openItem || !chatSupported) return;
  let nextMs = delayMs;
  if (nextMs === null) {
    if (lastStreamingText || activeInteractivePrompt || pendingEcho.length > 0) nextMs = 450;
    else if (lastChatBusy) nextMs = 750;
    else nextMs = 2000;
  }
  chatTimer = setTimeout(async () => {
    chatTimer = null;
    if (!openItem || !chatSupported) return;
    if (viewMode === 'chat') await pollThreadChat();
    if (openItem && chatSupported) scheduleChatPoll();
  }, nextMs);
}

function activeScroller() {
  return (chatSupported && viewMode === 'chat') ? chatEl : consoleEl;
}

function applyViewMode() {
  const useChat = chatSupported && viewMode === 'chat';
  modeBtn.style.display = chatSupported ? 'inline-flex' : 'none';
  modeBtn.classList.toggle('active', !useChat);
  chatEl.style.display = useChat ? 'flex' : 'none';
  consoleEl.style.display = useChat ? 'none' : 'block';
  keysBtn.style.display = useChat ? 'none' : 'inline-flex';
  if (!useChat) ensureAndStreamRaw();
}

window.toggleViewMode = () => {
  viewMode = viewMode === 'chat' ? 'raw' : 'chat';
  applyViewMode();
  animate(activeScroller(), [{ opacity: 0, transform: 'scale(0.985)' }, { opacity: 1, transform: 'none' }], 260);
  scrollToBottom(true);
};

window.toggleKeys = () => {
  document.getElementById('keys-row').classList.toggle('open');
};

window.openThreadActions = () => {
  if (!openItem || threadParents.length) return;
  document.getElementById('thread-action-title').textContent = 'Thread actions';
  document.getElementById('thread-actions-menu').hidden = false;
  document.getElementById('close-thread-confirmation').hidden = true;
  document.getElementById('thread-close').hidden = !closeKey(openItem);
  document.getElementById('thread-hide').hidden = Boolean(openItem.hidden);
  document.getElementById('thread-show').hidden = !openItem.hidden;
  document.getElementById('thread-delete').hidden = !/^[a-f0-9-]{36}$/i.test(openItem.id) || Boolean(closeKey(openItem));
  document.getElementById('thread-action-sheet').classList.add('open');
};

window.closeThreadActions = () => document.getElementById('thread-action-sheet').classList.remove('open');

function setThreadCloseError(id, message = '') {
  const error = document.getElementById(id);
  error.textContent = message;
  error.hidden = !message;
}

window.showCloseThreadConfirmation = () => {
  if (!closeKey(openItem) || managingThread) return;
  document.getElementById('thread-action-title').textContent = 'Close session?';
  document.getElementById('close-thread-name').textContent = openItem.title;
  setThreadCloseError('thread-sheet-close-error');
  document.getElementById('thread-actions-menu').hidden = true;
  document.getElementById('close-thread-confirmation').hidden = false;
  document.getElementById('cancel-close-thread').focus();
};

window.manageThread = async (action, item = openItem) => {
  if (!item || managingThread) return;
  const closing = action === 'close';
  const fromDetail = item === openItem;
  let confirmButton = null;
  if (closing) {
    if (!closeKey(item)) return;
    setThreadCloseError('thread-list-close-error');
    setThreadCloseError('thread-sheet-close-error');
    if (fromDetail) {
      confirmButton = document.getElementById('confirm-close-thread');
      document.getElementById('cancel-close-thread').disabled = true;
    } else {
      closingRow = closeKey(item);
      confirmButton = threadsBody.querySelector('.row-swipe[data-revealed] .row-swipe-action');
    }
    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.textContent = 'Closing …';
    }
  }
  if (action === 'delete') {
    const message = item.provider === 'claude'
      ? 'Move this Claude transcript to Agent Hub trash?'
      : 'Permanently delete this conversation from this Mac?';
    if (!confirm(message + '\\n\\n' + item.title)) return;
  }
  managingThread = true;
  try {
    const response = await fetch('/api/threads/manage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, provider: item.provider, sessionId: item.id, tmuxName: item.tmuxName, confirmed: action === 'delete' }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Could not update thread.');
    if (openItem === item) slideThreadAway(() => closeThread({ refresh: false }));
    if (closing && !fromDetail) revealedClose = null;
    if (action === 'show' && filter === 'hidden') setFilter('all');
    await fetchThreads(true);
  } catch (err) {
    if (closing) {
      const sheetOpen = fromDetail && openItem === item &&
        document.getElementById('thread-action-sheet').classList.contains('open');
      const errorId = sheetOpen ? 'thread-sheet-close-error' : 'thread-list-close-error';
      setThreadCloseError(errorId, err.message || 'Could not close session.');
    } else {
      alert(err.message || 'Could not update thread.');
    }
  } finally {
    managingThread = false;
    if (confirmButton) {
      confirmButton.disabled = false;
      confirmButton.textContent = 'Close session';
    }
    if (closing && fromDetail) document.getElementById('cancel-close-thread').disabled = false;
    if (closingRow) {
      closingRow = null;
      renderThreads();
    }
  }
};

const workDisclosure = document.getElementById('work-disclosure');
const workPanel = document.getElementById('work-panel');
const workPreferences = new Map();

function setWorkExpanded(expanded) {
  workDisclosure.setAttribute('aria-expanded', String(expanded));
  workPanel.inert = !expanded;
  workPanel.setAttribute('aria-hidden', String(!expanded));
}

function syncWorkDisclosure() {
  const key = openItem?.id ? 'agent-hub:subagents:' + openItem.provider + ':' + openItem.id : null;
  if (key === workPreferenceKey) return;
  workPreferenceKey = key;
  let expanded = true;
  if (key) {
    if (workPreferences.has(key)) expanded = workPreferences.get(key);
    else {
      try { expanded = localStorage.getItem(key) !== 'closed'; } catch {}
      workPreferences.set(key, expanded);
    }
  }
  setWorkExpanded(expanded);
}

workDisclosure.addEventListener('click', () => {
  syncWorkDisclosure();
  const expanded = workDisclosure.getAttribute('aria-expanded') !== 'true';
  setWorkExpanded(expanded);
  if (!workPreferenceKey) return;
  workPreferences.set(workPreferenceKey, expanded);
  try { localStorage.setItem(workPreferenceKey, expanded ? 'open' : 'closed'); } catch {}
});

function renderSubagentStrip(children) {
  const strip = document.getElementById('subagent-strip');
  activeChildren = Array.isArray(children) ? children : [];
  syncWorkDisclosure();
  const renderItem = ({ ch, i }) => {
    const isAct = ch.status === 'active';
    const isTask = ch.kind === 'task';
    const subModel = ch.modelLabel ? '<span class="sub-inline-model">' + esc(ch.modelLabel) + '</span>' : '';
    const chevHtml = isTask ? '' : CHEV;
    return '<button class="sub-inline' + (isAct ? ' live' : '') + (isTask ? ' task' : '') + '" onclick="openSubChild(' + i + ')">' +
      (LOGOS[ch.provider] && !isTask ? '<span class="sub-logo' + (isAct ? ' live' : '') + '"><img src="' + LOGOS[ch.provider] + '" alt=""></span>' : '<i class="' + (isAct ? 'dot live' : 'dot') + '"></i>') +
      '<div class="sub-inline-meta"><span class="sub-inline-title">' + esc(ch.title) + '</span>' + subModel + '</div>' +
      chevHtml + '</button>';
  };
  const indexed = activeChildren.map((ch, i) => ({ ch, i }));
  const agents = indexed.filter(({ ch }) => ch.kind !== 'task');
  const tasks = indexed.filter(({ ch }) => ch.kind === 'task');
  const subagents = agents.map(renderItem).join('');
  const background = tasks.map(renderItem).join('');
  if (subagents !== lastSubagentMarkup) {
    document.getElementById('subagent-entries').innerHTML = subagents;
    lastSubagentMarkup = subagents;
  }
  if (background !== lastBackgroundMarkup) {
    document.getElementById('background-work-entries').innerHTML = background;
    lastBackgroundMarkup = background;
  }
  const running = activeChildren.filter((item) => item.status === 'active').length;
  document.getElementById('work-disclosure-status').textContent = running ? running + ' active' : '';
  document.getElementById('subagent-work').hidden = !agents.length;
  document.getElementById('background-work').hidden = !tasks.length;
  strip.classList.toggle('show', activeChildren.length > 0);
}

window.openSubChild = (idx) => {
  const ch = activeChildren[idx];
  if (!ch || !openItem) return;
  if (ch.kind === 'task') {
    viewMode = 'raw';
    applyViewMode();
    return;
  }
  pushThreadLayer();
  openThread(ch, [...threadParents, { ...openItem, children: activeChildren }], { unseen: unseenParents });
};

// Leaves a still copy of this thread under the subthread, so swiping back reveals it, and keeps what is
// needed to show it again without loading.
function pushThreadLayer() {
  const layer = copyThreadScreen('thread-layer');
  const chat = layer.querySelector('#chat-stream');
  const scrollTop = chatEl.scrollTop;
  threadLayers.push({ layer, chat, scrollTop, autoFollow, viewMode, codexHistory, messageCopyTexts });
}

function trimThreadLayers(depth) {
  while (threadLayers.length > depth) threadLayers.pop().layer.remove();
}

async function openThread(item, parents = [], { unseen = 0, restore = null, still = false } = {}) {
  if (voice) cancelDictation();
  stopLive();
  resetQueueDock();
  keepUnsentText();
  threadParents = parents;
  unseenParents = unseen;
  trimThreadLayers(parents.length - unseen);
  const parent = parents.at(-1);
  openItem = { ...item };
  const current = openItem;
  codexHistory = restore?.codexHistory || null;
  renderThreads();
  activeChildren = Array.isArray(item.children) ? item.children : [];
  pendingEcho = [];
  sendingQueuedState = null;
  lastQueuedTexts = [];
  lastChatBusy = false;
  lastChatPendingSession = false;
  clearAttachment();
  lastChatSig = '';
  lastBaseSig = '';
  autoFollow = restore ? restore.autoFollow : true;
  showUnsentText(item);
  restoreVoiceDraftIfAny(item);

  const thEl = document.getElementById('screen-thread');
  thEl.style.transform = '';
  thEl.classList.remove('composing');
  thEl.classList.toggle('draft', Boolean(item.draft));
  thEl.classList.add('active');

  const parentTitle = document.getElementById('thread-parent-title');
  parentTitle.hidden = !parent;
  parentTitle.textContent = parent ? parent.title || 'Main thread' : '';
  document.getElementById('thread-main-btn').hidden = !parent;
  document.getElementById('th-title').textContent = item.title;
  document.getElementById('thread-action-btn').hidden = Boolean(parent) || !['claude', 'codex', 'agy'].includes(item.provider);
  void updateAppButton(item);
  updateThreadModelHeader(item);
  const logoEl = document.getElementById('th-logo');
  if (LOGOS[item.provider]) {
    logoEl.src = LOGOS[item.provider];
    logoEl.style.display = 'block';
  } else {
    logoEl.style.display = 'none';
  }
  document.getElementById('thread-dock').style.display = item.resumable ? 'block' : 'none';
  document.getElementById('keys-row').classList.remove('open');
  renderSubagentStrip(activeChildren);

  if (restore) {
    chatEl.replaceChildren(...restore.chat.childNodes);
    messageCopyTexts = restore.messageCopyTexts;
  } else if (item.draft) {
    lastChatPendingSession = true;
    showDraft();
  } else {
    chatEl.innerHTML = SKELETON;
  }
  consoleEl.textContent = 'Connecting...';

  chatSupported = ['claude', 'codex', 'agy'].includes(item.provider);
  viewMode = chatSupported ? 'chat' : 'raw';
  if (restore) viewMode = restore.viewMode;
  applyViewMode();
  if (restore) chatEl.scrollTop = restore.scrollTop;
  else if (item.draft) void raiseDraft();
  else if (!still) void slideThreadIn();

  if (chatSupported) {
    await pollThreadChat();
    if (openItem !== current) return;
    scheduleChatPoll();
  }
}

window.closeThread = ({ toOverview = false, refresh = true } = {}) => {
  if (voice) cancelDictation();
  closeThreadActions();
  const thEl = document.getElementById('screen-thread');
  thEl.style.transform = '';
  if (!toOverview && threadParents.length > unseenParents) {
    openThread(threadParents.at(-1), threadParents.slice(0, -1), { unseen: unseenParents, restore: threadLayers.at(-1) });
    return;
  }
  stopLive();
  resetQueueDock();
  keepUnsentText();
  openItem = null;
  threadParents = [];
  unseenParents = 0;
  trimThreadLayers(0);
  activeChildren = [];
  pendingEcho = [];
  sendingQueuedState = null;
  lastQueuedTexts = [];
  lastChatBusy = false;
  lastChatPendingSession = false;
  clearAttachment();
  thEl.classList.remove('active');
  if (refresh) fetchThreads(false);
};

window.loadOlderCodexHistory = async () => {
  const state = codexHistory;
  const item = openItem;
  if (!state?.cursor || state.loading || item?.provider !== 'codex') return;
  state.loading = true;
  const button = chatEl.querySelector('.load-history');
  if (button) { button.disabled = true; button.textContent = 'Loading …'; }
  try {
    const params = new URLSearchParams({ id: item.id, provider: 'codex', before: state.cursor });
    const response = await fetch('/api/threads/chat?' + params);
    const page = await response.json();
    if (!response.ok || !page.supported || page.historySource !== state.source) throw new Error('Could not load history.');
    if (item !== openItem || state !== codexHistory) return;
    const firstMessage = chatEl.querySelector('[data-history-position]');
    if (firstMessage) state.anchor = { position: firstMessage.dataset.historyPosition, top: firstMessage.offsetTop };
    for (const message of page.messages) state.messages.set(message.position, message);
    state.cursor = page.historyCursor;
    state.loadedOlder = true;
    lastChatSig = '';
    await pollThreadChat();
  } catch (err) {
    if (button?.isConnected) button.textContent = 'Retry loading older messages';
  } finally {
    state.loading = false;
    const currentButton = chatEl.querySelector('.load-history');
    if (currentButton && state === codexHistory) currentButton.disabled = false;
  }
};

async function pollThreadChat() {
  if (!openItem || openItem.draft || !['claude', 'codex', 'agy'].includes(openItem.provider) || chatPollInFlight) return;
  const item = openItem;
  chatPollInFlight = true;
  try {
    const q = new URLSearchParams({
      provider: openItem.provider || '',
      id: openItem.id || '',
      cwd: openItem.rawCwd || '',
      file: openItem.filePath || '',
      tmux: openItem.tmuxName || '',
    });
    const r = await fetch('/api/threads/chat?' + q.toString());
    if (!r.ok) return;
    const data = await r.json();
    // Rebuilding the chat while the screen moves would make it stutter.
    if (navAnimation) await navAnimation;
    if (openItem !== item) return;
    if (data.tmuxName && openItem) openItem.tmuxName = data.tmuxName;
    if (data.sessionId && openItem && (!openItem.id || data.continued || String(openItem.id).startsWith('tmux:'))) {
      openItem.id = data.sessionId;
      if (data.continued) openItem.filePath = '';
    }
    if (data.title && openItem && data.title !== openItem.title) {
      openItem.title = data.title;
      document.getElementById('th-title').textContent = data.title;
    }
    item.readyAtMs = data.readyAtMs;
    if (Array.isArray(data.children)) renderSubagentStrip(data.children);
    if (data.modelLabel && openItem) {
      openItem.model = data.model || openItem.model;
      openItem.effort = data.effort || openItem.effort;
      openItem.modelLabel = data.modelLabel;
      updateThreadModelHeader(openItem);
    }
    if (!data.supported) {
      if (item.provider === 'codex') {
        chatEl.innerHTML = '<div class="empty-msg">History is unavailable.</div>';
        return;
      }
      chatSupported = false;
      viewMode = 'raw';
      applyViewMode();
      return;
    }

    let msgs = data.messages || [];
    if (item.provider === 'codex' && data.historySource) {
      if (codexHistory?.source !== data.historySource) {
        codexHistory = { source: data.historySource, messages: new Map(), cursor: null };
      }
      for (const message of msgs) codexHistory.messages.set(message.position, message);
      if (!codexHistory.loadedOlder) codexHistory.cursor = data.historyCursor;
      msgs = [...codexHistory.messages.values()].sort((a, b) => a.position - b.position);
      if (data.busy && data.latestTools?.length) {
        const last = msgs.at(-1);
        if (last?.role === 'assistant') msgs[msgs.length - 1] = { ...last, tools: data.latestTools };
        else msgs.push({ role: 'assistant', tools: data.latestTools });
      }
    }
    queueBlock = data.outboxBlock || '';
    applyOutbox(data.outbox, item);
    const serverQueued = Array.isArray(data.queued) ? data.queued : [];
    const normQ = (s) => String(s || '').replace(/\\s+/g, ' ').replace(/(?:\\.{3}|…)\\s*$/, '').trim().toLowerCase();
    const matchQ = (a, b) => {
      const na = normQ(a);
      const nb = normQ(b);
      if (!na || !nb) return false;
      if (na === nb) return true;
      const sh = na.length <= nb.length ? na : nb;
      const lg = na.length <= nb.length ? nb : na;
      return sh.length >= 12 && lg.includes(sh);
    };

    if (pendingEcho.length) {
      const recentUsers = msgs.slice(-6).filter((m) => m.role === 'user').map((m) => m.text);
      const qTexts = serverQueued.map((item) => item.text);
      pendingEcho = pendingEcho.filter((entry) => !recentUsers.some((u) => matchQ(entry.text, u)) && !qTexts.some((qt) => matchQ(entry.text, qt)));
    }

    const isBusy = Boolean(data.busy);
    lastChatBusy = isBusy;
    lastChatPendingSession = Boolean(data.pendingSession);
    const allPending = [
      ...serverQueued.map((item) => ({
        ...item,
        state: item.state === 'sending' ? 'sending' : 'queued',
      })),
      ...pendingEcho.map((entry) => ({
        text: entry.text,
        source: 'local',
        state: entry.state === 'queued' ? 'queued' : 'sending',
        canSendNow: entry.state === 'queued' && openItem && (openItem.provider === 'agy' || openItem.provider === 'claude') && isBusy,
      })),
    ];
    const sendingItems = allPending.filter((item) => item.state === 'sending');
    const queuedItems = allPending.filter((item) => item.state !== 'sending');
    if (!voice) {
      promptEl.placeholder = isBusy ? 'Queue follow-up' : 'Message';
    }

function formatToolTextHtml(text) {
  const s = String(text || '').trim();
  const paren = s.match(/^([^(]+?)\\s+(\\([^)]+\\))$/);
  if (paren) {
    return esc(paren[1]) + ' <span class="cli-step-detail">' + esc(paren[2]) + '</span>';
  }
  const colon = s.match(/^(Ran|Running:|Searching:|Subagent:)\\s+(.+)$/);
  if (colon) {
    return esc(colon[1]) + ' <span class="cli-step-detail">' + esc(colon[2]) + '</span>';
  }
  return esc(s);
}

function classifyToolCall(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(?:Read|Reading)\\s+(.+)$/);
  if (m) return { kind: 'read', target: m[1].trim(), raw: s };
  m = s.match(/^(?:Edited|Editing)\\s+(.+)$/);
  if (m) return { kind: 'edit', target: m[1].trim(), raw: s };
  m = s.match(/^(?:Wrote|Writing)\\s+(.+)$/);
  if (m) return { kind: 'write', target: m[1].trim(), raw: s };
  m = s.match(/^Called\\s+([a-zA-Z0-9._-]+)(?:\\s+\\((.+)\\))?$/);
  if (m) return { kind: 'mcp', server: m[1], target: m[2] || '', raw: s };
  m = s.match(/^(?:Searched|Found files)\\b/);
  if (m) return { kind: 'search', target: '', raw: s };
  m = s.match(/^(?:Ran|Running:)\\s+(.+)$/);
  if (m) return { kind: 'run', target: m[1].trim(), raw: s };
  return { kind: 'other', target: '', raw: s };
}

function formatUniquePreview(targets) {
  const uniq = [];
  for (const t of targets) {
    if (t && !uniq.includes(t)) uniq.push(t);
  }
  if (!uniq.length) return '';
  if (uniq.length <= 2) return '(' + uniq.join(', ') + ')';
  return '(' + uniq.slice(0, 2).join(', ') + ', +' + (uniq.length - 2) + ')';
}

function groupToolCalls(tools) {
  const groups = [];
  for (const raw of tools) {
    const info = classifyToolCall(raw);
    const prev = groups.length ? groups[groups.length - 1] : null;
    const sameGroup =
      prev &&
      prev.kind === info.kind &&
      info.kind !== 'other' &&
      (info.kind !== 'mcp' || prev.server === info.server);
    if (sameGroup) {
      prev.items.push(info.raw);
      if (info.target) prev.targets.push(info.target);
    } else {
      groups.push({
        kind: info.kind,
        server: info.server || '',
        items: [info.raw],
        targets: info.target ? [info.target] : [],
      });
    }
  }
  return groups.map((g) => {
    const n = g.items.length;
    if (n === 1) {
      return { ...g, label: g.items[0], shortLabel: g.items[0] };
    }
    if (g.kind === 'read') {
      const preview = formatUniquePreview(g.targets);
      const shortLabel = 'Explored ' + n + ' files';
      return { ...g, shortLabel, label: preview ? shortLabel + ' ' + preview : shortLabel };
    }
    if (g.kind === 'edit') {
      const uniqCount = new Set(g.targets).size || n;
      const preview = formatUniquePreview(g.targets);
      const shortLabel = 'Edited ' + uniqCount + (uniqCount === 1 ? ' file' : ' files');
      return { ...g, shortLabel, label: preview ? shortLabel + ' ' + preview : shortLabel };
    }
    if (g.kind === 'write') {
      const uniqCount = new Set(g.targets).size || n;
      const preview = formatUniquePreview(g.targets);
      const shortLabel = 'Wrote ' + uniqCount + (uniqCount === 1 ? ' file' : ' files');
      return { ...g, shortLabel, label: preview ? shortLabel + ' ' + preview : shortLabel };
    }
    if (g.kind === 'mcp') {
      const shortLabel = 'Called ' + g.server + ' (' + n + ')';
      return { ...g, shortLabel, label: shortLabel };
    }
    if (g.kind === 'search') {
      const shortLabel = 'Searched ' + n + ' times';
      return { ...g, shortLabel, label: shortLabel };
    }
    if (g.kind === 'run') {
      const shortLabel = 'Ran ' + n + ' commands';
      return { ...g, shortLabel, label: shortLabel };
    }
    return { ...g, label: g.items[n - 1], shortLabel: g.items[n - 1] };
  });
}

function summarizeToolGroups(groups) {
  if (!groups.length) return 'Tool call';
  if (groups.length === 1) return groups[0].label;
  const shown = groups.slice(0, 3).map((g) => g.shortLabel);
  if (groups.length > 3) shown.push('+' + (groups.length - 3) + ' more');
  return shown.join(' · ');
}

function activitiesOverlap(paneAct, lastTool) {
  const a = String(paneAct || '').toLowerCase().replace(/[^a-z0-9._/\\s-]/g, ' ').replace(/\\s+/g, ' ').trim();
  const b = String(lastTool || '').toLowerCase().replace(/[^a-z0-9._/\\s-]/g, ' ').replace(/\\s+/g, ' ').trim();
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (a.length >= 12 && b.includes(a.slice(0, 12))) return true;
  if (b.length >= 12 && a.includes(b.slice(0, 12))) return true;
  const mcpA = a.match(/^(?:calling|called)\\s+([a-z0-9._-]+)/);
  const mcpB = b.match(/^(?:calling|called)\\s+([a-z0-9._-]+)/);
  if (mcpA && mcpB && mcpA[1] === mcpB[1]) return true;
  const fileA = a.match(/[a-z0-9._-]+\\.[a-z0-9]{1,6}/);
  const fileB = b.match(/[a-z0-9._-]+\\.[a-z0-9]{1,6}/);
  if (fileA && fileB && fileA[0] === fileB[0]) return true;
  return false;
}

function renderToolStepsList(items) {
  return items
    .map((t) => '<div class="tool-step"><i class="cli-dot" aria-hidden="true"></i><span class="cli-step-text">' + formatToolTextHtml(t) + '</span></div>')
    .join('');
}

function formatElapsedText(startMs) {
  const s = startMs ? Math.max(0, Math.floor((Date.now() - startMs) / 1000)) : 0;
  if (s >= 60) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  return s + 's';
}

    const openKey = openItem ? (openItem.provider + ':' + (openItem.id || openItem.tmuxName || '')) : '';
    lastQueuedTexts = queuedItems.map((item) => item.text);
    if (!queuedItems.length) {
      sendingQueuedState = null;
    } else if (sendingQueuedState && (sendingQueuedState.threadKey !== openKey || Date.now() - sendingQueuedState.atMs > 90000)) {
      sendingQueuedState = null;
    } else if (sendingQueuedState && sendingQueuedState.texts.length) {
      const stillPresent = queuedItems.some((item) => sendingQueuedState.texts.some((t) => matchQ(item.text, t)));
      if (!stillPresent) sendingQueuedState = null;
    }
    const isSendingQueued = Boolean(
      queuedItems.some((item) => item.sendingNow) ||
      (sendingQueuedState && sendingQueuedState.threadKey === openKey),
    );
    const qSig = allPending
      .map((item) => item.state + ':' + item.text + (item.canSendNow ? '!' : '') + (item.sendingNow ? '*' : ''))
      .join('|') + (isSendingQueued ? '#sending' : '');
    const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
    const streamingText = String(data.streamingText || '');
    const promptObj = data.interactivePrompt || null;
    const promptSig = promptObj
      ? JSON.stringify([promptObj.tabs, promptObj.question, promptObj.selectedIndex, promptObj.multiSelect, promptObj.options.map((o) => [o.label, o.checked])])
      : '';
    if (!promptObj) activeCustomPromptIdx = null;
    if (!isBusy) {
      liveWorkOpen = false;
      lastLiveToolLabel = '';
    }
    const paneActivity = isBusy ? String(data.liveActivity || '').trim() : '';
    const liveStatus = isBusy && data.liveStatus && data.liveStatus.verb ? data.liveStatus : null;
    const liveStatusVerb = liveStatus ? String(liveStatus.verb) : 'Working…';
    const liveStatusHasTime = Boolean(liveStatus && /\\d+\\s*[ms]\\b/.test(liveStatus.meta || ''));
    const liveStatusMeta = liveStatus ? String(liveStatus.meta || '') : '';
    const tailToolsClaimed = Boolean(isBusy && lastMsg && lastMsg.role === 'assistant' && Array.isArray(lastMsg.tools) && lastMsg.tools.length);
    const tailTools = tailToolsClaimed ? lastMsg.tools : [];
    const liveGroups = groupToolCalls(tailTools);
    let activeStepMerged = false;
    if (paneActivity && liveGroups.length) {
      const lastGroup = liveGroups[liveGroups.length - 1];
      if (lastGroup.items.length === 1 && activitiesOverlap(paneActivity, lastGroup.items[0])) {
        lastGroup.label = paneActivity;
        lastGroup.active = true;
        activeStepMerged = true;
      } else if (/^Running\\s*\\(/i.test(paneActivity) && lastGroup.kind === 'other') {
        lastGroup.active = true;
        activeStepMerged = true;
      }
    }
    if (paneActivity && !activeStepMerged) {
      liveGroups.push({ kind: 'live', label: paneActivity, shortLabel: paneActivity, items: [paneActivity], active: true });
    } else if (!paneActivity && liveGroups.length && !streamingText && !lastMsg?.text) {
      liveGroups[liveGroups.length - 1].active = true;
    }
    const activeLiveStep = liveGroups.length && liveGroups[liveGroups.length - 1].active ? liveGroups[liveGroups.length - 1] : null;
    const activeLiveLabel = activeLiveStep ? activeLiveStep.label : '';
    const stableLiveCount = activeLiveStep ? liveGroups.length - 1 : liveGroups.length;

    const msgSig = msgs.map((m) => (m.role === 'user' ? 'u' : 'a') + ':' + (m.text ? m.text.length : 0) + ':' + (m.tools ? m.tools.length : 0) + ':' + (m.images ? m.images.length : 0)).join(',');
    const baseSig = JSON.stringify([
      msgSig,
      lastMsg?.position,
      Boolean(streamingText),
      tailToolsClaimed,
      stableLiveCount,
      Boolean(activeLiveStep),
      liveStatusHasTime,
      isBusy,
      Boolean(data.pendingSession),
      qSig,
      codexHistory?.cursor,
      promptSig,
      activeCustomPromptIdx,
    ]);
    const liveSig = JSON.stringify([
      streamingText.length,
      streamingText.slice(-48),
      activeLiveLabel,
      liveStatusVerb,
      liveStatusMeta,
    ]);
    const sig = baseSig + '|' + liveSig;
    activeTurnStartMs = isBusy ? (data.turnStartedAtMs || activeTurnStartMs || Date.now()) : null;
    activeInteractivePrompt = promptObj;
    if (!isBusy && activeBusyTick) {
      clearInterval(activeBusyTick);
      activeBusyTick = null;
    }
    if (sig === lastChatSig) { markVisibleThreadRead(); return; }

    if (baseSig === lastBaseSig) {
      let updatedInPlace = true;
      if (streamingText) {
        const streamBubble = document.getElementById('streaming-bubble');
        if (streamBubble) {
          streamBubble.innerHTML = renderMdLite(streamingText) + '<span class="stream-caret" aria-hidden="true"></span>';
        } else {
          updatedInPlace = false;
        }
      }
      if (updatedInPlace && isBusy && activeLiveStep) {
        const stepEl = document.getElementById('live-active-step-text');
        if (stepEl) stepEl.innerHTML = formatToolTextHtml(activeLiveLabel);
        else updatedInPlace = false;
      }
      if (updatedInPlace && isBusy) {
        const verbEl = document.getElementById('live-status-verb');
        const metaEl = document.getElementById('live-status-meta');
        if (verbEl && metaEl) {
          verbEl.textContent = liveStatusVerb;
          if (liveStatusHasTime) {
            metaEl.textContent = '(' + liveStatusMeta + ')';
          } else {
            const elapsed = formatElapsedText(activeTurnStartMs);
            metaEl.innerHTML = liveStatusMeta
              ? '(<span id="work-elapsed">' + esc(elapsed) + '</span> · ' + esc(liveStatusMeta) + ')'
              : '(<span id="work-elapsed">' + esc(elapsed) + '</span>)';
          }
        } else {
          updatedInPlace = false;
        }
      }
      if (updatedInPlace) {
        lastChatSig = sig;
        lastStreamingText = streamingText;
        scrollToBottom(false);
        markVisibleThreadRead();
        return;
      }
    }

    const openFolds = new Set();
    for (const det of chatEl.querySelectorAll('details.tool-fold[open][data-fold-idx]')) {
      openFolds.add(det.dataset.foldIdx);
    }

    lastChatSig = sig;
    lastBaseSig = baseSig;
    lastStreamingText = streamingText;
    messageCopyTexts = [];

    let html = codexHistory?.cursor ? '<button type="button" class="s-btn load-history" onclick="loadOlderCodexHistory()">Load older messages</button>' : '';
    for (let mi = 0; mi < msgs.length; mi += 1) {
      const m = msgs[mi];
      const hideTailTools = tailToolsClaimed && mi === msgs.length - 1;
      const tools = !hideTailTools && Array.isArray(m.tools) ? m.tools : [];
      const images = messageImagesHtml(m.images, m.position ?? mi);
      if (!m.text && !tools.length && !images) continue;
      const text = messageText(m);
      const position = Number.isInteger(m.position) ? ' data-history-position="' + m.position + '"' : '';
      html += '<div class="msg ' + m.role + '"' + position + '>';
      if (text) {
        html += '<div class="msg-bubble">' + renderMdLite(text) + '</div>';
      }
      html += images;
      if (tools.length) {
        const groups = groupToolCalls(tools);
        const summary = summarizeToolGroups(groups);
        const isOpen = openFolds.has(String(mi)) ? ' open' : '';
        html += '<details class="tool-fold" data-fold-idx="' + mi + '"' + isOpen + '><summary>' +
          '<i class="cli-dot" aria-hidden="true"></i>' +
          '<span class="tool-latest">' + formatToolTextHtml(summary) + '</span>' +
          CHEV +
          '</summary><div class="tool-items">' + renderToolStepsList(tools) + '</div></details>';
      }
      if (text) {
        html += copyButtonHtml(text);
      }
      html += '</div>';
    }
    for (const item of sendingItems) {
      html += '<div class="msg user sending"><div class="msg-bubble">' + renderMdLite(item.text) + '</div>' + copyButtonHtml(item.text) + '</div>';
    }
    if (isBusy && liveGroups.length) {
      html += '<div class="cli-turn" id="live-turn-steps">';
      const earlierGroups = liveGroups.length > 3 ? liveGroups.slice(0, liveGroups.length - 3) : [];
      const visibleGroups = liveGroups.length > 3 ? liveGroups.slice(-3) : liveGroups;
      if (earlierGroups.length) {
        const earlierItems = [];
        for (const eg of earlierGroups) earlierItems.push(...eg.items);
        const earlierLabel = earlierItems.length === 1 ? '1 earlier step' : earlierItems.length + ' earlier steps';
        const isOpen = openFolds.has('live-earlier') ? ' open' : '';
        html += '<details class="tool-fold cli-step-fold" data-fold-idx="live-earlier"' + isOpen + '><summary>' +
          '<i class="cli-dot" aria-hidden="true"></i>' +
          '<span class="tool-latest">' + esc(earlierLabel) + '</span>' + CHEV +
          '</summary><div class="tool-items">' + renderToolStepsList(earlierItems) + '</div></details>';
      }
      for (let gi = 0; gi < visibleGroups.length; gi += 1) {
        const g = visibleGroups[gi];
        const isActive = Boolean(g.active);
        const activeCls = isActive ? ' active' : '';
        const textId = isActive ? ' id="live-active-step-text"' : '';
        const hasExtraDetail = g.items.length > 1 || (g.items.length === 1 && g.items[0] !== g.label);
        if (hasExtraDetail) {
          const foldKey = 'live-' + (earlierGroups.length + gi);
          const isOpen = openFolds.has(foldKey) ? ' open' : '';
          html += '<details class="tool-fold cli-step-fold' + activeCls + '" data-fold-idx="' + foldKey + '"' + isOpen + '><summary>' +
            '<i class="cli-dot" aria-hidden="true"></i>' +
            '<span class="tool-latest"' + textId + '>' + formatToolTextHtml(g.label) + '</span>' + CHEV +
            '</summary><div class="tool-items">' + renderToolStepsList(g.items) + '</div></details>';
        } else {
          html += '<div class="cli-step' + activeCls + '"><i class="cli-dot" aria-hidden="true"></i>' +
            '<span class="cli-step-text"' + textId + '>' + formatToolTextHtml(g.label) + '</span></div>';
        }
      }
      html += '</div>';
    }
    if (streamingText) {
      html += '<div class="msg assistant streaming"><div class="msg-bubble" id="streaming-bubble">' + renderMdLite(streamingText) + '<span class="stream-caret" aria-hidden="true"></span></div></div>';
    }
    if (promptObj) {
      html += '<div class="prompt-card" id="interactive-prompt">';
      if (promptObj.tabs) {
        html += '<div class="prompt-tabs">' + esc(promptObj.tabs) + '</div>';
      }
      html += '<div class="prompt-q">' + renderInlineMd(promptObj.question) + '</div><div class="prompt-opts">';
      for (const opt of promptObj.options) {
        const cls = 'prompt-opt' + (opt.selected ? ' active' : '') + (opt.checked ? ' checked' : '');
        const prefix = promptObj.multiSelect ? (opt.checked ? '☑' : '☐') : (opt.number + '.');
        html += '<button type="button" class="' + cls + '" onclick="handleInteractiveOption(' + opt.index + ')"' + (respondingPrompt ? ' disabled' : '') + '>' +
          '<div class="prompt-opt-head"><span class="prompt-opt-num">' + esc(prefix) + '</span><span>' + esc(opt.label) + '</span></div>' +
          (opt.description ? '<div class="prompt-opt-desc">' + esc(opt.description) + '</div>' : '') +
          '</button>';
        if (activeCustomPromptIdx === opt.index) {
          html += '<div class="prompt-custom-row">' +
            '<input type="text" id="prompt-custom-input" placeholder="Type your answer..." autocomplete="off">' +
            '<button type="button" class="s-btn primary" onclick="submitCustomPromptOption(' + opt.index + ')">Send</button>' +
            '</div>';
        }
      }
      html += '</div><div class="prompt-foot">';
      if (promptObj.multiSelect) {
        html += '<button type="button" class="s-btn primary" onclick="respondInteractivePrompt({ action: \\'submit\\' })">Submit</button>';
      }
      html += '<button type="button" class="s-btn" onclick="respondInteractivePrompt({ action: \\'cancel\\' })">Cancel</button></div></div>';
    }
    if (isBusy) {
      const prov = openItem?.provider || 'claude';
      const elapsed = formatElapsedText(activeTurnStartMs);
      let metaHtml = '';
      if (liveStatusHasTime) {
        metaHtml = '(' + esc(liveStatusMeta) + ')';
      } else if (liveStatusMeta) {
        metaHtml = '(<span id="work-elapsed">' + esc(elapsed) + '</span> · ' + esc(liveStatusMeta) + ')';
      } else {
        metaHtml = '(<span id="work-elapsed">' + esc(elapsed) + '</span>)';
      }
      html += '<div class="cli-status" id="live-status-row" data-provider="' + esc(prov) + '">' +
        '<span class="cli-glyph" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M6 1.2v9.6M1.8 3.6l8.4 4.8M10.2 3.6L1.8 8.4"/></svg></span>' +
        '<span class="cli-status-text">' +
        '<span class="cli-status-verb" id="live-status-verb">' + esc(liveStatusVerb) + '</span>' +
        '<span class="cli-status-meta" id="live-status-meta">' + metaHtml + '</span>' +
        '</span></div>';
      if (!activeBusyTick) {
        activeBusyTick = setInterval(() => {
          const el = document.getElementById('work-elapsed');
          if (!el || !activeTurnStartMs) return;
          el.textContent = formatElapsedText(activeTurnStartMs);
        }, 1000);
      }
    } else if (sendingItems.length) {
      const sendingLabel = data.pendingSession ? 'Starting session …' : 'Sending …';
      html += '<div class="work-card"><div class="work-top"><i class="dot live"></i><span>' + sendingLabel + '</span></div></div>';
    }
    if (queuedItems.length) {
      const canSendNow = !isSendingQueued && queuedItems.some((item) => item.canSendNow);
      let label = queuedItems.length === 1 ? 'Queued' : 'Queued · ' + queuedItems.length;
      if (isSendingQueued) label = 'Sending to agent…';
      html += '<div class="queue-block"><div class="queue-head"><span>' + label + '</span>';
      if (canSendNow) {
        html += '<button type="button" class="queue-action" onclick="sendQueuedNow(this)">Send now</button>';
      }
      html += '</div>';
      for (const item of queuedItems) {
        html += '<div class="msg-bubble queued">' + renderMdLite(item.text) + '</div>';
      }
      html += '</div>';
    }
    const before = chatSnapshot();
    setChatHtml(html || '<div class="empty-msg">No messages yet.</div>');
    animateChatChange(before);
    if (activeCustomPromptIdx !== null) {
      const customInp = document.getElementById('prompt-custom-input');
      if (customInp) customInp.focus();
    }
    if (codexHistory?.anchor) {
      const { position, top } = codexHistory.anchor;
      const message = chatEl.querySelector('[data-history-position="' + position + '"]');
      if (message) chatEl.scrollTop += message.offsetTop - top;
      codexHistory.anchor = null;
    } else {
      scrollToBottom(false);
    }
    markVisibleThreadRead();
  } catch {} finally {
    chatPollInFlight = false;
  }
}

window.toggleLiveWork = () => {
  liveWorkOpen = !liveWorkOpen;
  const card = document.getElementById('live-work-card');
  if (card) {
    card.classList.toggle('open', liveWorkOpen);
    if (liveWorkOpen) {
      const stepsEl = document.getElementById('live-work-steps');
      if (stepsEl) stepsEl.scrollTop = stepsEl.scrollHeight;
    }
  }
};

window.handleInteractiveOption = (idx) => {
  const promptObj = activeInteractivePrompt;
  if (!promptObj || respondingPrompt) return;
  const opt = promptObj.options.find((o) => o.index === idx);
  if (!opt) return;
  if (opt.isCustom) {
    activeCustomPromptIdx = activeCustomPromptIdx === idx ? null : idx;
    lastChatSig = '';
    lastBaseSig = '';
    void pollThreadChat();
    return;
  }
  void respondInteractivePrompt({
    action: 'select',
    targetIndex: idx,
    currentIndex: promptObj.selectedIndex,
    multiSelect: promptObj.multiSelect,
  });
};

window.submitCustomPromptOption = (idx) => {
  const inp = document.getElementById('prompt-custom-input');
  const val = inp ? inp.value.trim() : '';
  if (!val || !activeInteractivePrompt) return;
  const curIdx = activeInteractivePrompt.selectedIndex;
  activeCustomPromptIdx = null;
  void respondInteractivePrompt({
    action: 'select',
    targetIndex: idx,
    currentIndex: curIdx,
    multiSelect: false,
    customText: val,
  });
};

window.respondInteractivePrompt = async (opts) => {
  if (!openItem || respondingPrompt) return;
  respondingPrompt = true;
  for (const b of chatEl.querySelectorAll('#interactive-prompt button')) b.disabled = true;
  try {
    const r = await fetch('/api/threads/prompt-respond', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tmuxName: openItem.tmuxName,
        provider: openItem.provider,
        sessionId: openItem.id,
        cwd: openItem.rawCwd,
        title: openItem.title,
        ...opts,
      }),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      alert(err.error || 'Could not respond to prompt.');
    }
  } catch {
    alert('Could not respond to prompt.');
  } finally {
    respondingPrompt = false;
    lastChatSig = '';
    lastBaseSig = '';
    scheduleChatPoll(260);
  }
};

window.sendQueuedNow = async (btn) => {
  if (!openItem) return;
  const threadKey = openItem.provider + ':' + (openItem.id || openItem.tmuxName || '');
  if (sendingQueuedState && sendingQueuedState.threadKey === threadKey) return;
  sendingQueuedState = { threadKey, atMs: Date.now(), texts: [...lastQueuedTexts] };
  if (btn) btn.remove();
  const headSpan = chatEl.querySelector('.queue-head span');
  if (headSpan) headSpan.textContent = 'Sending to agent…';
  try {
    const r = await fetch('/api/threads/queue-now', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tmuxName: openItem.tmuxName,
        provider: openItem.provider,
        sessionId: openItem.id,
        cwd: openItem.rawCwd,
        title: openItem.title,
        texts: lastQueuedTexts,
      }),
    });
    if (!r.ok) sendingQueuedState = null;
  } catch {
    sendingQueuedState = null;
  }
  lastChatSig = '';
  lastBaseSig = '';
  scheduleChatPoll(350);
};

async function ensureAndStreamRaw() {
  if (!openItem) return;
  try {
    if (!openItem.tmuxName) {
      consoleEl.textContent = 'Opening session...';
      const r = await fetch('/api/threads/ensure', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: openItem.provider,
          sessionId: openItem.id,
          cwd: openItem.rawCwd,
          title: openItem.title,
        }),
      });
      if (!r.ok) { consoleEl.textContent = 'Could not connect to session.'; return; }
      const res = await r.json();
      openItem.tmuxName = res.name;
    }

    const w = Math.max(consoleEl.clientWidth || window.innerWidth, 320);
    const cols = Math.max(44, Math.floor((w - 24) / 6.7));
    const rows = Math.max(24, Math.floor(((consoleEl.clientHeight || 480) - 20) / 16));
    fetch('/api/sessions/' + encodeURIComponent(openItem.tmuxName) + '/resize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cols, rows }),
    }).catch(() => {});

    if (es && es._session === openItem.tmuxName) return;
    if (es) { es.close(); es = null; }
    es = new EventSource('/api/sessions/' + encodeURIComponent(openItem.tmuxName) + '/stream');
    es._session = openItem.tmuxName;
    es.onmessage = (ev) => {
      const payload = JSON.parse(ev.data);
      consoleEl.innerHTML = ansiToHtml(payload.content || '');
      if (viewMode === 'raw' || !chatSupported) scrollToBottom(false);
    };
  } catch {}
}

for (const el of [chatEl, consoleEl]) {
  el.addEventListener('scroll', () => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoFollow = dist < 64;
    jumpBtn.classList.toggle('show', !autoFollow);
    if (el === chatEl) markVisibleThreadRead();
  });
}

chatEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('button.msg-copy[data-copy-idx]');
  if (!btn) return;
  const text = messageCopyTexts[Number(btn.dataset.copyIdx)];
  if (!text) return;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {}
  if (!ok) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
  }
  if (!ok) return;
  btn.classList.add('copied');
  btn.innerHTML = CHECK_ICON + '<span>Copied</span>';
  clearTimeout(btn._copyTimer);
  btn._copyTimer = setTimeout(() => {
    if (!btn.isConnected) return;
    btn.classList.remove('copied');
    btn.innerHTML = COPY_ICON + '<span>Copy</span>';
  }, 1500);
});

window.scrollToBottom = (force) => {
  const el = activeScroller();
  if (force || autoFollow) {
    el.scrollTop = el.scrollHeight;
    autoFollow = true;
    jumpBtn.classList.remove('show');
  }
};

window.sendSpecial = async (key) => {
  if (!openItem) return;
  await fetch('/api/threads/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tmuxName: openItem.tmuxName, provider: openItem.provider, sessionId: openItem.id, cwd: openItem.rawCwd, title: openItem.title, key }),
  });
};

window.sendLiteral = async (text) => {
  if (!openItem) return;
  await fetch('/api/threads/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tmuxName: openItem.tmuxName, provider: openItem.provider, sessionId: openItem.id, cwd: openItem.rawCwd, title: openItem.title, text, enter: true, direct: true }),
  });
};

function stopWaveAnim() {
  if (waveRaf) cancelAnimationFrame(waveRaf);
  waveRaf = null;
  if (voice?.processor) {
    try { voice.processor.disconnect(); } catch {}
    voice.processor = null;
  }
  if (audioCtx) {
    void audioCtx.close().catch(() => {});
    audioCtx = null;
  }
}

function voiceDraftStorageKey(thread) {
  if (!thread?.id) return null;
  return 'agent-hub:voice-draft:' + (thread.provider || 'any') + ':' + thread.id;
}

function saveVoiceDraftBackup(session) {
  const key = voiceDraftStorageKey(session?.thread);
  if (!key) return;
  const text = String(session.transcribedText || '').trim();
  try {
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  } catch {}
}

function clearVoiceDraftBackup(thread) {
  const key = voiceDraftStorageKey(thread);
  if (!key) return;
  try { localStorage.removeItem(key); } catch {}
}

function restoreVoiceDraftIfAny(thread) {
  const key = voiceDraftStorageKey(thread);
  if (!key || promptEl.value.trim()) return;
  try {
    const saved = localStorage.getItem(key);
    if (saved && saved.trim()) {
      promptEl.value = saved.trim();
      localStorage.removeItem(key);
      requestAnimationFrame(autoSizePrompt);
    }
  } catch {}
}

function downsampleToInt16(float32, inputRate, targetRate) {
  if (inputRate <= targetRate) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i += 1) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }
  const ratio = inputRate / targetRate;
  const outLen = Math.floor(float32.length / ratio);
  const out = new Int16Array(outLen);
  let pos = 0;
  for (let i = 0; i < outLen; i += 1) {
    const nextPos = Math.min(float32.length, Math.round((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = pos; j < nextPos; j += 1) {
      sum += float32[j];
      count += 1;
    }
    const sample = count ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    pos = nextPos;
  }
  return out;
}

function encodeWavFromInt16(chunks, totalSamples, sampleRate = 16000) {
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  const pcmView = new Int16Array(buffer, 44, totalSamples);
  let offset = 0;
  for (const chunk of chunks) {
    pcmView.set(chunk, offset);
    offset += chunk.length;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function drawVoiceWave() {
  const canvas = document.getElementById('voice-wave');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = getComputedStyle(canvas).color;
  const step = 4;
  const bars = Math.max(0, Math.floor((width - 16) / step));
  const samples = voiceSamples.slice(-bars);
  const start = (width - samples.length * step) / 2;
  for (const [index, level] of samples.entries()) {
    const x = start + index * step;
    const amplitude = Math.max(.5, level * (height - 10) / 2);
    ctx.globalAlpha = .25 + .75 * Math.min(1, (index + 1) / 14);
    ctx.beginPath();
    ctx.moveTo(x, height / 2 - amplitude);
    ctx.lineTo(x, height / 2 + amplitude);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function startAudioPipeline(session, stream) {
  stopWaveAnim();
  voiceSamples = [];
  drawVoiceWave();
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return false;
  try {
    const context = new Audio();
    audioCtx = context;
    void context.resume().catch(() => {});
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    if (typeof context.createScriptProcessor === 'function') {
      const processor = context.createScriptProcessor(4096, 1, 1);
      const silent = context.createGain();
      silent.gain.value = 0;
      session.processor = processor;
      session.micConnectedAtMs = Date.now();
      if (!session.pcmMode) {
        session.pcmMode = true;
        session.pcmChunks = [];
        session.pcmSamples = 0;
        session.batchStartedAtMs = Date.now();
        session.lastSpeechAtMs = 0;
        session.batchHasSpeech = false;
      }

      processor.onaudioprocess = (event) => {
        if (voice !== session || session.phase !== 'recording') return;
        const input = event.inputBuffer.getChannelData(0);
        let energy = 0;
        let peak = 0;
        for (let i = 0; i < input.length; i += 1) {
          const s = input[i];
          energy += s * s;
          const a = Math.abs(s);
          if (a > peak) peak = a;
        }
        const rms = Math.sqrt(energy / input.length);
        const now = Date.now();
        if (peak > 0) session.lastSignalAtMs = now;
        if (rms > 0.004 || peak > 0.015) {
          session.lastSpeechAtMs = now;
          session.batchHasSpeech = true;
        }
        const int16 = downsampleToInt16(input, context.sampleRate, 16000);
        session.pcmChunks.push(int16);
        session.pcmSamples += int16.length;

        const batchSec = session.pcmSamples / 16000;
        const silenceMs = session.lastSpeechAtMs ? (now - session.lastSpeechAtMs) : 0;
        if ((batchSec >= 10 && silenceMs >= 450) || batchSec >= 20) {
          flushPcmBatch(session, false);
        }
      };

      source.connect(processor);
      processor.connect(silent);
      silent.connect(context.destination);
    }

    const values = new Uint8Array(analyser.fftSize);
    let lastSample = 0;
    const tick = (now) => {
      if (audioCtx !== context) return;
      if (now - lastSample > 38) {
        lastSample = now;
        analyser.getByteTimeDomainData(values);
        let energy = 0;
        for (const value of values) {
          const sample = (value - 128) / 128;
          energy += sample * sample;
        }
        const rms = Math.sqrt(energy / values.length);
        voiceSamples.push(Math.min(1, Math.pow(rms * 3.8, .72)));
        if (voiceSamples.length > 120) voiceSamples.shift();
        drawVoiceWave();
      }
      waveRaf = requestAnimationFrame(tick);
    };
    waveRaf = requestAnimationFrame(tick);
    return Boolean(session.pcmMode);
  } catch {
    return false;
  }
}

async function uploadAudioBatch(session, blob) {
  const controller = new AbortController();
  session.controller = controller;
  const headers = { 'content-type': blob.type || 'audio/wav' };
  const tailPrompt = String(session.transcribedText || '').trim().slice(-180);
  if (tailPrompt) headers['x-agent-hub-prompt'] = encodeURIComponent(tailPrompt);
  try {
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: blob,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Transcription failed.');
    return String(result.text || '').trim();
  } finally {
    if (session.controller === controller) session.controller = null;
  }
}

function flushPcmBatch(session, isFinal) {
  if (!session.pcmMode || !session.pcmSamples) return;
  const minSamples = isFinal ? 3200 : 8000;
  const chunks = session.pcmChunks;
  const totalSamples = session.pcmSamples;
  const hadSpeech = session.batchHasSpeech;
  session.pcmChunks = [];
  session.pcmSamples = 0;
  session.batchStartedAtMs = Date.now();
  session.batchHasSpeech = false;

  if (totalSamples < minSamples || !session.lastSignalAtMs) return;

  const wavBlob = encodeWavFromInt16(chunks, totalSamples, 16000);
  session.pendingBatches = (session.pendingBatches || 0) + 1;
  session.batchChain = (session.batchChain || Promise.resolve()).then(async () => {
    if (session.cancelled) return;
    try {
      const piece = await uploadAudioBatch(session, wavBlob);
      if (session.cancelled) return;
      if (piece) {
        session.transcribedText = session.transcribedText
          ? session.transcribedText + ' ' + piece
          : piece;
        saveVoiceDraftBackup(session);
        if (voice === session) renderVoice();
      }
    } catch (err) {
      if (!session.cancelled) {
        session.failedBlobs = session.failedBlobs || [];
        session.failedBlobs.push(wavBlob);
        session.lastBatchError = err?.message || 'Transcription failed.';
      }
    } finally {
      session.pendingBatches = Math.max(0, (session.pendingBatches || 1) - 1);
      if (voice === session && session.phase === 'interrupted') {
        updateInterruptedHint(session);
        renderVoice();
      }
    }
  });
}

function wordCount(text) {
  const clean = String(text || '').trim();
  return clean ? clean.split(/\\s+/).length : 0;
}

function updateInterruptedHint(session) {
  const words = wordCount(session.transcribedText);
  const sec = session.elapsedSeconds || 0;
  const dur = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  if (session.pendingBatches > 0) {
    session.message = 'Saving audio (' + dur + ') …';
  } else if (words > 0) {
    session.message = words + ' words saved (' + dur + ') — insert draft or send';
  } else {
    session.message = 'Audio saved (' + dur + ') — insert draft or send';
  }
}

function renderVoice() {
  const panel = document.getElementById('voice-panel');
  const mic = document.getElementById('mic-btn');
  const label = document.getElementById('voice-label');
  const hint = document.getElementById('voice-hint');
  const timer = document.getElementById('voice-time');
  const draft = document.getElementById('voice-draft');
  const send = document.getElementById('voice-send');
  const dismiss = document.getElementById('voice-dismiss');
  const phase = voice?.phase;
  const recording = phase === 'recording';
  const held = voice?.mode === 'hold';
  const gesture = recording ? micGesture?.intent : null;
  const intent = gesture || 'record';

  panel.classList.toggle('show', Boolean(voice));
  panel.classList.toggle('hold', Boolean(held));
  panel.classList.toggle('recording', recording && Boolean(voice.stream));
  panel.classList.toggle('actions', (recording && !held) || ['retry', 'interrupted', 'error', 'drafted'].includes(phase));
  panel.setAttribute('aria-hidden', String(!voice));
  panel.dataset.intent = intent;
  mic.setAttribute('aria-expanded', String(Boolean(voice)));
  mic.classList.toggle('pressed', Boolean(micGesture));
  document.getElementById('voice-record-icon').hidden = intent !== 'record';
  document.getElementById('voice-send-icon').hidden = intent !== 'send';
  document.getElementById('voice-cancel-icon').hidden = intent !== 'cancel';
  timer.hidden = !recording;
  dismiss.hidden = !voice || held || phase === 'sending';
  draft.hidden = phase === 'error' || phase === 'drafted';
  send.textContent = 'Send now';
  draft.textContent = 'Insert draft';

  let title = '';
  let detail = '';
  if (phase === 'opening') title = 'Preparing microphone …';
  if (recording) {
    title = 'Recording';
    if (held) {
      detail = '↑ Send  ·  ← Cancel';
      if (intent === 'send') {
        title = 'Release to send';
        detail = 'Slide back for draft';
      } else if (intent === 'cancel') {
        title = 'Release to cancel';
        detail = 'Slide back for draft';
      } else {
        title = 'Release for draft';
      }
    } else {
      const savedWords = wordCount(voice.transcribedText);
      if (savedWords > 0) detail = savedWords + ' words transcribed';
    }
  }
  if (recording && voice.micSilent) title = 'Preparing microphone …';
  if (phase === 'transcribing') {
    title = 'Transcribing …';
    if (voice.action === 'send') detail = 'Will send once ready';
  }
  if (phase === 'sending') title = 'Sending …';
  if (phase === 'retry') {
    title = 'Transcription failed';
    detail = voice.message;
  }
  if (phase === 'interrupted') {
    title = 'Recording paused';
    detail = voice.message;
  }
  if (phase === 'error') {
    title = voice.message;
    send.textContent = 'Record again';
  }
  if (phase === 'drafted') {
    title = 'Inserted into draft';
    detail = voice.message;
    send.textContent = 'Close';
  }
  if (label.textContent !== title) label.textContent = title;
  hint.textContent = detail;
  hint.hidden = !detail;
}

function autoSizePrompt() {
  promptEl.style.height = 'auto';
  const nextH = Math.max(28, Math.min(promptEl.scrollHeight || 28, 180));
  promptEl.style.height = nextH + 'px';
  promptEl.scrollTop = promptEl.scrollHeight;
}

function appendDictatedText(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const current = promptEl.value.trimEnd();
  promptEl.value = current ? current + ' ' + clean : clean;
  requestAnimationFrame(autoSizePrompt);
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    if (wakeLock && !wakeLock.released) return;
    const sentinel = await navigator.wakeLock.request('screen');
    wakeLock = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeLock === sentinel) wakeLock = null;
    });
  } catch {}
}

function releaseWakeLock() {
  const sentinel = wakeLock;
  wakeLock = null;
  if (sentinel && !sentinel.released) {
    try { void sentinel.release(); } catch {}
  }
}

function startKeepAwake() {
  void requestWakeLock();
  try {
    if (!keepAwakeVideo) {
      const v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      v.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0.001;pointer-events:none;left:0;top:0;z-index:-1';
      v.src = KEEP_AWAKE_VIDEO_SRC;
      document.body.appendChild(v);
      keepAwakeVideo = v;
    }
    const p = keepAwakeVideo.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

function stopKeepAwake() {
  releaseWakeLock();
  if (keepAwakeVideo) {
    try { keepAwakeVideo.pause(); } catch {}
  }
}

// iOS forgets the microphone permission of home screen apps as soon as the microphone is let go, and asks again.
// Keeping it, silenced, for a while after a recording avoids that.
const MIC_HOLD_MS = 10 * 60_000;
let heldMic = null;
let heldMicTimer = null;

function releaseMic() {
  clearTimeout(heldMicTimer);
  for (const track of heldMic?.getTracks() || []) track.stop();
  heldMic = null;
}

function holdMic(stream) {
  if (heldMic !== stream) releaseMic();
  clearTimeout(heldMicTimer);
  heldMic = stream;
  for (const track of stream.getTracks()) track.enabled = false;
  heldMicTimer = setTimeout(releaseMic, MIC_HOLD_MS);
}

async function openMic() {
  const stream = heldMic;
  const usable = stream?.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted);
  if (!usable) {
    releaseMic();
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
  clearTimeout(heldMicTimer);
  heldMic = null;
  for (const track of stream.getTracks()) track.enabled = true;
  return stream;
}

function stopVoiceCapture(session) {
  clearInterval(session.clock);
  stopWaveAnim();
  stopKeepAwake();
  if (session.stream) holdMic(session.stream);
  if (session.stream && micIsSilent(session)) releaseMic();
  session.stream = null;
}

// iOS sometimes hands out a microphone that is open but only delivers zeros. A working microphone always has some noise.
// Bluetooth headsets also deliver zeros while they connect, so give them time.
const SILENT_MIC_MS = 1500;

function micIsSilent(session) {
  if (!session.pcmMode) return false;
  return Date.now() - Math.max(session.lastSignalAtMs || 0, session.micConnectedAtMs || 0) >= SILENT_MIC_MS;
}

function reportSilentMic(session, step) {
  const track = session.stream?.getAudioTracks()[0];
  fetch('/api/transcribe/silent-mic', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      step,
      context: audioCtx?.state,
      track: track?.readyState,
      muted: track?.muted,
      reused: session.micReused,
      heardBefore: Boolean(session.lastSignalAtMs),
      overApp: Boolean(shownApp),
    }),
  }).catch(() => {});
}

function watchMicTrack(session, stream) {
  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => {
      if (voice !== session || session.phase !== 'recording' || session.stream !== stream) return;
      preserveInterruptedRecording(session);
    });
  }
}

// First connect the same microphone again, then open a new one, then tell the user.
async function checkMicSignal(session) {
  if (voice !== session || session.phase !== 'recording' || !session.pcmMode) return;
  if (session.openingNewMic || document.visibilityState !== 'visible') return;
  if (!micIsSilent(session)) {
    if (session.micSilent && session.lastSignalAtMs > session.micConnectedAtMs) {
      reportSilentMic(session, 'recovered after ' + session.micRetries);
      session.micSilent = false;
      session.micRetries = 0;
      renderVoice();
    }
    return;
  }
  session.micSilent = true;
  session.micRetries = (session.micRetries || 0) + 1;
  reportSilentMic(session, 'silent ' + session.micRetries);
  renderVoice();
  if (session.micRetries === 1) {
    startAudioPipeline(session, session.stream);
    return;
  }
  if (session.micRetries === 2) {
    session.openingNewMic = true;
    for (const track of session.stream?.getTracks() || []) track.stop();
    session.stream = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (voice !== session || session.phase !== 'recording') {
        if (voice?.stream || heldMic) for (const track of stream.getTracks()) track.stop();
        else holdMic(stream);
        return;
      }
      session.stream = stream;
      session.micReused = false;
      watchMicTrack(session, stream);
      if (startAudioPipeline(session, stream)) return;
    } catch {
    } finally {
      session.openingNewMic = false;
    }
    if (voice !== session || session.phase !== 'recording') return;
  }
  if (session.lastSignalAtMs) preserveInterruptedRecording(session);
  else showDictationError(session, 'The microphone gives no sound.');
}

function preserveInterruptedRecording(session) {
  if (voice !== session || session.phase === 'interrupted' || session.phase === 'transcribing') return;
  if (session.pcmMode) {
    flushPcmBatch(session, true);
    stopVoiceCapture(session);
    const hasContent = Boolean(session.transcribedText || session.pendingBatches > 0 || session.failedBlobs?.length);
    if (hasContent) {
      session.mode = 'tap';
      session.phase = 'interrupted';
      updateInterruptedHint(session);
      renderVoice();
      return;
    }
    showDictationError(session, 'Recording stopped.');
    return;
  }
  stopVoiceCapture(session);
  const blob = new Blob(session.chunks || [], { type: session.mime || 'audio/mp4' });
  if (blob.size >= 64) {
    session.blob = blob;
    session.mode = 'tap';
    session.phase = 'interrupted';
    updateInterruptedHint(session);
    renderVoice();
    return;
  }
  showDictationError(session, 'Recording stopped.');
}

document.addEventListener('visibilitychange', () => {
  const session = voice;
  if (!session) return;
  if (document.visibilityState === 'hidden') {
    if (session.phase === 'recording') {
      if (session.pcmMode && session.pcmSamples >= 16000) {
        flushPcmBatch(session, false);
      } else if (session.recorder?.state === 'recording') {
        try { session.recorder.requestData(); } catch {}
      }
    }
    return;
  }
  if (session.phase === 'recording') {
    const tracks = session.stream?.getAudioTracks?.() || [];
    const trackEnded = tracks.length > 0 && tracks.every((track) => track.readyState === 'ended');
    if (trackEnded || (!session.pcmMode && session.recorder?.state === 'inactive')) {
      preserveInterruptedRecording(session);
      return;
    }
    session.micConnectedAtMs = Date.now();
    startKeepAwake();
  } else if (session.phase === 'opening') {
    startKeepAwake();
  }
});

window.cancelDictation = () => {
  const session = voice;
  voice = null;
  micGesture = null;
  if (session) {
    session.cancelled = true;
    session.controller?.abort();
    if (session.recorder?.state === 'recording') {
      try { session.recorder.stop(); } catch {}
    }
    if (session.recognition) {
      try { session.recognition.abort(); } catch {}
    }
    stopVoiceCapture(session);
    clearVoiceDraftBackup(session.thread);
  }
  renderVoice();
};

function showDictationError(session, message, retry = false) {
  if (voice !== session) return;
  stopVoiceCapture(session);
  session.mode = 'tap';
  session.phase = retry ? 'retry' : 'error';
  session.message = message;
  renderVoice();
}

async function deliverDictation(session, text) {
  if (voice !== session || openItem !== session.thread) return;
  if (!text.trim()) {
    clearVoiceDraftBackup(session.thread);
    showDictationError(session, 'No speech detected in recording.');
    return;
  }
  clearVoiceDraftBackup(session.thread);
  if (session.action === 'draft') {
    cancelDictation();
    appendDictatedText(text);
    return;
  }

  session.phase = 'sending';
  renderVoice();
  const draftBefore = promptEl.value;
  const readyAttachments = attachments.filter((attachment) => attachment.path);
  const attachmentLines = readyAttachments.map((attachment) => {
    if (attachment.kind === 'file') return 'See attachment (' + attachment.label + '): ' + attachment.path;
    return 'See image: ' + attachment.path;
  }).join('\\n');
  const combinedText = [draftBefore.trim(), text.trim()].filter(Boolean).join(' ');
  const payload = [combinedText, attachmentLines].filter(Boolean).join('\\n\\n');
  try {
    await sendThreadMessage(session.thread, payload, withAppPage(payload));
    if (openItem === session.thread) {
      if (promptEl.value === draftBefore) {
        promptEl.value = '';
        promptEl.style.height = 'auto';
      }
      for (const attachment of readyAttachments) {
        const index = attachments.indexOf(attachment);
        if (index >= 0) removeAttachment(index);
      }
    }
    if (voice === session) cancelDictation();
  } catch {
    if (voice !== session || openItem !== session.thread) return;
    appendDictatedText(text);
    session.phase = 'drafted';
    session.message = 'Could not confirm delivery.';
    if (shownApp) openAppChat();
    renderVoice();
  }
}

async function finishPcmSession(session) {
  if (voice !== session) return;
  try {
    if (session.batchChain) await session.batchChain;
    if (voice !== session || session.cancelled) return;
    if (session.failedBlobs?.length) {
      const remaining = [];
      for (const blob of session.failedBlobs) {
        try {
          const piece = await uploadAudioBatch(session, blob);
          if (piece) {
            session.transcribedText = session.transcribedText
              ? session.transcribedText + ' ' + piece
              : piece;
            saveVoiceDraftBackup(session);
          }
        } catch (err) {
          remaining.push(blob);
          session.lastBatchError = err?.message || 'Transcription failed.';
        }
      }
      session.failedBlobs = remaining;
      if (remaining.length) {
        showDictationError(session, session.lastBatchError || 'Try again.', true);
        return;
      }
    }
    await deliverDictation(session, String(session.transcribedText || ''));
  } catch (err) {
    if (!session.cancelled) showDictationError(session, err?.message || 'Try again.', true);
  }
}

async function transcribeRecording(session) {
  if (voice !== session) return;
  if (session.pcmMode) {
    await finishPcmSession(session);
    return;
  }
  if (!session.blob) return;
  try {
    const text = await uploadAudioBatch(session, session.blob);
    await deliverDictation(session, text);
  } catch (err) {
    if (!session.cancelled) showDictationError(session, err.message || 'Try again.', true);
  }
}

window.finishDictation = (action) => {
  const session = voice;
  if (!session) return;
  if (session.phase === 'drafted') {
    cancelDictation();
    return;
  }
  if (session.phase === 'error') {
    cancelDictation();
    void beginDictation('tap');
    return;
  }
  const previousPhase = session.phase;
  if (previousPhase !== 'recording' && previousPhase !== 'retry' && previousPhase !== 'interrupted') return;
  session.action = action;
  session.mode = 'tap';
  session.phase = 'transcribing';
  if (session.pcmMode) {
    if (previousPhase === 'recording') {
      flushPcmBatch(session, true);
      stopVoiceCapture(session);
    }
    renderVoice();
    void finishPcmSession(session);
    return;
  }
  clearInterval(session.clock);
  stopWaveAnim();
  renderVoice();
  if (previousPhase === 'retry' || previousPhase === 'interrupted') void transcribeRecording(session);
  else if (session.recorder && session.recorder.state === 'recording') session.recorder.stop();
  else if (session.blob?.size) void transcribeRecording(session);
  else if (session.recognition) session.recognition.stop();
};

function beginBrowserDictation(session) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showDictationError(session, 'Microphone is unavailable.');
    return;
  }
  try {
    const recognition = new Recognition();
    session.recognition = recognition;
    session.transcript = '';
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = true;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) session.transcript += ' ' + result[0].transcript;
      }
    };
    recognition.onstart = () => startVoiceClock(session);
    recognition.onend = () => {
      if (voice !== session || session.phase === 'error') return;
      stopVoiceCapture(session);
      void deliverDictation(session, session.transcript);
    };
    recognition.onerror = () => showDictationError(session, 'Could not start dictation.');
    recognition.start();
  } catch {
    showDictationError(session, 'Could not start dictation.');
  }
}

function startVoiceClock(session) {
  if (voice !== session) return;
  const timer = document.getElementById('voice-time');
  const start = Date.now();
  session.phase = 'recording';
  session.elapsedSeconds = 0;
  timer.textContent = '00:00';
  renderVoice();
  session.clock = setInterval(() => {
    const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    session.elapsedSeconds = seconds;
    timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    void checkMicSignal(session);
  }, 250);
}

async function beginDictation(mode) {
  if (!openItem || voice) return;
  const session = {
    thread: openItem,
    phase: 'opening',
    mode,
    action: 'draft',
    chunks: [],
    elapsedSeconds: 0,
    transcribedText: '',
    pendingBatches: 0,
    failedBlobs: [],
    batchChain: Promise.resolve(),
    pcmMode: false,
  };
  voice = session;
  renderVoice();
  startKeepAwake();
  fetch('/api/transcribe/warm', { method: 'POST' }).catch(() => {});
  if (!navigator.mediaDevices?.getUserMedia) {
    beginBrowserDictation(session);
    return;
  }
  try {
    const held = heldMic;
    const stream = await openMic();
    session.stream = stream;
    session.micReused = stream === held;
    if (voice !== session) {
      holdMic(stream);
      session.stream = null;
      stopKeepAwake();
      return;
    }
    startKeepAwake();
    const pcmStarted = startAudioPipeline(session, stream);
    if (pcmStarted) {
      watchMicTrack(session, stream);
      startVoiceClock(session);
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      stopVoiceCapture(session);
      beginBrowserDictation(session);
      return;
    }
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported?.(type));
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    session.recorder = recorder;
    session.mime = (recorder.mimeType || mime || 'audio/mp4').split(';')[0];
    const chunks = session.chunks;
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    recorder.onstop = () => {
      if (voice !== session || session.phase === 'error' || session.phase === 'interrupted') return;
      stopVoiceCapture(session);
      if (session.phase !== 'transcribing') {
        preserveInterruptedRecording(session);
        return;
      }
      session.blob = new Blob(chunks, { type: session.mime });
      if (session.blob.size) void transcribeRecording(session);
      else showDictationError(session, 'Recording was empty.');
    };
    recorder.onerror = () => {
      if (chunks.length) preserveInterruptedRecording(session);
      else showDictationError(session, 'Microphone recording failed.');
    };
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (voice !== session || session.phase !== 'recording') return;
        if (recorder.state === 'recording') {
          try { recorder.stop(); } catch { preserveInterruptedRecording(session); }
        } else {
          preserveInterruptedRecording(session);
        }
      });
    }
    recorder.start(1000);
    startVoiceClock(session);
  } catch (err) {
    const message = err?.name === 'NotAllowedError'
      ? 'Grant Agent Hub microphone access and try again.'
      : 'Could not start microphone.';
    showDictationError(session, message);
  }
}

(function bindDictationGestures() {
  const mic = document.getElementById('mic-btn');
  function gestureIntent(event, gesture) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (dy < -56 && -dy > Math.abs(dx) * 1.15) return 'send';
    if (dx < -62 && -dx > Math.abs(dy)) return 'cancel';
    return null;
  }

  mic.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || voice || !openItem) return;
    event.preventDefault();
    micGesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: performance.now(), intent: null };
    try { mic.setPointerCapture(event.pointerId); } catch {}
    void beginDictation('hold');
  });
  mic.addEventListener('click', (event) => {
    if (event.detail === 0) void beginDictation('tap');
  });
  window.addEventListener('pointermove', (event) => {
    const gesture = micGesture;
    if (!gesture || event.pointerId !== gesture.pointer || voice?.phase !== 'recording') return;
    const intent = gestureIntent(event, gesture);
    if (intent === gesture.intent) return;
    gesture.intent = intent;
    renderVoice();
    if (intent && navigator.vibrate) {
      try { navigator.vibrate(12); } catch {}
    }
  });
  window.addEventListener('pointerup', (event) => {
    const gesture = micGesture;
    if (!gesture || event.pointerId !== gesture.pointer) return;
    micGesture = null;
    if (!voice) return;
    if (voice.phase === 'recording') {
      const intent = gestureIntent(event, gesture);
      if (intent === 'cancel') { cancelDictation(); return; }
      if (intent === 'send') { finishDictation('send'); return; }
      if (performance.now() - gesture.start >= 260) { finishDictation('draft'); return; }
    }
    voice.mode = 'tap';
    renderVoice();
  });
  function endInterruptedGesture(event) {
    if (!micGesture || event.pointerId !== micGesture.pointer) return;
    micGesture = null;
    if (voice) {
      voice.mode = 'tap';
      renderVoice();
    }
  }
  window.addEventListener('pointercancel', endInterruptedGesture);
  mic.addEventListener('lostpointercapture', endInterruptedGesture);
})();

let shownAttachments = 0;
function renderAttachments() {
  const shownBefore = shownAttachments;
  shownAttachments = attachments.length;
  const host = document.getElementById('attach-preview');
  document.getElementById('send-button').disabled = attachments.some((entry) => !entry.path);
  if (!host) return;
  if (!attachments.length) {
    host.classList.remove('show');
    host.innerHTML = '';
    return;
  }
  let html = '';
  for (let i = 0; i < attachments.length; i += 1) {
    const a = attachments[i];
    const preview = a.thumbUrl ? '<img src="' + esc(a.thumbUrl) + '" alt="">' :
      '<span class="attachment-file-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9l-6-6Zm0 0v6h6M8 13h8m-8 4h8"/></svg></span>';
    html += '<div class="attach-item' + (i >= shownBefore ? ' new' : '') + '">' +
      preview +
      '<span>' + esc(a.label) + '</span>' +
      '<button type="button" class="attach-remove" onclick="removeAttachment(' + i + ')" aria-label="Remove attachment">✕</button>' +
      '</div>';
  }
  host.innerHTML = html;
  host.classList.add('show');
}

window.removeAttachment = (idx) => {
  const item = attachments[idx];
  if (item && item.thumbUrl) {
    try { URL.revokeObjectURL(item.thumbUrl); } catch {}
  }
  attachments.splice(idx, 1);
  renderAttachments();
};

window.clearAttachment = () => {
  for (const item of attachments) {
    if (item && item.thumbUrl) {
      try { URL.revokeObjectURL(item.thumbUrl); } catch {}
    }
  }
  attachments = [];
  document.getElementById('attachment-hint').textContent = '';
  document.getElementById('file-input').value = '';
  renderAttachments();
};

async function uploadLocalFiles(files, imagesOnly = false) {
  const thread = openItem;
  if (!thread || !files.length) return;
  document.getElementById('attachment-hint').textContent = '';
  const uploads = files.map((file) => {
    const isImage = imagesOnly || file.type.startsWith('image/');
    const entry = { thumbUrl: isImage ? URL.createObjectURL(file) : '', label: file.name, kind: isImage ? 'image' : 'file', path: null };
    attachments.push(entry);
    return { file, entry };
  });
  renderAttachments();
  for (const { file, entry } of uploads) {
    if (openItem !== thread || !attachments.includes(entry)) continue;
    try {
      const response = await fetch('/api/files/attach', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-agent-hub-filename': encodeURIComponent(file.name || 'image.png') },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Upload failed.');
      entry.path = result.path;
      entry.label = result.name;
    } catch (err) {
      const index = attachments.indexOf(entry);
      if (index >= 0) {
        removeAttachment(index);
        document.getElementById('attachment-hint').textContent = err.message || 'Could not upload attachment.';
      }
    } finally {
      if (openItem === thread) renderAttachments();
    }
  }
}

window.handleFilePick = (input) => {
  const files = Array.from(input.files || []);
  input.value = '';
  void uploadLocalFiles(files);
};

function extractImagesFromDataTransfer(dt) {
  const list = [];
  if (!dt) return list;
  if (dt.items) {
    for (const item of dt.items) {
      if (item.kind === 'file' && (!item.type || item.type.startsWith('image/'))) {
        const f = item.getAsFile();
        if (f) list.push(f);
      }
    }
  }
  if (!list.length && dt.files) {
    for (const f of dt.files) {
      if (!f.type || f.type.startsWith('image/')) list.push(f);
    }
  }
  return list;
}

promptEl.addEventListener('paste', (e) => {
  const imgs = extractImagesFromDataTransfer(e.clipboardData);
  if (imgs.length) {
    e.preventDefault();
    void uploadLocalFiles(imgs, true);
  }
});

document.addEventListener('paste', (e) => {
  if (!openItem || e.target === promptEl) return;
  const imgs = extractImagesFromDataTransfer(e.clipboardData);
  if (imgs.length) {
    e.preventDefault();
    void uploadLocalFiles(imgs, true);
  }
});

(function setupImageDrop() {
  const thEl = document.getElementById('screen-thread');
  if (!thEl) return;
  let dragDepth = 0;
  thEl.addEventListener('dragenter', (e) => {
    if (!openItem) return;
    e.preventDefault();
    dragDepth += 1;
    thEl.classList.add('drag-over');
  });
  thEl.addEventListener('dragover', (e) => {
    if (!openItem) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  thEl.addEventListener('dragleave', (e) => {
    if (!openItem) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) thEl.classList.remove('drag-over');
  });
  thEl.addEventListener('drop', (e) => {
    if (!openItem) return;
    e.preventDefault();
    dragDepth = 0;
    thEl.classList.remove('drag-over');
    const imgs = extractImagesFromDataTransfer(e.dataTransfer);
    void uploadLocalFiles(imgs, true);
  });
})();

window.sendPrompt = async () => {
  if (!openItem || (voice && voice.phase !== 'drafted') || attachments.some((entry) => !entry.path)) return;
  if (voice) cancelDictation();
  const item = openItem;
  const draft = promptEl.value;
  const readyAttachments = attachments.filter((attachment) => attachment.path);
  const attachmentLines = readyAttachments.map((attachment) => {
    if (attachment.kind === 'file') return 'See attachment (' + attachment.label + '): ' + attachment.path;
    return 'See image: ' + attachment.path;
  }).join('\\n');
  const text = [draft.trim(), attachmentLines].filter(Boolean).join('\\n\\n');
  if (!text) return;
  for (const attachment of readyAttachments) {
    const index = attachments.indexOf(attachment);
    if (index >= 0) removeAttachment(index);
  }
  if (queueEdit) {
    saveQueueEdit(text);
    return;
  }
  promptEl.value = '';
  promptEl.style.height = 'auto';
  try {
    await sendThreadMessage(item, text, withAppPage(text));
  } catch (err) {
    if (openItem === item) {
      promptEl.value = [text, promptEl.value].filter(Boolean).join('\\n\\n');
      autoSizePrompt();
    }
    if (shownApp) openAppChat();
    alert(err.message || 'Could not send message.');
  }
};

promptEl.addEventListener('input', () => {
  autoSizePrompt();
});
promptEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendPrompt(); }
});

function shortUsageLabel(label) {
  return String(label || '')
    .replace('5-hour session', '5-hour')
    .replace('Weekly (all models)', 'Weekly')
    .replace('Weekly quota', 'Weekly')
    .replace(' (weekly)', '')
    .replace(' — ', ' · ');
}

function isSameCalendarDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function fmtResetParts(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 946684800000) return null;
  const now = new Date();
  const diff = ms - now.getTime();
  let rem = 'now';
  if (diff > 0) {
    const m = Math.round(diff / 60000);
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    const mm = m % 60;
    if (d > 0) rem = d + 'd ' + h + 'h';
    else if (h > 0) rem = h + 'h ' + mm + 'm';
    else rem = mm + 'm';
  }
  const date = new Date(ms);
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let stamp = '';
  if (isSameCalendarDay(date, now)) {
    stamp = 'Today ' + clock;
  } else if (isSameCalendarDay(date, tomorrow)) {
    stamp = 'Tomorrow ' + clock;
  } else {
    const dayPart = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
      .format(date)
      .replace(/,/g, '');
    stamp = dayPart + ' ' + clock;
  }
  return { ms, rem, stamp, clock };
}

function fmtReset(iso) {
  const parts = fmtResetParts(iso);
  if (!parts) return '';
  return parts.rem + ' · ' + parts.stamp;
}

function sevCls(pct) {
  if (pct >= 85) return 'bad';
  if (pct >= 60) return 'warn';
  return 'ok';
}

function fmtUpdatedAt(iso) {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  const rel = diffSec < 10 ? 'just now' : ago(ms) + ' ago';
  return 'Updated ' + clock + ' · ' + rel;
}

async function fetchUsage(force = false) {
  try {
    const r = await fetch(force ? '/api/usage?fresh=1' : '/api/usage');
    if (!r.ok) return;
    const data = await r.json();
    lastUsageData = data;
    lastUsageAt = Date.now();
    if (openItem?.draft) {
      updateDraft();
    }
    let html = '';
    const updatedTxt = fmtUpdatedAt(data.updatedAt);
    if (updatedTxt) {
      html += '<div class="usage-updated" id="usage-updated">' + esc(updatedTxt) + '</div>';
    }
    for (const p of data.providers || []) {
      const subParts = [];
      if (p.meta && p.meta.email) subParts.push(p.meta.email);
      if (p.meta && p.meta.plan) subParts.push(p.meta.plan);
      if (p.stale) subParts.push('cached');
      const secSub = subParts.join(' · ');
      const visible = (p.windows || []).filter((w) => !(p.id === 'agy' && w.usedPercent === 0 && !w.resetsAt));
      html += '<div class="sec-label"><span>' + esc(p.name) + '</span><span class="sec-sub">' + esc(secSub) + '</span></div>';
      for (const w of visible) {
        const cls = sevCls(w.usedPercent);
        const resetTxt = fmtReset(w.resetsAt);
        const sub = w.remainingPercent + '% left' + (resetTxt ? ' · ' + resetTxt : '');
        html += '<div class="usage-row">' +
          '<div class="usage-top">' + logoHtml(p.id, false) +
          '<div class="usage-meta"><div class="usage-name">' + esc(shortUsageLabel(w.label)) + '</div><div class="usage-sub">' + esc(sub) + '</div></div>' +
          '<span class="usage-val ' + cls + '">' + w.usedPercent + '%</span></div>' +
          '<div class="bar-track"><div class="bar-fill ' + cls + '" style="width:' + Math.min(100, Math.max(0, w.usedPercent)) + '%"></div></div>' +
          '</div>';
      }
      if (p.bankedResets) {
        const avail = p.bankedResets.available || 0;
        const active = p.bankedResets.applicableNow || 0;
        const credits = Array.isArray(p.bankedResets.credits) ? p.bankedResets.credits : [];
        const baseSub = active > 0 ? active + ' usable now' : 'Available in reserve';
        const nextExp = fmtResetParts(p.bankedResets.nextExpiresAt || credits[0]?.expiresAt);
        const subLine = nextExp ? baseSub + ' · expires ' + nextExp.stamp + ' (' + nextExp.rem + ')' : baseSub;
        let extraExpHtml = '';
        if (credits.length > 1) {
          const extraLines = [];
          for (let ci = 0; ci < credits.length; ci += 1) {
            const ep = fmtResetParts(credits[ci].expiresAt);
            if (!ep) continue;
            extraLines.push('#' + (ci + 1) + ' expires ' + ep.stamp + ' (' + ep.rem + ')');
          }
          if (extraLines.length > 1) {
            extraExpHtml = '<div class="usage-sub">' + esc(extraLines.join(' · ')) + '</div>';
          }
        }
        html += '<div class="usage-row"><div class="usage-top">' + logoHtml(p.id, false) +
          '<div class="usage-meta"><div class="usage-name">Banked resets</div><div class="usage-sub">' + esc(subLine) + '</div>' + extraExpHtml + '</div>' +
          '<span class="usage-val blue">' + avail + '</span></div></div>';
      }
    }
    document.getElementById('usage-body').innerHTML = html || '<div class="empty-msg">No quotas found.</div>';
    growBars();
  } catch {}
}

window.manualRefresh = async () => {
  const btn = document.getElementById('refresh-btn');
  if (btn) btn.classList.add('spin');
  try {
    if (tab === 'usage') await fetchUsage(true);
    else await fetchThreads(true);
  } finally {
    setTimeout(() => { if (btn) btn.classList.remove('spin'); }, 350);
  }
};

function bindPullToRefresh(scrollerId, ptrId, onRefresh) {
  const scroller = document.getElementById(scrollerId);
  const ptr = document.getElementById(ptrId);
  if (!scroller || !ptr) return;
  let startY = 0, pulling = false, ready = false;
  scroller.addEventListener('touchstart', (e) => {
    if (scroller.scrollTop <= 0 && e.touches.length === 1) {
      startY = e.touches[0].clientY;
      pulling = true;
      ready = false;
    }
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!pulling || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0 || scroller.scrollTop > 0) {
      pulling = false;
      ptr.className = 'ptr';
      ptr.style.height = '0px';
      return;
    }
    const clamped = Math.min(dy * 0.55, 60);
    ptr.className = 'ptr pulling';
    ptr.style.height = clamped + 'px';
    ready = clamped >= 42;
    ptr.textContent = ready ? 'Release to refresh' : 'Pull down to refresh';
  }, { passive: true });
  scroller.addEventListener('touchend', async () => {
    if (!pulling) return;
    pulling = false;
    if (ready) {
      ptr.className = 'ptr loading';
      ptr.style.height = '32px';
      ptr.textContent = 'Refreshing...';
      await onRefresh();
    }
    ptr.className = 'ptr';
    ptr.style.height = '0px';
    ready = false;
  });
}

bindPullToRefresh('threads-body', 'ptr-threads', () => fetchThreads(true));
bindPullToRefresh('usage-body', 'ptr-usage', () => fetchUsage(true));

function renderEffortSeg(containerId, efforts, active, onPick) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const pick = (eff) => {
    for (const b of el.querySelectorAll('button')) {
      const isActive = b.textContent === eff;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-pressed', String(isActive));
      if (!isActive) continue;
      thumb.style.width = b.offsetWidth + 'px';
      thumb.style.transform = 'translateX(' + b.offsetLeft + 'px)';
      el.scrollTo({ left: b.offsetLeft - (el.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
    }
  };
  // The thumb survives a model change, so it glides to its new place.
  const thumb = el.querySelector('.seg-thumb') || document.createElement('span');
  thumb.className = 'seg-thumb' + (thumb.isConnected ? ' ready' : '');
  el.replaceChildren(...(efforts.length ? [thumb] : []));
  for (const eff of efforts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = eff;
    b.onclick = () => { onPick(eff); pick(eff); };
    el.appendChild(b);
  }
  pick(active);
  requestAnimationFrame(() => thumb.classList.add('ready'));
}

function updateThreadModelHeader(item) {
  const btn = document.getElementById('th-model-btn');
  const txt = document.getElementById('th-model-text');
  if (!btn || !txt) return;
  const hasCatalog = Boolean(MODEL_CATALOG[item.provider]);
  if (!hasCatalog || (!item.resumable && !item.modelLabel)) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = 'inline-flex';
  btn.disabled = !item.resumable;
  const label = item.modelLabel || 'Select model';
  if (txt.textContent === label) return;
  btn.dataset.thread = item.id;
  txt.textContent = label;
}

let selectedEditModel = '';
function renderModelSheet() {
  const cat = openItem && MODEL_CATALOG[openItem.provider];
  if (!cat) return;
  const current = openItem.model || cat.defaultModel;
  const models = [...cat.models];
  if (!models.some((m) => m.id === current)) {
    const label = String(openItem.modelLabel || '').split(' · ')[0] || current;
    models.unshift({ id: current, label, efforts: models[0].efforts });
  }
  selectedEditModel = current;
  const list = document.getElementById('edit-model');
  list.replaceChildren(...models.map((m) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'model-option';
    option.setAttribute('role', 'radio');
    option.setAttribute('aria-checked', String(m.id === current));
    option.innerHTML = '<span>' + esc(m.label) + '</span>' + CHECK_ICON;
    option.onclick = () => {
      selectedEditModel = m.id;
      for (const other of list.children) other.setAttribute('aria-checked', String(other === option));
      renderEfforts();
    };
    return option;
  }));
  selectedEditEffort = openItem.effort || cat.defaultEffort;
  const renderEfforts = () => {
    const { efforts } = models.find((m) => m.id === selectedEditModel) || models[0];
    if (!efforts.includes(selectedEditEffort)) {
      selectedEditEffort = efforts.includes(cat.defaultEffort) ? cat.defaultEffort : (efforts[0] || '');
    }
    renderEffortSeg('edit-effort-seg', efforts, selectedEditEffort, (v) => { selectedEditEffort = v; });
  };
  renderEfforts();
}

window.openModelModal = () => {
  if (!openItem || !openItem.resumable || !MODEL_CATALOG[openItem.provider]) return;
  renderModelSheet();
  if (openItem.draft) promptEl.blur();
  void refreshModelCatalog(renderModelSheet);
  document.getElementById('model-sheet').classList.add('open');
};

window.closeModelModal = () => document.getElementById('model-sheet').classList.remove('open');

window.applyThreadModel = async () => {
  if (!openItem) return;
  const model = selectedEditModel;
  const effort = selectedEditEffort;
  if (openItem.draft) {
    setDraftModel(openItem, model, effort);
    updateDraft();
    closeModelModal();
    return;
  }
  const btn = document.getElementById('apply-model-btn');
  btn.textContent = 'Switching...';
  btn.disabled = true;
  try {
    const r = await fetch('/api/threads/model', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tmuxName: openItem.tmuxName,
        provider: openItem.provider,
        sessionId: openItem.id,
        cwd: openItem.rawCwd,
        title: openItem.title,
        model,
        effort,
      }),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      alert(err.error || 'Could not switch model');
      return;
    }
    const res = await r.json();
    openItem.tmuxName = res.tmuxName || openItem.tmuxName;
    if (res.sessionId) openItem.id = res.sessionId;
    openItem.model = res.model || model;
    openItem.effort = res.effort || effort;
    openItem.modelLabel = res.modelLabel || (model + ' · ' + effort);
    pendingEcho = [];
    lastChatSig = '';
    lastChatBusy = false;
    updateThreadModelHeader(openItem);
    closeModelModal();
    if (viewMode === 'raw') {
      if (es) { es.close(); es = null; }
      ensureAndStreamRaw();
    } else if (chatSupported) {
      void pollThreadChat();
    }
  } finally {
    btn.textContent = 'Apply';
    btn.disabled = false;
  }
};

function providerQuotaSummary(providerId) {
  const providers = (lastUsageData && Array.isArray(lastUsageData.providers)) ? lastUsageData.providers : [];
  const p = providers.find((item) => item.id === providerId);
  if (!p) return { pct: null, cls: '', text: '', sub: '' };
  const wins = (p.windows || []).filter((w) => !(providerId === 'agy' && w.usedPercent === 0 && !w.resetsAt));
  if (!wins.length) {
    return { pct: 0, cls: 'ok', text: '100% left', sub: 'Ready' };
  }
  let primary = wins[0];
  if (providerId === 'agy') {
    primary = wins.reduce((best, cur) => (cur.usedPercent > best.usedPercent ? cur : best), wins[0]);
  }
  const rem = typeof primary.remainingPercent === 'number' ? primary.remainingPercent : Math.max(0, 100 - (primary.usedPercent || 0));
  const subParts = [];
  const resetInfo = fmtResetParts(primary.resetsAt);
  if (providerId === 'claude' && wins.length > 1) {
    subParts.push(resetInfo ? '5h (' + resetInfo.clock + ') · ' + wins[1].remainingPercent + '% wk' : '5h · ' + wins[1].remainingPercent + '% wk');
  } else if (providerId === 'codex' && p.bankedResets && p.bankedResets.available > 0) {
    if (resetInfo) subParts.push(resetInfo.stamp);
    subParts.push(p.bankedResets.available + ' banked');
  } else if (resetInfo) {
    subParts.push(resetInfo.rem + ' · ' + resetInfo.stamp);
  }
  return {
    pct: Math.min(100, Math.max(0, primary.usedPercent || 0)),
    cls: sevCls(primary.usedPercent || 0),
    text: rem + '% left',
    sub: subParts.join(' · '),
  };
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function syncPushButton() {
  const btn = document.getElementById('push-btn');
  if (!btn || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    if (btn) btn.style.opacity = '0.35';
    return;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    btn.classList.toggle('on', Boolean(sub));
  } catch {}
}

window.togglePush = async () => {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    alert('Add Agent Hub to your Home Screen first to enable notifications on iOS.');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: existing.endpoint }),
      });
      await existing.unsubscribe();
      await syncPushButton();
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return;
    const keyRes = await fetch('/api/push/vapid');
    const { publicKey } = await keyRes.json();
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sub.toJSON()),
    });
    await syncPushButton();
  } catch (err) {
    alert('Could not enable notifications: ' + (err && err.message ? err.message : String(err)));
  }
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'open-thread') openNotificationThread(event.data.url);
  });
  navigator.serviceWorker.register('/sw.js').then(() => syncPushButton()).catch(() => {});
}

async function openNotificationThread(href) {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin) return;
  const id = url.searchParams.get('open');
  const provider = url.searchParams.get('provider');
  if (!id) return;
  await fetchThreads(true);
  let target = threads.find((item) => item.id === id && (!provider || item.provider === provider));
  if (!target && ['claude', 'codex', 'agy'].includes(provider)) {
    const params = new URLSearchParams({ id, provider });
    try {
      const response = await fetch('/api/threads/chat?' + params);
      if (response.ok) {
        const chat = await response.json();
        if (chat.supported) target = { ...chat, id, provider, title: chat.title || 'Conversation', resumable: true };
      }
    } catch {}
  }
  if (!target) return;
  setTab('threads');
  const childId = url.searchParams.get('child');
  const child = target.children?.find((item) => item.id === childId);
  if (child) await openThread(child, [target], { unseen: 1 });
  else await openThread(target);
  if (location.search) history.replaceState(null, '', location.pathname);
}

(function syncVisualViewport() {
  const root = document.documentElement;
  let fullH = window.innerHeight;
  function apply() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    if (h > fullH) fullH = h;
    const kbOpen = fullH - h > 110;
    root.style.setProperty('--vvh', Math.round(h) + 'px');
    root.style.setProperty('--vvt', Math.round(top) + 'px');
    root.classList.toggle('kb-open', kbOpen);
    if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
      window.scrollTo(0, 0);
    }
  }
  apply();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', apply);
    window.visualViewport.addEventListener('scroll', apply);
  }
  window.addEventListener('resize', () => {
    fullH = Math.max(fullH, window.innerHeight);
    apply();
  });
  promptEl.addEventListener('focus', () => {
    setTimeout(() => { apply(); scrollToBottom(true); }, 60);
    setTimeout(() => { apply(); scrollToBottom(true); }, 280);
  });
  promptEl.addEventListener('blur', () => {
    setTimeout(apply, 80);
    setTimeout(apply, 280);
  });
})();

if (new URLSearchParams(location.search).has('open')) openNotificationThread(location.href);
else fetchThreads();
void reopenAppFromAddress();
fetchUsage(false);
setInterval(() => { if (!openItem && tab === 'threads' && !document.hidden) fetchThreads(false); }, 3000);
</script>
</body>
</html>`;
