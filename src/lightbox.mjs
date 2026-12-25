// Chat thumbnails and the full-screen image viewer. String.raw keeps the browser code readable: no double escaping.
export const LIGHTBOX_CSS = String.raw`
.msg-images {
  display: flex;
  gap: 8px;
  max-width: 100%;
  margin-top: 8px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  border-radius: 14px;
}
.msg-images:first-child { margin-top: 0; }
.msg-images::-webkit-scrollbar { display: none; }
.msg-image {
  appearance: none;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 14px;
  overflow: hidden;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 0.5px var(--sep-strong);
  cursor: zoom-in;
  transition: transform 160ms ease-out;
}
.msg-image:active { transform: scale(0.97); }
.msg-image:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.msg-image.lb-source { visibility: hidden; }
.msg-image img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
.lb {
  position: fixed;
  inset: 0;
  z-index: 100;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  outline: none;
}
.lb[hidden] { display: none; }
.lb-bg { position: absolute; inset: 0; background: #000; opacity: 0; }
.lb-track { position: absolute; inset: 0; }
.lb-slide { position: absolute; top: 0; width: 100%; height: 100%; }
.lb-slide img {
  position: absolute;
  transform-origin: 0 0;
  -webkit-user-drag: none;
  -webkit-touch-callout: default;
}
.lb-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  padding: calc(env(safe-area-inset-top) + 8px) 12px 20px;
  background: linear-gradient(rgba(0, 0, 0, 0.6), transparent);
  opacity: 0;
  transition: opacity 180ms ease-out;
  pointer-events: none;
}
.lb.chrome .lb-bar { opacity: 1; }
.lb.chrome .lb-close { pointer-events: auto; }
.lb-close {
  appearance: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  padding: 0;
  background: transparent;
  color: #fff;
  cursor: pointer;
}
.lb-close svg { width: 22px; height: 22px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; }
.lb-title { min-width: 0; text-align: center; font-size: 13px; color: #fff; }
.lb-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lb-count { color: var(--text-2); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) {
  .msg-image { transition: none; }
}
`;

export const LIGHTBOX_HTML = `
<div class="lb" id="lightbox" role="dialog" aria-modal="true" aria-label="Image preview" tabindex="-1" hidden>
  <div class="lb-bg"></div>
  <div class="lb-track"></div>
  <div class="lb-bar">
    <button type="button" class="lb-close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="lb-title"><div class="lb-name"></div><div class="lb-count"></div></div>
  </div>
</div>
`;

