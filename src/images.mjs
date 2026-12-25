import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataPath } from "./paths.mjs";

// Chat images are copied here, so they survive agents overwriting or deleting their screenshots, and the
// hub only serves files it put here itself.
const IMAGE_DIR = dataPath("images");
const UPLOAD_DIR = dataPath("uploads") + path.sep;
const KEEP_MS = 30 * 24 * 60 * 60_000;
const MAX_BYTES = 40 * 1024 * 1024;
const THUMB_MIN_BYTES = 120 * 1024;
const THUMB_MAX_EDGE = 900;
const THUMB_JOBS = 3;
const MAX_TEXT_IMAGES = 12;
const MIME = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const IMAGE_EXT = "(?:png|jpe?g|gif|webp)";
const TEXT_PATH_PATTERNS = [
  new RegExp(`\\]\\(<?([^)\\n>]+\\.${IMAGE_EXT})>?\\)`, "gi"),
  new RegExp("`([^`\\n]+\\." + IMAGE_EXT + ")`", "gi"),
  new RegExp(`^See image: (.+\\.${IMAGE_EXT})\\s*$`, "gim"),
  new RegExp(`(?:^|[\\s"'(:=])((?:file://|~)?/[^\\s"'\`()<>\\[\\]]+\\.${IMAGE_EXT})(?![\\w/])`, "gim"),
];

const ATTACHED_LINE = /^See image: (.+?)\s*$/gm;

const known = new Map();

export function pruneImages() {
  fs.mkdirSync(IMAGE_DIR, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(IMAGE_DIR)) {
    const file = path.join(IMAGE_DIR, name);
    try {
      if (Date.now() - fs.statSync(file).mtimeMs > KEEP_MS) fs.unlinkSync(file);
    } catch {
      // Already gone.
    }
  }
}

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function webpSize(b) {
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

/** Reads type and size from the bytes; the file name or declared type is not trusted. */
export function inspectImage(b) {
  if (b.length < 32) return null;
  let ext = null;
  let size = null;
  if (b.readUInt32BE(0) === 0x89504e47) {
    ext = "png";
    size = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    ext = "jpg";
    size = jpegSize(b);
  } else if (b.toString("latin1", 0, 4) === "GIF8") {
    ext = "gif";
    size = { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  } else if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    ext = "webp";
    size = webpSize(b);
  }
  return size?.w && size?.h ? { ext, ...size } : null;
}

function remember(key, name, load) {
  const id = crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
  let entry = known.get(id);
  if (!entry) {
    try {
      const saved = Object.keys(MIME).map((ext) => path.join(IMAGE_DIR, `${id}.${ext}`)).find((f) => fs.existsSync(f));
      const bytes = saved ? fs.readFileSync(saved) : load();
      const info = bytes && inspectImage(bytes);
      if (!info) return null;
      const file = saved || path.join(IMAGE_DIR, `${id}.${info.ext}`);
      if (!saved) fs.writeFileSync(file, bytes, { mode: 0o600 });
      entry = { file, ext: info.ext, w: info.w, h: info.h, bytes: bytes.length };
      known.set(id, entry);
    } catch {
      return null;
    }
  }
  return { id, w: entry.w, h: entry.h, name: name || "" };
}

export function inlineImage(key, data, name = "") {
  return remember(key, name, () => {
    const raw = String(data || "").replace(/^data:[^,]*,/, "");
    return raw.length * 0.75 > MAX_BYTES ? null : Buffer.from(raw, "base64");
  });
}

function localPath(raw, cwd) {
  let p = String(raw || "").trim();
  if (/^file:\/\//i.test(p)) {
    try {
      p = fileURLToPath(p);
    } catch {
      return null;
    }
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(p)) {
    return null;
  }
  if (p.startsWith("~/")) p = path.join(os.homedir(), p.slice(2));
  if (path.isAbsolute(p)) return p;
  return cwd ? path.resolve(cwd.replace(/^~/, os.homedir()), p) : null;
}

/**
 * With `key`, the picture belongs to one moment in the chat: a file rewritten after `atMs` is a different
 * picture and is left out. Without it, the current version of the file is shown.
 */
export function fileImage(raw, { key = "", atMs = 0, cwd = "" } = {}) {
  const file = localPath(raw, cwd);
  if (!file) return null;
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    // A deleted file may still have a copy here.
  }
  if (!key && !stat?.isFile()) return null;
  return remember(key || `file:${file}:${stat.mtimeMs}:${stat.size}`, path.basename(file), () => {
    if (!stat?.isFile() || stat.size > MAX_BYTES) return null;
    if (atMs && stat.mtimeMs > atMs + 60_000) return null;
    return fs.readFileSync(file);
  });
}

