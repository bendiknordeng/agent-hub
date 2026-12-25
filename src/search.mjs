import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { humanizeTitle, shortProject } from "./discovery.mjs";
import { DEFAULT_CWD, dataPath } from "./paths.mjs";

const INDEX = dataPath("search.sqlite");
const MAX_RESULTS = 40;
const SNIPPET = 150;
let worker = null;
let refreshedAt = 0;

export function refreshSearchIndex() {
  if (worker || Date.now() - refreshedAt < 10_000) return;
  worker = new Worker(new URL("./search-index.mjs", import.meta.url));
  worker.on("error", (err) => console.error(`[${new Date().toISOString()}] search index failed: ${err.message}`));
  worker.on("exit", () => {
    worker = null;
    refreshedAt = Date.now();
  });
}

/** Lower case without accents, one character for each in the original so positions still match. */
function fold(text) {
  return Array.from({ length: text.length }, (_, i) => {
    const char = text[i].normalize("NFD")[0].toLowerCase();
    return char.length === 1 ? char : text[i];
  }).join("");
}

/** Cuts the text around the first hit and marks the words, as [text, isHit] pairs. */
function highlight(text, words, length = Infinity) {
  let shown = text.replace(/[*`#]+/g, "").replace(/\s+/g, " ").trim();
  if (shown.length > length) {
    const folded = fold(shown);
    const first = Math.min(...words.map((word) => folded.indexOf(word)).filter((at) => at >= 0), shown.length);
    let from = first === shown.length ? 0 : Math.max(0, first - 36);
    if (from > 0) from = shown.indexOf(" ", from) + 1 || from;
    if (from > first) from = first;
    shown = (from > 0 ? "…" : "") + shown.slice(from, from + length) + (from + length < shown.length ? "…" : "");
  }
  const folded = fold(shown);
  const hit = new Array(shown.length).fill(false);
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) hit.fill(true, at, at + word.length);
  }
  const parts = [];
  for (let i = 0; i < shown.length; i += 1) {
    if (parts.length && parts.at(-1)[1] === hit[i]) parts.at(-1)[0] += shown[i];
    else parts.push([shown[i], hit[i]]);
  }
  return parts;
}

export function searchThreads(query) {
  const words = [...new Set(fold(String(query || "").slice(0, 200)).split(/\s+/).filter(Boolean))].slice(0, 8);
  if (!fs.existsSync(INDEX)) return { results: [], indexing: true };
  const db = new DatabaseSync(INDEX, { readOnly: true, timeout: 2000 });
  try {
    const indexing = !db.prepare("SELECT name FROM sqlite_master WHERE name = 'runs'").get() ||
      !db.prepare("SELECT 1 FROM runs").get();
    if (!words.length || !db.prepare("SELECT name FROM sqlite_master WHERE name = 'texts'").get()) return { results: [], indexing };

    // The text index only knows runs of three characters, so shorter words count in titles alone.
    const long = words.filter((word) => word.length >= 3);
    const find = db.prepare("SELECT m.id, m.thread FROM texts JOIN messages AS m ON m.id = texts.rowid WHERE texts MATCH ?");
    const hits = new Map();
    long.forEach((word, bit) => {
      for (const { id, thread } of find.all(`"${word.replaceAll('"', '""')}"`)) {
        if (!hits.has(thread)) hits.set(thread, new Map());
        const inThread = hits.get(thread);
        inThread.set(id, (inThread.get(id) || 0) | (1 << bit));
      }
    });

    const all = (1 << long.length) - 1;
    const found = [];
    const threads = db.prepare(`
      SELECT id, provider, sid, title, first_prompt, cwd, updated_ms FROM threads
      WHERE skip = 0 AND (title <> '' OR first_prompt <> '')
    `).all();
    for (const row of threads) {
      const title = humanizeTitle(row.title || row.first_prompt, "Conversation");
      const heading = fold(`${title} ${shortProject(row.cwd)}`);
      const inTitle = words.every((word) => heading.includes(word));
      const messages = hits.get(row.id);
      if (!inTitle && !messages) continue;
      let best = null;
      let bestMask = 0;
      let covered = long.reduce((mask, word, bit) => (heading.includes(word) ? mask | (1 << bit) : mask), 0);
      const count = (mask) => mask.toString(2).replaceAll("0", "").length;
      for (const [id, mask] of messages || []) {
        covered |= mask;
        if (!best || count(mask) >= count(bestMask)) [best, bestMask] = [id, mask];
      }
      if (!inTitle && covered !== all) continue;
      let rank = 2;
      if (inTitle) rank = 0;
      else if (bestMask === all) rank = 1;
      found.push({ row, title, best, rank });
    }
    found.sort((a, b) => a.rank - b.rank || b.row.updated_ms - a.row.updated_ms);

    const text = db.prepare("SELECT text FROM texts WHERE rowid = ?");
    const results = found.slice(0, MAX_RESULTS).map(({ row, title, best }) => ({
      id: row.sid,
      provider: row.provider,
      kind: "main",
      title,
      titleParts: highlight(title, words),
      snippet: best ? highlight(text.get(best)?.text || "", long, SNIPPET) : [],
      cwd: shortProject(row.cwd),
      rawCwd: row.cwd || DEFAULT_CWD,
      status: "idle",
      updatedAtMs: row.updated_ms,
      resumable: true,
      children: [],
    }));
    return { results, total: found.length, indexing };
  } finally {
    db.close();
  }
}
