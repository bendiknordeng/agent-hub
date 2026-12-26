// A small script inside the app that tells Agent Hub which page is open, how its edges look, and takes a picture on request.
import fs from "node:fs";
import { createRequire } from "node:module";
import { Transform } from "node:stream";

const PAGE_PATH = "/__agent-hub/page.js";
const CAPTURE_PATH = "/__agent-hub/capture.js";
const HEAD_LIMIT = 64 * 1024;
const captureFile = createRequire(import.meta.url).resolve("html2canvas-pro").replace(/[^/]+$/, "html2canvas-pro.min.js");

const pageScript = ({ hubUrl, id }) => `(() => {
  const HUB = ${JSON.stringify(hubUrl)};
  document.currentScript.remove();
  // Inside another page the browser reports no safe areas, so the app's CSS reads these names instead.
  const edges = new CSSStyleSheet();
  const setEdges = (value) => edges.replaceSync(':root{' + ['top', 'right', 'bottom', 'left'].map((side) => '--hub-safe-' + side + ':' + value(side)).join(';') + '}');
  setEdges((side) => 'env(safe-area-inset-' + side + ', 0px)');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, edges];
  if (window.top === window) {
    // In the installed Agent Hub, the app on the whole screen has no way back.
    if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) location.replace(HUB + '/?app=' + ${JSON.stringify(id)});
    return;
  }
  let insets = {};
  try { insets = JSON.parse(window.name).agentHubInsets || {}; } catch {}
  let look = '';
  const fillsEdges = () => /viewport-fit\\s*=\\s*cover/.test(document.querySelector('meta[name="viewport"]')?.content || '');
  function topColor() {
    for (let node = document.elementFromPoint(innerWidth / 2, 1); node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color && color !== 'transparent' && !/(^rgba.*,|\\/)\\s*0(\\.0+)?\\)$/.test(color)) return color;
    }
    return '';
  }
  function reportLook(force) {
    if (!document.body) return;
    const cover = fillsEdges();
    const color = topColor();
    const next = JSON.stringify([cover, color, insets]);
    if (!force && next === look) return;
    look = next;
    // Agent Hub keeps the top free for an app that does not ask for the whole screen.
    setEdges((side) => (side === 'top' && !cover ? 0 : Number(insets[side]) || 0) + 'px');
    parent.postMessage({ agentHub: 'look', cover, color }, HUB);
  }
  setEdges((side) => (side === 'top' ? 0 : Number(insets[side]) || 0) + 'px');
  document.addEventListener('DOMContentLoaded', () => reportLook(true));
  setInterval(reportLook, 700);
  let library;
  const loadLibrary = () => (library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ${JSON.stringify(CAPTURE_PATH)};
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = () => { library = null; reject(new Error('Could not load the picture tool.')); };
    document.head.append(script);
  }));
  async function capture() {
    await loadLibrary();
    const canvas = await window.html2canvas(document.documentElement, {
      x: window.scrollX, y: window.scrollY, width: innerWidth, height: innerHeight,
      windowWidth: innerWidth, windowHeight: innerHeight,
      scale: Math.min(devicePixelRatio || 1, 2), useCORS: true, logging: false,
    });
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }
  addEventListener('message', async (event) => {
    if (event.origin !== HUB || event.source !== parent || !event.data?.agentHub) return;
    if (event.data.agentHub === 'insets') { insets = event.data.insets; return reportLook(true); }
    const answer = { agentHub: event.data.agentHub, id: event.data.id, path: location.pathname + location.search + location.hash, title: document.title };
    if (event.data.agentHub === 'capture') {
      try { answer.image = await capture(); } catch (error) { answer.error = String(error?.message || error); }
    }
    parent.postMessage(answer, HUB);
  });
  addEventListener('pointerdown', () => parent.postMessage({ agentHub: 'tap' }, HUB), { capture: true, passive: true });
  // A dev server sends thousands of files, and one that got lost leaves the page on its loading screen.
  addEventListener('load', () => setTimeout(() => {
    const lost = performance.getEntriesByType('resource').some((entry) => entry.responseStatus === 502 && entry.name.startsWith(location.origin));
    if (!lost || sessionStorage.getItem('agent-hub-reloaded')) return sessionStorage.removeItem('agent-hub-reloaded');
    sessionStorage.setItem('agent-hub-reloaded', '1');
    location.reload();
  }, 1500));
})();`;

/** Serves the script and the picture tool. Answers false for everything that belongs to the app. */
export function servePageScript(req, res, server) {
  const { pathname } = new URL(req.url, server.url);
  if (pathname !== PAGE_PATH && pathname !== CAPTURE_PATH) return false;
  res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": pathname === PAGE_PATH ? "no-store" : "max-age=86400" });
  if (pathname === PAGE_PATH) res.end(pageScript(server));
  else fs.createReadStream(captureFile).pipe(res);
  return true;
}

export const wantsPageScript = (req, answer) =>
  ["iframe", "document"].includes(req.headers["sec-fetch-dest"]) && /^text\/html/i.test(answer.headers["content-type"] || "") && !answer.headers["content-encoding"];

/** Puts the script first in the head, before the app's own scripts. */
export function addPageScript() {
  let held = Buffer.alloc(0);
  let done = false;
  return new Transform({
    transform(chunk, encoding, callback) {
      if (done) return callback(null, chunk);
      held = Buffer.concat([held, chunk]);
      const html = held.toString("latin1");
      const head = /<head(\s[^>]*)?>/i.exec(html);
      if (!head && held.length < HEAD_LIMIT) return callback();
      done = true;
      if (!head) return callback(null, held);
      const at = head.index + head[0].length;
      callback(null, Buffer.concat([held.subarray(0, at), Buffer.from(`<script src="${PAGE_PATH}"></script>`), held.subarray(at)]));
    },
    flush(callback) {
      callback(null, done ? null : held);
    },
  });
}

export const isStylesheet = (req) => /\.css$/.test(req.url.split("?")[0]);

/** Lets the app's CSS read the safe areas from the page script. Class names spell env\( and stay as they are. */
export function useHubEdges() {
  const chunks = [];
  return new Transform({
    transform(chunk, encoding, callback) {
      chunks.push(chunk);
      callback();
    },
    flush(callback) {
      const css = Buffer.concat(chunks).toString("latin1").replace(/env\(\s*safe-area-inset-(top|right|bottom|left)/g, "var(--hub-safe-$1");
      callback(null, Buffer.from(css, "latin1"));
    },
  });
}