function textImages(text, cwd) {
  const paths = new Set();
  for (const pattern of TEXT_PATH_PATTERNS) {
    for (const m of String(text || "").matchAll(pattern)) paths.add(m[1]);
  }
  return [...paths].slice(0, MAX_TEXT_IMAGES).map((p) => fileImage(p, { cwd }));
}

/** Marks which file a picture was read from. */
export function fromFile(source, load) {
  return Object.assign(load, { source });
}

/** Readers collect `images` as functions, so only the messages actually shown are copied to disk. */
export function withImages(messages, cwd = "") {
  const attached = new Set();
  return messages.map(({ images = [], ...message }) => {
    const byId = new Map();
    const fromUser = message.role === "user";
    if (fromUser) for (const m of String(message.text || "").matchAll(ATTACHED_LINE)) attached.add(localPath(m[1], cwd));
    for (const load of images) {
      const source = load.source ? localPath(load.source, cwd) : "";
      if (fromUser) attached.add(source);
      // The agent opening a picture the user just sent would only repeat it.
      else if (source && (attached.has(source) || source.startsWith(UPLOAD_DIR))) continue;
      const image = load();
      if (image) byId.set(image.id, image);
    }
    for (const image of textImages(message.text, cwd)) if (image) byId.set(image.id, image);
    return byId.size ? { ...message, images: [...byId.values()] } : message;
  });
}

const thumbs = new Map();
const waiting = [];
let running = 0;

function runNextThumb() {
  while (running < THUMB_JOBS && waiting.length) {
    running += 1;
    waiting.shift()(() => {
      running -= 1;
      runNextThumb();
    });
  }
}

function thumbFile(id, entry) {
  if (entry.bytes < THUMB_MIN_BYTES || entry.ext === "gif" || process.platform !== "darwin") {
    return Promise.resolve(entry.file);
  }
  const out = path.join(IMAGE_DIR, `${id}.thumb.jpg`);
  if (!thumbs.has(id)) {
    const job = new Promise((resolve) => {
      if (fs.existsSync(out)) return resolve(out);
      const edge = String(Math.min(THUMB_MAX_EDGE, Math.max(entry.w, entry.h)));
      const temp = `${out}.${process.pid}.tmp`;
      waiting.push((done) => {
        const args = ["-Z", edge, "-s", "format", "jpeg", "-s", "formatOptions", "78", entry.file, "--out", temp];
        execFile("/usr/bin/sips", args, { timeout: 20_000 }, (err) => {
          let file = entry.file;
          try {
            if (!err) {
              fs.renameSync(temp, out);
              file = out;
            }
          } catch {
            // Fall back to the original.
          }
          resolve(file);
          done();
        });
      });
      runNextThumb();
    });
    thumbs.set(id, job);
  }
  return thumbs.get(id);
}

function entryById(id) {
  if (!known.has(id)) {
    const ext = Object.keys(MIME).find((e) => fs.existsSync(path.join(IMAGE_DIR, `${id}.${e}`)));
    if (!ext) return null;
    const file = path.join(IMAGE_DIR, `${id}.${ext}`);
    const bytes = fs.readFileSync(file);
    const info = inspectImage(bytes);
    if (!info) return null;
    known.set(id, { file, ext, w: info.w, h: info.h, bytes: bytes.length });
  }
  return known.get(id);
}

export async function serveImage(res, id, thumb) {
  const entry = entryById(id);
  const file = entry && (thumb ? await thumbFile(id, entry) : entry.file);
  if (!file || !fs.existsSync(file)) {
    res.writeHead(404, { "cache-control": "no-store" });
    res.end();
    return;
  }
  res.writeHead(200, {
    "content-type": MIME[path.extname(file).slice(1)],
    "content-length": fs.statSync(file).size,
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
  });
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}