export const LIGHTBOX_JS = String.raw`
function messageText(m) {
  const text = String(m.text || '');
  if (m.role !== 'user' || !m.images || !m.images.length) return text;
  return text
    .replace(/^See image: .+$/gm, '')
    .replace(/[ \t]*\[(?:Image #\d+|Bilde vedlagt)\]/g, '')
    .trim();
}

function messageImagesHtml(images, key) {
  if (!images || !images.length) return '';
  const single = images.length === 1;
  let html = '<div class="msg-images" data-strip="' + esc(key) + '">';
  for (const im of images) {
    // Long page captures and wide strips are cropped in the chat; the viewer shows the whole picture.
    const ratio = Math.min(2.6, Math.max(0.5, im.w / im.h));
    const height = single ? Math.min(300, 280 / ratio, Math.max(im.h, 44)) : 148;
    const width = Math.round(Math.max(44, height * ratio));
    html += '<button type="button" class="msg-image" data-image="' + im.id + '" data-w="' + im.w + '" data-h="' + im.h + '" data-name="' + esc(im.name) + '"' +
      ' aria-label="' + esc(im.name ? 'Open image ' + im.name : 'Open image') + '" style="width:' + width + 'px;height:' + Math.round(height) + 'px">' +
      '<img src="/api/images/' + im.id + '?thumb=1" alt="" decoding="async" draggable="false"></button>';
  }
  return html + '</div>';
}

// The chat is rebuilt as HTML on every change. Moving the loaded pictures over avoids a flash.
function setChatHtml(html) {
  const loaded = new Map();
  const scrolled = new Map();
  for (const strip of chatEl.querySelectorAll('.msg-images')) {
    if (strip.scrollLeft) scrolled.set(strip.dataset.strip, strip.scrollLeft);
  }
  for (const img of chatEl.querySelectorAll('.msg-image > img')) {
    const id = img.parentElement.dataset.image;
    if (!loaded.has(id)) loaded.set(id, []);
    loaded.get(id).push(img);
  }
  chatEl.innerHTML = html;
  for (const button of chatEl.querySelectorAll('.msg-image')) {
    const old = loaded.get(button.dataset.image)?.shift();
    if (old) button.replaceChild(old, button.firstElementChild);
  }
  for (const strip of chatEl.querySelectorAll('.msg-images')) {
    const left = scrolled.get(strip.dataset.strip);
    if (left) strip.scrollLeft = left;
  }
  lightbox.syncSource();
}

const lightbox = (() => {
  const root = document.getElementById('lightbox');
  const bg = root.querySelector('.lb-bg');
  const track = root.querySelector('.lb-track');
  const nameEl = root.querySelector('.lb-name');
  const countEl = root.querySelector('.lb-count');
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const GAP = 24;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ms = (n) => (reduced.matches ? 1 : n);

  let items = [];
  let slides = new Map();
  let index = 0;
  let isOpen = false;
  let closing = false;
  let W = 0;
  let H = 0;
  let zoom = { s: 1, x: 0, y: 0 };
  const pointers = new Map();
  let gesture = null;
  let lastTap = null;
  let tapTimer = null;

  const thumbUrl = (id) => '/api/images/' + id + '?thumb=1';
  const sourceEl = (id) => chatEl.querySelector('.msg-image[data-image="' + id + '"]');

  function fit(item) {
    const w = item.w;
    const h = item.h;
    const s = Math.min(W / w, H / h, 3);
    return { w: w * s, h: h * s, x: (W - w * s) / 2, y: (H - h * s) / 2 };
  }

  function buildSlide(i) {
    const item = items[i];
    const el = document.createElement('div');
    el.className = 'lb-slide';
    const img = new Image();
    img.alt = item.name || '';
    img.draggable = false;
    img.src = thumbUrl(item.id);
    el.appendChild(img);
    track.appendChild(el);
    const slide = { el, img, box: null };
    slides.set(i, slide);
    placeSlide(i);
    // Phone photos can be stored rotated; the browser knows the shown size, the file header does not.
    const adopt = () => {
      if (!img.naturalWidth || (img.naturalWidth > img.naturalHeight) === (item.w > item.h)) return;
      const w = item.w;
      item.w = item.h;
      item.h = w;
      placeSlide(i);
    };
    if (img.complete) adopt(); else img.addEventListener('load', adopt, { once: true });
    return slide;
  }

  function loadFull(i) {
    const slide = slides.get(i);
    if (!slide || slide.full) return;
    slide.full = true;
    const full = new Image();
    full.src = '/api/images/' + items[i].id;
    full.decode().then(() => { slide.img.src = full.src; }).catch(() => { slide.full = false; });
  }

  function placeSlide(i) {
    const slide = slides.get(i);
    const b = fit(items[i]);
    slide.box = b;
    slide.el.style.left = i * (W + GAP) + 'px';
    slide.img.style.cssText = 'left:' + b.x + 'px;top:' + b.y + 'px;width:' + b.w + 'px;height:' + b.h + 'px';
  }

  function syncSlides() {
    for (const [i, slide] of slides) {
      if (Math.abs(i - index) > 1) { slide.el.remove(); slides.delete(i); }
    }
    for (const i of [index, index + 1, index - 1]) {
      if (items[i] && !slides.has(i)) buildSlide(i);
    }
    nameEl.textContent = items[index].name || '';
    countEl.textContent = items.length > 1 ? (index + 1) + ' / ' + items.length : '';
  }

  function moveTrack(offset, animate) {
    track.style.transition = animate ? 'transform ' + ms(320) + 'ms ' + EASE : 'none';
    track.style.transform = 'translate3d(' + (-index * (W + GAP) + offset) + 'px,0,0)';
  }

  function applyZoom(animate) {
    const img = slides.get(index).img;
    img.style.transition = animate ? 'transform ' + ms(320) + 'ms ' + EASE : 'none';
    img.style.transform = 'translate(' + zoom.x + 'px,' + zoom.y + 'px) scale(' + zoom.s + ')';
  }

  function maxScale() {
    const item = items[index];
    return Math.max(4, (item.w / slides.get(index).box.w) * 1.5);
  }

  // Keeps the picture covering the screen, or centred in the direction where it is smaller than the screen.
  function clampZoom(z) {
    const b = slides.get(index).box;
    const s = Math.min(maxScale(), Math.max(1, z.s));
    const axis = (pos, start, size, view) => {
      const scaled = size * s;
      if (scaled <= view) return (view - scaled) / 2 - start;
      return Math.min(-start, Math.max(view - scaled - start, pos));
    };
    return { s, x: axis(z.x, b.x, b.w, W), y: axis(z.y, b.y, b.h, H) };
  }

  function zoomAt(s, px, py, from = zoom) {
    const b = slides.get(index).box;
    const k = s / from.s;
    return { s, x: px - b.x - (px - b.x - from.x) * k, y: py - b.y - (py - b.y - from.y) * k };
  }

  function resetZoom(animate) {
    zoom = { s: 1, x: 0, y: 0 };
    applyZoom(animate);
  }

  function markSource() {
    for (const el of chatEl.querySelectorAll('.lb-source')) el.classList.remove('lb-source');
    if (isOpen) sourceEl(items[index].id)?.classList.add('lb-source');
  }

  function go(next) {
    const target = Math.min(items.length - 1, Math.max(0, next));
    if (target !== index) {
      resetZoom(true);
      index = target;
      zoom = { s: 1, x: 0, y: 0 };
      syncSlides();
      loadFull(index);
      sourceEl(items[index].id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      markSource();
    }
    moveTrack(0, true);
  }

  // Start or end frame of the fly animation: the picture scaled and clipped to exactly cover its thumbnail.
  function thumbFrame(rect) {
    const b = slides.get(index).box;
    const s = Math.max(rect.width / b.w, rect.height / b.h);
    const side = (b.w - rect.width / s) / 2;
    const bottom = b.h - rect.height / s;
    return {
      transform: 'translate(' + (rect.left - side * s - b.x) + 'px,' + (rect.top - b.y) + 'px) scale(' + s + ')',
      clipPath: 'inset(0px ' + side + 'px ' + bottom + 'px ' + side + 'px round ' + 14 / s + 'px)',
    };
  }

  function visibleRect(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const c = chatEl.getBoundingClientRect();
    return r.width && r.bottom > c.top && r.top < c.bottom && r.right > 0 && r.left < W ? r : null;
  }

  function measure() {
    W = window.innerWidth;
    H = window.innerHeight;
  }

  function open(button) {
    if (isOpen) return;
    const seen = new Set();
    items = [];
    for (const el of chatEl.querySelectorAll('.msg-image')) {
      const d = el.dataset;
      if (seen.has(d.image)) continue;
      seen.add(d.image);
      items.push({ id: d.image, w: Number(d.w), h: Number(d.h), name: d.name });
    }
    index = Math.max(0, items.findIndex((item) => item.id === button.dataset.image));
    document.activeElement?.blur?.();
    root.hidden = false;
    measure();
    isOpen = true;
    closing = false;
    zoom = { s: 1, x: 0, y: 0 };
    syncSlides();
    moveTrack(0, false);
    const rect = button.getBoundingClientRect();
    markSource();
    root.classList.add('chrome');
    root.focus({ preventScroll: true });
    bg.style.opacity = '1';
    bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(240), easing: 'ease-out' });
    const opened = index;
    slides.get(index).img
      .animate([thumbFrame(rect), { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: ms(340), easing: EASE })
      .finished.then(() => loadFull(opened), () => {});
  }

  function close() {
    if (!isOpen || closing) return;
    closing = true;
    clearTimeout(tapTimer);
    root.classList.remove('chrome');
    const img = slides.get(index).img;
    const source = sourceEl(items[index].id);
    const rect = visibleRect(source);
    const from = { transform: getComputedStyle(img).transform, clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 };
    const to = rect
      ? { ...thumbFrame(rect), opacity: 1 }
      : { transform: 'translate(' + zoom.x + 'px,' + (zoom.y + 40) + 'px) scale(' + zoom.s + ')', clipPath: from.clipPath, opacity: 0 };
    const opts = { duration: ms(280), easing: EASE, fill: 'forwards' };
    bg.animate([{ opacity: getComputedStyle(bg).opacity }, { opacity: 0 }], opts);
    img.animate([from, to], opts).finished.catch(() => {}).then(() => {
      isOpen = false;
      markSource();
      root.hidden = true;
      for (const animation of bg.getAnimations()) animation.cancel();
      bg.style.opacity = '';
      track.replaceChildren();
      slides = new Map();
      pointers.clear();
      gesture = null;
      closing = false;
      source?.focus?.({ preventScroll: true });
    });
  }

  function startGesture() {
    const pts = [...pointers.values()];
    const img = slides.get(index).img;
    if (pts.length >= 2) {
      const [a, b] = pts;
      gesture = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, from: { ...zoom } };
      moveTrack(0, false);
      bg.style.opacity = '1';
    } else if (pts.length === 1) {
      const m = new DOMMatrixReadOnly(getComputedStyle(img).transform);
      if (zoom.s > 1) zoom = { s: m.a, x: m.e, y: m.f };
      gesture = { kind: zoom.s > 1.01 ? 'pan' : 'start', x: pts[0].x, y: pts[0].y, from: { ...zoom }, dx: 0, dy: 0, vx: 0, vy: 0, t: performance.now() };
    }
  }

  const rubber = (over, size) => (over * size * 0.55) / (size + Math.abs(over) * 0.55);

  function onMove(p) {
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      let s = g.from.s * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist);
      const max = maxScale();
      if (s < 1) s = 1 - (1 - s) * 0.45;
      if (s > max) s = max + (s - max) * 0.25;
      zoom = zoomAt(s, g.cx, g.cy, g.from);
      zoom.x += (a.x + b.x) / 2 - g.cx;
      zoom.y += (a.y + b.y) / 2 - g.cy;
      applyZoom(false);
      return;
    }
    const now = performance.now();
    const dx = p.x - g.x;
    const dy = p.y - g.y;
    const dt = Math.max(1, now - g.t);
    g.vx = 0.7 * ((dx - g.dx) / dt) + 0.3 * g.vx;
    g.vy = 0.7 * ((dy - g.dy) / dt) + 0.3 * g.vy;
    g.dx = dx;
    g.dy = dy;
    g.t = now;
    if (Math.hypot(dx, dy) > 8) g.moved = true;
    if (g.kind === 'start' && g.moved) g.kind = Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'dismiss';
    if (g.kind === 'pan' && g.moved) {
      const free = { s: g.from.s, x: g.from.x + dx, y: g.from.y + dy };
      const held = clampZoom(free);
      zoom = { s: free.s, x: held.x + rubber(free.x - held.x, W), y: held.y + rubber(free.y - held.y, H) };
      applyZoom(false);
    } else if (g.kind === 'swipe') {
      const atEdge = (index === 0 && dx > 0) || (index === items.length - 1 && dx < 0);
      moveTrack(atEdge ? rubber(dx, W) : dx, false);
    } else if (g.kind === 'dismiss') {
      const b = slides.get(index).box;
      const s = 1 - Math.min(0.3, Math.abs(dy) / H / 2);
      zoom = { s, x: dx + (p.x - dx - b.x) * (1 - s), y: dy + (p.y - dy - b.y) * (1 - s) };
      applyZoom(false);
      bg.style.opacity = String(Math.max(0.2, 1 - Math.abs(dy) / (H * 0.6)));
      root.classList.remove('chrome');
    }
  }

  function endGesture(p) {
    const g = gesture;
    gesture = null;
    if (!g) return;
    if (g.kind === 'pinch') {
      zoom = clampZoom(zoom.s > maxScale() ? zoomAt(maxScale(), g.cx, g.cy) : zoom);
      applyZoom(true);
      root.classList.toggle('chrome', zoom.s <= 1.01);
      if (pointers.size === 1) startGesture();
      return;
    }
    if (performance.now() - g.t > 80) { g.vx = 0; g.vy = 0; }
    if (g.kind === 'swipe') {
      const turn = Math.abs(g.dx) > W * 0.35 || (Math.abs(g.vx) > 0.35 && g.vx * g.dx > 0);
      go(turn ? index - Math.sign(g.dx) : index);
    } else if (g.kind === 'dismiss') {
      if (Math.abs(g.dy) > H * 0.14 || (Math.abs(g.vy) > 0.5 && g.vy * g.dy > 0)) { close(); return; }
      resetZoom(true);
      bg.style.opacity = '1';
      root.classList.add('chrome');
    } else if (g.kind === 'pan' && g.moved) {
      zoom = clampZoom({ s: zoom.s, x: zoom.x + g.vx * 180, y: zoom.y + g.vy * 180 });
      applyZoom(true);
    } else if (!g.moved) {
      tap(p);
    }
  }

  function tap(p) {
    const b = slides.get(index).box;
    const now = performance.now();
    if (lastTap && now - lastTap.t < 280 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
      clearTimeout(tapTimer);
      lastTap = null;
      const zoomIn = zoom.s <= 1.01;
      // Tall captures open to full width, so the text becomes readable at once.
      if (zoomIn) zoom = clampZoom(zoomAt(Math.min(maxScale(), Math.max(2.5, W / b.w)), p.x, p.y));
      else zoom = { s: 1, x: 0, y: 0 };
      applyZoom(true);
      root.classList.toggle('chrome', !zoomIn);
      return;
    }
    lastTap = { ...p, t: now };
    clearTimeout(tapTimer);
    const outside = zoom.s <= 1.01 && (p.x < b.x || p.x > b.x + b.w || p.y < b.y || p.y > b.y + b.h);
    tapTimer = setTimeout(() => {
      lastTap = null;
      if (!isOpen || closing) return;
      if (outside) close();
      else root.classList.toggle('chrome');
    }, 280);
  }

  root.addEventListener('pointerdown', (e) => {
    if (closing || e.button > 0 || e.target.closest('.lb-close')) return;
    root.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size <= 2) startGesture();
  });
  root.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || closing) return;
    p.x = e.clientX;
    p.y = e.clientY;
    onMove(p);
  });
  const release = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (closing) return;
    if (e.type === 'pointercancel' && gesture) { gesture.moved = true; gesture.vx = 0; gesture.vy = 0; }
    endGesture(p);
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (closing || gesture) return;
    if (e.ctrlKey || e.metaKey) {
      zoom = clampZoom(zoomAt(zoom.s * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY));
    } else if (zoom.s > 1.01) {
      zoom = clampZoom({ s: zoom.s, x: zoom.x - e.deltaX, y: zoom.y - e.deltaY });
    } else return;
    applyZoom(false);
  }, { passive: false });
  root.querySelector('.lb-close').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'ArrowLeft') go(index - 1);
    else if (e.key === 'Tab') root.querySelector('.lb-close').focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener('resize', () => {
    if (!isOpen || closing) return;
    measure();
    for (const i of slides.keys()) placeSlide(i);
    zoom = { s: 1, x: 0, y: 0 };
    moveTrack(0, false);
  });
  chatEl.addEventListener('click', (e) => {
    const button = e.target.closest('.msg-image');
    if (button) open(button);
  });

  return { syncSource: () => { if (isOpen) markSource(); } };
})();
`;
