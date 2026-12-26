// Keeps a text index of every saved thread, so search reaches further back than the thread list.
// Runs in a worker: the first pass reads several gigabytes of transcripts.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { delegatedSessionIds, unwrapPasted } from "./discovery.mjs";
import { DEFAULT_CWD, HOME, dataPath, ensureDataDir } from "./paths.mjs";

const VERSION = 2;
const CLAUDE_PROJECTS = path.join(HOME, ".claude/projects");
const CODEX_STATE = path.join(HOME, ".codex/state_5.sqlite");
const CODEX_HISTORY = path.join(HOME, ".codex/thread_history_1.sqlite");
const AGY_HOME = path.join(HOME, ".gemini/antigravity-cli");
const MAX_TEXT = 20_000;
const CHUNK = 4 * 1024 * 1024;

const INJECTED = /<(system-reminder|task-notification|teammate-message|agent-message|local-command-caveat|local-command-stdout|command-name|command-message|command-args)\b[^>]*>[\s\S]*?<\/\1>/g;
const NOT_WRITTEN_BY_USER =
  /^(?:<[a-z][a-z0-9_-]*[\s>]|# AGENTS\.md|Another Claude session sent a message|\[Subagent hand-back\]|\[Request interrupted by user|This session is being continued from a previous conversation\b)/i;

function openIndex() {
  ensureDataDir();
  const file = dataPath("search.sqlite");
  const open = () => {
    const db = new DatabaseSync(file, { timeout: 5000 });
    fs.chmodSync(file, 0o600);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    return db;
  };
  let db = open();
  const version = db.prepare("PRAGMA user_version").get().user_version;
  if (version !== VERSION && version !== 0) {
    db.close();
    for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(file + suffix, { force: true });
    db = open();
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS threads (
      id INTEGER PRIMARY KEY, provider TEXT NOT NULL, sid TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '', first_prompt TEXT NOT NULL DEFAULT '', cwd TEXT NOT NULL DEFAULT '',
      updated_ms INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, skip INTEGER NOT NULL DEFAULT 0,
      UNIQUE (provider, sid)
    );
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, thread INTEGER NOT NULL, role TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_by_thread ON messages(thread);
    CREATE VIRTUAL TABLE IF NOT EXISTS texts USING fts5(text, tokenize = 'trigram remove_diacritics 1');
    CREATE TABLE IF NOT EXISTS runs (finished_ms INTEGER NOT NULL);
    PRAGMA user_version = ${VERSION};
  `);
  return db;
}

const db = openIndex();
const sql = {
  thread: db.prepare("SELECT * FROM threads WHERE provider = ? AND sid = ?"),
  create: db.prepare("INSERT INTO threads (provider, sid) VALUES (?, ?)"),
  save: db.prepare("UPDATE threads SET title = ?, first_prompt = ?, cwd = ?, updated_ms = ?, position = ?, skip = ? WHERE id = ?"),
  message: db.prepare("INSERT INTO messages (thread, role) VALUES (?, ?)"),
  text: db.prepare("INSERT INTO texts (rowid, text) VALUES (?, ?)"),
  dropTexts: db.prepare("DELETE FROM texts WHERE rowid IN (SELECT id FROM messages WHERE thread = ?)"),
  dropMessages: db.prepare("DELETE FROM messages WHERE thread = ?"),
  dropThread: db.prepare("DELETE FROM threads WHERE id = ?"),
};

function transaction(run) {
  db.exec("BEGIN IMMEDIATE");
  try {
    run();
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function threadRow(provider, sid) {
  return sql.thread.get(provider, sid) || { id: Number(sql.create.run(provider, sid).lastInsertRowid), ...EMPTY };
}
const EMPTY = { title: "", first_prompt: "", cwd: "", updated_ms: 0, position: 0, skip: 0 };

function save(row) {
  sql.save.run(row.title, row.first_prompt, row.cwd, Math.round(row.updated_ms), row.position, row.skip, row.id);
}

function clear(row) {
  sql.dropTexts.run(row.id);
  sql.dropMessages.run(row.id);
}

function addMessage(row, role, raw) {
  let text = String(raw || "");
  if (role === "user") {
    text = unwrapPasted(text).replace(INJECTED, "").trim();
    if (NOT_WRITTEN_BY_USER.test(text)) return;
    if (text && !row.first_prompt && !text.startsWith("/")) row.first_prompt = text.slice(0, 400);
  }
  text = text.trim().slice(0, MAX_TEXT);
  if (!text) return;
  sql.text.run(sql.message.run(row.id, role).lastInsertRowid, text);
}

const textOf = (content) =>
  typeof content === "string"
    ? content
    : (Array.isArray(content) ? content : []).filter((part) => part?.type === "text").map((part) => part.text).join("\n\n");

/** Reads the complete lines after `from`, and returns where the next read starts. */
function readLines(file, from, onLine) {
  const fd = fs.openSync(file, "r");
  try {
    let position = from;
    let rest = Buffer.alloc(0);
    for (;;) {
      const chunk = Buffer.alloc(CHUNK);
      const read = fs.readSync(fd, chunk, 0, CHUNK, position + rest.length);
      if (!read) return position;
      const bytes = Buffer.concat([rest, chunk.subarray(0, read)]);
      let start = 0;
      for (let end = bytes.indexOf(10); end >= 0; end = bytes.indexOf(10, start)) {
        onLine(bytes.subarray(start, end));
        start = end + 1;
      }
      position += start;
      rest = bytes.subarray(start);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function indexTranscript(provider, sid, file, onEvent, defaults = {}) {
  const size = fs.statSync(file).size;
  const known = sql.thread.get(provider, sid);
  if (known && (known.position === size || known.skip)) return;
  transaction(() => {
    const row = { ...threadRow(provider, sid), ...defaults };
    if (size < row.position) {
      clear(row);
      Object.assign(row, EMPTY, defaults);
    }
    row.position = readLines(file, row.position, (line) => {
      if (!row.skip) onEvent(row, line);
    });
    if (row.skip) clear(row);
    save(row);
  });
}

function claudeEvent(row, line) {
  const isMessage = line.includes('"type":"user"') || line.includes('"type":"assistant"');
  if (!isMessage && !line.includes('"customTitle"') && !line.includes('"agentName"')) return;
  if (isMessage && !line.includes('"type":"text"') && line.includes('"type":"tool_')) return;
  let ev;
  try {
    ev = JSON.parse(line.toString("utf8"));
  } catch {
    return;
  }
  // Runs started by a script are not conversations; the thread list leaves them out too.
  if (ev.entrypoint === "sdk-cli") {
    row.skip = 1;
    return;
  }
  if (ev.type === "custom-title" && ev.customTitle) row.title = String(ev.customTitle).trim();
  else if (ev.type === "agent-name" && ev.agentName && !row.title) row.title = String(ev.agentName).trim();
  if (ev.type !== "user" && ev.type !== "assistant") return;
  if (ev.cwd && !row.cwd) row.cwd = ev.cwd;
  if (ev.isMeta || ev.isSidechain || ev.isCompactSummary || ev.isVisibleInTranscriptOnly) return;
  if (ev.type === "user" && ev.origin?.kind && ev.origin.kind !== "human") return;
  const text = textOf(ev.message?.content);
  if (!text.trim()) return;
  row.updated_ms = Date.parse(ev.timestamp || "") || row.updated_ms;
  addMessage(row, ev.type, text);
}

function indexClaude() {
  const seen = new Set();
  if (!fs.existsSync(CLAUDE_PROJECTS)) return seen;
  for (const dir of fs.readdirSync(CLAUDE_PROJECTS, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const name of fs.readdirSync(path.join(CLAUDE_PROJECTS, dir.name))) {
      const sid = name.match(/^([0-9a-f-]{36})\.jsonl$/)?.[1];
      if (!sid || seen.has(sid)) continue;
      seen.add(sid);
      indexTranscript("claude", sid, path.join(CLAUDE_PROJECTS, dir.name, name), claudeEvent);
    }
  }
  return seen;
}

function readOnly(file, read) {
  const source = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  try {
    return read(source);
  } finally {
    source.close();
  }
}

function indexCodex(delegated) {
  const seen = new Set();
  if (!fs.existsSync(CODEX_STATE)) return seen;
  const threads = readOnly(CODEX_STATE, (state) => state.prepare(`
    SELECT id, name, title, first_user_message, cwd, updated_at_ms FROM threads
    WHERE archived = 0 AND source IN ('cli', 'vscode') AND COALESCE(thread_source, 'user') = 'user'
      AND (first_user_message <> '' OR name <> '')
  `).all()).filter((thread) => !delegated.has(thread.id));
  const indexThreads = (items) => {
    for (const thread of threads) {
      seen.add(thread.id);
      const title = thread.name || thread.title || thread.first_user_message || "";
      const known = sql.thread.get("codex", thread.id);
      if (known?.updated_ms === thread.updated_at_ms && known.title === title) continue;
      transaction(() => {
        const row = threadRow("codex", thread.id);
        const fresh = items ? items.all(thread.id, row.position) : [];
        for (const item of fresh) {
          const { text, content } = JSON.parse(item.item_json);
          if (item.item_type === "userMessage") addMessage(row, "user", (content || []).map((part) => part.text || "").join("\n"));
          else addMessage(row, "assistant", text);
          row.position = item.rollout_ordinal;
        }
        save({ ...row, title, cwd: thread.cwd || "", updated_ms: thread.updated_at_ms || 0 });
      });
    }
  };
  if (!fs.existsSync(CODEX_HISTORY)) indexThreads(null);
  else readOnly(CODEX_HISTORY, (history) => indexThreads(history.prepare(`
    SELECT rollout_ordinal, item_type, item_json FROM thread_items
    WHERE thread_id = ? AND rollout_ordinal > ? AND item_type IN ('userMessage', 'agentMessage')
    ORDER BY rollout_ordinal
  `)));
  return seen;
}

function agyEvent(row, line) {
  if (!line.includes('"USER_INPUT"') && !line.includes('"PLANNER_RESPONSE"')) return;
  let ev;
  try {
    ev = JSON.parse(line.toString("utf8"));
  } catch {
    return;
  }
  const raw = typeof ev.content === "string" ? ev.content : "";
  row.updated_ms = Date.parse(ev.created_at || "") || row.updated_ms;
  if (ev.type === "USER_INPUT" && ev.source === "USER_EXPLICIT") {
    addMessage(row, "user", raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/)?.[1] ?? raw);
  } else if (ev.type === "PLANNER_RESPONSE") {
    addMessage(row, "assistant", raw);
  }
}

function agyFolder(uris) {
  try {
    const [uri] = JSON.parse(uris || "[]");
    if (String(uri).startsWith("file://")) return decodeURIComponent(uri.slice("file://".length));
  } catch {
    // Fall back to the default folder.
  }
  return DEFAULT_CWD;
}

function indexAgy(delegated) {
  const seen = new Set();
  const summaries = path.join(AGY_HOME, "conversation_summaries.db");
  if (!fs.existsSync(summaries)) return seen;
  const rows = readOnly(summaries, (source) => source.prepare(`
    SELECT conversation_id AS id, title, preview, workspace_uris FROM conversation_summaries
    WHERE step_count > 0 AND COALESCE(parent_conversation_id, '') = ''
  `).all());
  for (const { id, title, preview, workspace_uris: uris } of rows) {
    const file = path.join(AGY_HOME, "brain", id, ".system_generated/logs/transcript.jsonl");
    if (delegated.has(id) || !fs.existsSync(file)) continue;
    seen.add(id);
    indexTranscript("agy", id, file, agyEvent, { title: String(title || preview || "").trim(), cwd: agyFolder(uris) });
  }
  return seen;
}

/** A deleted thread must not stay searchable. */
function forgetMissing(provider, seen) {
  for (const row of db.prepare("SELECT id, sid FROM threads WHERE provider = ?").all(provider)) {
    if (seen.has(row.sid)) continue;
    transaction(() => {
      clear(row);
      sql.dropThread.run(row.id);
    });
  }
}

const delegated = delegatedSessionIds();
for (const [provider, index] of [["codex", indexCodex], ["agy", indexAgy], ["claude", indexClaude]]) {
  try {
    forgetMissing(provider, index(delegated));
  } catch (err) {
    console.error(`[${new Date().toISOString()}] search index for ${provider} failed: ${err.message}`);
  }
}
transaction(() => {
  db.exec("DELETE FROM runs");
  db.prepare("INSERT INTO runs VALUES (?)").run(Date.now());
});
db.close();
