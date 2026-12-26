import { execFile, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import {
  discoverAllMacSessions,
  findClaudeSessionByPrefix,
  findClaudeTranscript,
  findSessionIdsByTmuxPanes,
  formatModelAndEffort,
  humanizeTitle,
  readCodexActivity,
  readCodexChat,
  readThreadTitle,
  readUnifiedChat,
  shortProject,
} from "./discovery.mjs";
import { enrichThread } from "./enrichment.mjs";
import { currentClaudeSessionId } from "./handoff.mjs";
import {
  adoptThread, changeOutbox, dropThread, enqueue, outboxContinues, outboxCount, outboxView, pauseThread, rekeyThread, startOutbox,
} from "./outbox.mjs";
import { pruneImages, serveImage, withImages } from "./images.mjs";
import { getModelCatalog, preferRecordedModel, refreshAgyModels } from "./models.mjs";
import {
  DEFAULT_CWD,
  HOME,
  AGY_BIN,
  ASSETS_DIR,
  CAFFEINATE_BIN,
  CLAUDE_BIN,
  CODEX_BIN,
  DATA_DIR,
  DELEGATED_RUNS_DIR,
  PORT,
  TAILSCALE_BIN,
  dataPath,
  ensureDataDir,
} from "./paths.mjs";
import {
  addSubscription,
  getVapidPublicKey,
  removeSubscription,
  startCompletionWatcher,
  subscriptionCount,
} from "./push.mjs";
import { recordOpenSessions } from "./open-sessions.mjs";
import { appThread, findApp, markApps, openApp, publicView } from "./apps.mjs";
import { lastMacInputMs } from "./presence.mjs";
import { refreshSearchIndex, searchThreads } from "./search.mjs";
import { liveHolders } from "./sessions.mjs";
import { acknowledgeThreads, readAt } from "./thread-activity.mjs";
import {
  capturePane,
  createSession,
  extractInteractivePromptFromPane,
  extractLiveStateFromPane,
  extractQueuedFromPane,
  extractStreamingFromPane,
  inspectLivePane,
  getSessionMeta,
  killSession,
  listPanePids,
  listPresets,
  listSessions,
  resizeSession,
  respondToInteractivePrompt,
  restartFreshSession,
  resumeExternalSession,
  sendKey,
  sendQueuedImmediately,
  sendText,
} from "./tmux.mjs";
import { stopWhisperServer, transcribeAudioBuffer, transcribeAudioDataUrl, warmWhisperServer } from "./transcribe.mjs";
import { HTML, MANIFEST, SERVICE_WORKER } from "./ui.mjs";
import { collectAllUsage } from "./usage.mjs";

const TOKEN_PATH = dataPath(".token");
const QUEUE_PATH = dataPath("queue-state.json");
const HIDDEN_PATH = dataPath("hidden-threads.json");
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const AGENT_PROVIDERS = new Set(["claude", "codex", "agy"]);
const runAgentCommand = promisify(execFile);

/** Hidden thread keys, each with the time it was hidden. */
function readHiddenThreads() {
  try {
    const saved = JSON.parse(fs.readFileSync(HIDDEN_PATH, "utf8"));
    // Older files list only the keys.
    if (Array.isArray(saved)) return new Map(saved.map((key) => [key, fs.statSync(HIDDEN_PATH).mtimeMs]));
    return new Map(Object.entries(saved));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return new Map();
  }
}

function writeHiddenThreads(hidden) {
  ensureDataDir();
  const temp = `${HIDDEN_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(hidden)), { mode: 0o600 });
  fs.renameSync(temp, HIDDEN_PATH);
}

/** A hidden thread returns to the list when it is started again. */
function showRestartedThreads(threads, hidden, tmuxByName) {
  let changed = false;
  for (const thread of threads) {
    const startedMs = tmuxByName.get(thread.tmuxName)?.createdMs || 0;
    for (const key of threadKeys(thread)) {
      if (startedMs > hidden.get(key)) changed = hidden.delete(key);
    }
  }
  if (changed) writeHiddenThreads(hidden);
}

function threadKeys(thread) {
  const ids = [thread.id];
  if (thread.tmuxName) ids.push(`tmux:${thread.tmuxName}`);
  return [...new Set(ids)].map((id) => `${thread.provider}:${id}`);
}

async function changeThread({ action, provider, sessionId, tmuxName, confirmed }) {
  if (!AGENT_PROVIDERS.has(provider) || typeof sessionId !== "string") {
    throw new Error("Invalid thread.");
  }
  let thread = buildUnifiedThreads({ force: true }).find(
    (item) =>
      item.provider === provider &&
      (item.id === sessionId || (sessionId === `tmux:${tmuxName}` && item.tmuxName === tmuxName)),
  );
  // Search also opens threads that are too old for the list.
  if (!thread && UUID.test(sessionId) && hasSavedConversation({ provider, sessionId })) {
    thread = { provider, id: sessionId, status: "idle", tmuxName: null };
  }
  if (!thread) throw new Error("Thread not found. Refresh the thread list and try again.");

  if (action === "hide" || action === "show") {
    const hidden = readHiddenThreads();
    for (const key of threadKeys(thread)) {
      if (action === "hide") hidden.set(key, Date.now());
      else hidden.delete(key);
    }
    writeHiddenThreads(hidden);
    return;
  }
  if (action === "close") {
    if (!thread.tmuxName && !thread.bgJob) throw new Error("This thread has no active session that Agent Hub can close.");
    if (thread.tmuxName) {
      const panes = listPanePids().get(thread.tmuxName) || [];
      if (panes.length !== 1) {
        throw new Error("Close this session from your terminal — it has multiple panes or windows.");
      }
      killSession(thread.tmuxName);
    }
    // A Claude background session keeps running after its tmux window is gone.
    if (thread.bgJob) {
      try {
        await runAgentCommand(CLAUDE_BIN, ["stop", thread.bgJob], { timeout: 20_000, cwd: DATA_DIR });
      } catch (err) {
        throw new Error(err.stderr?.trim().split("\n").at(-1) || "Claude could not stop this background session.");
      }
    }
    return;
  }

  if (action !== "delete" || confirmed !== true) throw new Error("Please confirm thread deletion.");
  if (!UUID.test(thread.id)) throw new Error("This thread has no saved local history.");
  if (thread.tmuxName || thread.status === "active" || liveHolders(provider, thread.id).length) {
    throw new Error("Close the session before deleting it.");
  }

  if (provider === "claude") {
    const file = findClaudeTranscript(thread.rawCwd, thread.id);
    if (!file) throw new Error("Local Claude transcript file not found.");
    const trash = dataPath("trash");
    fs.mkdirSync(trash, { recursive: true, mode: 0o700 });
    fs.renameSync(file, path.join(trash, `${thread.id}-${Date.now()}.jsonl`));
    return;
  }

  const command = provider === "codex" ? CODEX_BIN : AGY_BIN;
  const args = provider === "codex" ? ["delete", "--force", thread.id] : ["conversations", "clean", "--yes", thread.id];
  try {
    await runAgentCommand(command, args, { timeout: 20_000, cwd: DATA_DIR });
  } catch (err) {
    throw new Error(err.stderr?.trim().split("\n").at(-1) || "The provider could not delete this thread.");
  }
}

function readHubQueues() {
  try {
    return JSON.parse(fs.readFileSync(QUEUE_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeHubQueues(data) {
  try {
    ensureDataDir();
    fs.writeFileSync(QUEUE_PATH, JSON.stringify(data, null, 2));
  } catch {
    // Ignore write failure.
  }
}

function normalizeQueueText(s) {
  return String(s || "")
    .replace(/\s+/g, " ")
    .replace(/(?:\.{3}|…)\s*$/, "")
    .trim()
    .toLowerCase();
}

function queueTextsMatch(a, b) {
  const na = normalizeQueueText(a);
  const nb = normalizeQueueText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 12 && longer.includes(shorter)) return true;
  return false;
}

function queueKeyFor({ sessionId, tmuxName }) {
  if (sessionId?.startsWith("tmux:")) return tmuxName || sessionId.slice("tmux:".length);
  return String(sessionId || tmuxName || "").trim();
}

function recordHubQueued({ sessionId, tmuxName, text, state = "sending" }) {
  const clean = String(text || "").trim();
  const key = queueKeyFor({ sessionId, tmuxName });
  if (!clean || !key) return;
  const all = readHubQueues();
  const list = Array.isArray(all[key]) ? all[key] : [];
  list.push({
    id: crypto.randomBytes(4).toString("hex"),
    text: clean,
    sentAtMs: Date.now(),
    source: "hub",
    state: state === "queued" ? "queued" : "sending",
  });
  all[key] = list.slice(-20);
  writeHubQueues(all);
}

function clearHubQueued({ sessionId, tmuxName }) {
  const keys = Array.from(new Set([sessionId, queueKeyFor({ sessionId, tmuxName }), tmuxName].filter(Boolean)));
  if (!keys.length) return;
  const all = readHubQueues();
  let changed = false;
  for (const key of keys) {
    if (key in all) {
      delete all[key];
      changed = true;
    }
  }
  if (changed) writeHubQueues(all);
}

function hasSavedConversation({ provider, sessionId, cwd }) {
  const sid = String(sessionId || "").trim();
  if (!sid || sid.startsWith("tmux:")) return false;
  if (provider === "claude") return Boolean(findClaudeTranscript(cwd, sid));
  if (provider === "codex") return Boolean(readCodexChat(sid, 1).supported);
  if (provider === "agy") return Boolean(readUnifiedChat({ provider: "agy", sessionId: sid, cwd, maxMessages: 1 }).supported);
  return false;
}

let chatMacCache = { at: 0, list: [] };

function getCachedMacSessions() {
  const now = Date.now();
  if (now - chatMacCache.at < 1800 && chatMacCache.list.length > 0) {
    return chatMacCache.list;
  }
  const list = discoverAllMacSessions();
  chatMacCache = { at: now, list };
  return list;
}

function normalizeStreamCompare(text) {
  return String(text || "")
    .replace(/[*_`~#>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function dedupeStreamingText(rawStreaming, messages) {
  const clean = String(rawStreaming || "").trim();
  if (!clean) return "";
  const recentAssistantTexts = (messages || [])
    .slice(-6)
    .filter((m) => m.role === "assistant" && m.text)
    .map((m) => m.text);
  if (!recentAssistantTexts.length) return clean;
  const normKnown = normalizeStreamCompare(recentAssistantTexts.join("\n\n"));
  if (!normKnown) return clean;

  const paragraphs = clean.split(/\n{2,}/);
  const kept = [];
  for (const para of paragraphs) {
    const normPara = normalizeStreamCompare(para);
    if (!normPara) continue;
    if (kept.length === 0 && (normKnown === normPara || normKnown.includes(normPara))) {
      continue;
    }
    kept.push(para);
  }
  const result = kept.join("\n\n").trim();
  const normResult = normalizeStreamCompare(result);
  if (normResult.length < 3) return "";
  if (normKnown.endsWith(normResult.slice(-80))) return "";
  return result;
}

function resolveLiveTmuxName({ provider, sessionId, tmuxName }) {
  const sessions = listSessions();
  const names = new Set(sessions.map((s) => s.name));
  const codexWithId = provider === "codex" && UUID.test(sessionId || "");
  if (tmuxName && names.has(tmuxName) && !codexWithId) return tmuxName;
  if (!sessionId) return null;
  const liveByTmux = findSessionIdsByTmuxPanes(listPanePids());
  for (const [name, live] of liveByTmux.entries()) {
    if (live?.sessionId === sessionId && names.has(name)) return name;
  }
  for (const s of sessions) {
    if (liveByTmux.has(s.name)) continue;
    const meta = getSessionMeta(s.name);
    if (meta?.sessionId === sessionId) return s.name;
  }
  if (provider && provider !== "codex") {
    const prefix = `${provider}-${String(sessionId).slice(0, 6).toLowerCase()}`;
    if (names.has(prefix)) return prefix;
  }
  return null;
}

function describeRunEvent(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  const item = event.item ?? event.msg ?? event;
  const type = String(item.type ?? event.type ?? event.event ?? "");
  if (type === "result" && event.result && typeof event.result === "object") return event.result.response || null;
  if (/agent_message|assistant|message/.test(type) && (item.text || item.content || item.message)) {
    return String(item.text ?? item.content ?? item.message);
  }
  if (/command/.test(type) && item.command) return `$ ${Array.isArray(item.command) ? item.command.join(" ") : item.command}`;
  if (typeof event.response === "string") return event.response;
  return null;
}

function readDelegatedRunChat(runId, provider) {
  const file = path.join(DELEGATED_RUNS_DIR, `${runId}.json`);
  if (!fs.existsSync(file)) return { supported: false, messages: [] };
  const run = JSON.parse(fs.readFileSync(file, "utf8"));
  const messages = [{ role: "user", text: String(run.prompt || "").slice(0, 4000), tools: [] }];
  const logFile = path.join(DELEGATED_RUNS_DIR, `${runId}.log`);
  const steps = [];
  if (fs.existsSync(logFile)) {
    for (const line of fs.readFileSync(logFile, "utf8").split("\n")) {
      const shown = describeRunEvent(line);
      if (shown) steps.push(shown);
    }
  }
  const running = run.status === "running";
  const answer = running ? steps.filter((s) => !s.startsWith("$ ")).at(-1) || "" : String(run.output || run.error || "");
  const tools = steps.filter((s) => s.startsWith("$ ")).slice(-12);
  messages.push({ role: "assistant", text: answer || (running ? "Working …" : "No response."), tools });
  const fmtM = formatModelAndEffort(provider, run.model, run.effort);
  return {
    supported: true,
    provider,
    model: fmtM.model || run.model || null,
    effort: fmtM.effort || run.effort || null,
    modelLabel: fmtM.label || "",
    updatedAtMs: Date.parse(run.finishedAt || run.startedAt) || Date.now(),
    busy: running,
    messages,
    queued: [],
    children: [],
    readOnly: true,
  };
}

function buildThreadQueue({ provider, sessionId, tmuxName, chat, isBusy = false }) {
  const liveTmux = resolveLiveTmuxName({ provider, sessionId, tmuxName });
  const cliQueue = Array.isArray(chat.queued) ? chat.queued : [];
  const paneQueue = liveTmux ? extractQueuedFromPane(provider, liveTmux) : [];

  const allHub = readHubQueues();
  const keys = Array.from(new Set([sessionId, liveTmux, tmuxName].filter(Boolean)));
  const recentUsers = (chat.messages || [])
    .filter((m) => m.role === "user" && m.text)
    .slice(-8)
    .map((m) => m.text);

  const now = Date.now();
  const hubItems = [];
  let hubChanged = false;
  const idleLimitMs = chat.pendingSession ? 25_000 : 12_000;
  for (const key of keys) {
    const raw = Array.isArray(allHub[key]) ? allHub[key] : [];
    if (!raw.length) continue;
    const kept = [];
    for (const item of raw) {
      const ageMs = now - (item.sentAtMs || 0);
      const alreadyInTranscript = recentUsers.some((u) => queueTextsMatch(item.text, u));
      const turnStartedAfterSend =
        item.state !== "queued" &&
        paneQueue.length === 0 &&
        cliQueue.length === 0 &&
        Number.isFinite(chat.turnStartedAtMs) &&
        chat.turnStartedAtMs >= (item.sentAtMs || 0) - 1500;
      const staleIdle = !isBusy && !chat.busy && paneQueue.length === 0 && cliQueue.length === 0 && ageMs > idleLimitMs;
      if (alreadyInTranscript || turnStartedAfterSend || ageMs > 15 * 60_000 || staleIdle) {
        hubChanged = true;
        continue;
      }
      kept.push(item);
      hubItems.push(item);
    }
    if (kept.length !== raw.length) {
      if (kept.length) allHub[key] = kept;
      else delete allHub[key];
    }
  }
  if (hubChanged) writeHubQueues(allHub);

  const merged = [];
  const usedHubIds = new Set();

  const paneSendingNow = paneQueue.some((p) => p.sendingNow);
  for (const c of cliQueue) {
    const matchedHub = hubItems.find((h) => !usedHubIds.has(h.id) && queueTextsMatch(c.text, h.text));
    if (matchedHub) usedHubIds.add(matchedHub.id);
    merged.push({
      text: c.text,
      atMs: c.atMs || Date.now(),
      source: "cli",
      state: "queued",
      truncated: false,
      canSendNow: Boolean(c.canSendNow) && !paneSendingNow,
      sendingNow: paneSendingNow,
    });
  }

  for (const p of paneQueue) {
    if (merged.some((m) => queueTextsMatch(m.text, p.text))) continue;
    const matchedHub = hubItems.find((h) => !usedHubIds.has(h.id) && queueTextsMatch(p.text, h.text));
    if (matchedHub) {
      usedHubIds.add(matchedHub.id);
      merged.push({
        text: matchedHub.text,
        atMs: matchedHub.sentAtMs,
        source: "hub",
        state: "queued",
        truncated: false,
        canSendNow: Boolean(p.canSendNow) && !p.sendingNow,
        sendingNow: Boolean(p.sendingNow),
      });
    } else {
      merged.push({
        text: p.text,
        atMs: Date.now(),
        source: "pane",
        state: "queued",
        truncated: Boolean(p.truncated),
        canSendNow: Boolean(p.canSendNow) && !p.sendingNow,
        sendingNow: Boolean(p.sendingNow),
      });
    }
  }

  for (const h of hubItems) {
    if (usedHubIds.has(h.id)) continue;
    if (merged.some((m) => queueTextsMatch(m.text, h.text))) continue;
    const state = h.state === "queued" ? "queued" : "sending";
    merged.push({
      text: h.text,
      atMs: h.sentAtMs,
      source: "hub",
      state,
      truncated: false,
      canSendNow: state === "queued" && (provider === "agy" || provider === "claude") && Boolean(isBusy || chat.busy),
      sendingNow: false,
    });
  }

  const queuedOnly = merged.filter((m) => m.state === "queued");
  if (queuedOnly.length === 0) {
    clearSendingNow(keys);
  } else {
    const activeSendNow = getSendingNow(keys);
    if (activeSendNow) {
      let matchedAny = false;
      for (const item of queuedOnly) {
        const matches =
          activeSendNow.texts.length === 0 ||
          activeSendNow.texts.some((t) => queueTextsMatch(item.text, t));
        if (matches) {
          item.sendingNow = true;
          item.canSendNow = false;
          matchedAny = true;
        }
      }
      if (!matchedAny) clearSendingNow(keys);
    }
  }

  return { tmuxName: liveTmux || tmuxName || null, queued: merged };
}

const sendingNowByKey = new Map();

function markSendingNow(keys, texts = []) {
  const entry = {
    atMs: Date.now(),
    texts: Array.isArray(texts) ? texts.map((t) => String(t || "").trim()).filter(Boolean) : [],
  };
  for (const k of keys) {
    if (k) sendingNowByKey.set(String(k), entry);
  }
}

function getSendingNow(keys) {
  const now = Date.now();
  for (const k of keys) {
    if (!k) continue;
    const entry = sendingNowByKey.get(String(k));
    if (!entry) continue;
    if (now - entry.atMs > 90_000) {
      sendingNowByKey.delete(String(k));
      continue;
    }
    return entry;
  }
  return null;
}

function clearSendingNow(keys) {
  for (const k of keys) {
    if (k) sendingNowByKey.delete(String(k));
  }
}

export function ensureToken() {
  if (fs.existsSync(TOKEN_PATH)) {
    const existing = fs.readFileSync(TOKEN_PATH, "utf8").trim();
    if (existing.length >= 32) return existing;
  }
  const token = crypto.randomBytes(32).toString("hex");
  ensureDataDir();
  fs.writeFileSync(TOKEN_PATH, `${token}\n`, { mode: 0o600 });
  fs.chmodSync(TOKEN_PATH, 0o600);
  return token;
}

const TOKEN = ensureToken();

let allowedTsLogin = null;
let lastTsLoginAttemptMs = 0;

function detectAllowedTailscaleLogin() {
  try {
    const raw = execFileSync(TAILSCALE_BIN, ["status", "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3000,
      env: { ...process.env, TAILSCALE_BE_CLI: "1" },
    });
    const data = JSON.parse(raw);
    const selfUid = data.Self?.UserID;
    const user = selfUid && data.User ? data.User[String(selfUid)] : null;
    return user?.LoginName ? String(user.LoginName).toLowerCase() : null;
  } catch (err) {
    console.error(`[${new Date().toISOString()}] failed to detect Tailscale login: ${err.stderr?.trim() || err.message}`);
    return null;
  }
}

function getAllowedTailscaleLogin() {
  if (allowedTsLogin) return allowedTsLogin;
  const now = Date.now();
  if (now - lastTsLoginAttemptMs < 10_000) return null;
  lastTsLoginAttemptMs = now;
  allowedTsLogin = detectAllowedTailscaleLogin();
  return allowedTsLogin;
}

getAllowedTailscaleLogin();

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ""));
  const bufB = Buffer.from(String(b || ""));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthed(req) {
  const tsLogin = String(req.headers["tailscale-user-login"] || "").toLowerCase();
  const allowedLogin = getAllowedTailscaleLogin();
  if (allowedLogin && tsLogin && tsLogin === allowedLogin) {
    return true;
  }
  const cookies = (req.headers.cookie || "").split(/;\s*/);
  for (const c of cookies) {
    const [k, v] = c.split("=");
    if (k === "hub_token" && safeEqual(v, TOKEN)) return true;
  }
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ") && safeEqual(auth.slice(7), TOKEN)) return true;
  return false;
}

function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function storeUploadedFile(req) {
  const rawName = req.headers["x-agent-hub-filename"];
  const name = decodeURIComponent(String(rawName || ""))
    .split(/[\\/]/)
    .at(-1)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  if (!name || name.length > 255) throw new Error("Invalid file name.");
  return storeAttachment(name, await readAttachment(req, 25));
}

function readAttachment(req, limitMb) {
  const maxBytes = limitMb * 1024 * 1024;
  const sizeError = new Error(`Maximum file size is ${limitMb} MB.`);
  if (Number(req.headers["content-length"]) > maxBytes) {
    req.resume();
    return Promise.reject(sizeError);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
      else {
        chunks.length = 0;
        reject(sizeError);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
    req.on("aborted", () => reject(new Error("Upload was aborted.")));
  });
}

async function storeAttachment(name, bytes) {
  if (!bytes.length) throw new Error("File is empty.");
  const extension = path.extname(name);
  const safeExtension = /^\.[a-zA-Z0-9]{1,16}$/.test(extension) ? extension : "";
  const uploads = dataPath("uploads");
  await fs.promises.mkdir(uploads, { recursive: true, mode: 0o700 });
  const file = path.join(uploads, `file-${crypto.randomUUID()}${safeExtension}`);
  await fs.promises.writeFile(file, bytes, { mode: 0o600, flag: "wx" });
  return { name, path: file };
}

function readBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        const body = raw ? JSON.parse(raw) : {};
        if (body.provider === "claude") body.sessionId = currentClaudeSessionId(body.sessionId);
        resolve(body);
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function detectTmuxProvider(session) {
  const hay = `${session.name} ${session.command}`.toLowerCase();
  if (hay.includes("claude") || hay.includes("fable") || hay.includes("opus") || hay.includes("sonnet")) {
    return "claude";
  }
  if (hay.includes("codex") || hay.includes("sol")) return "codex";
  if (hay.includes("agy") || hay.includes("gemini") || hay.includes("neon") || hay.includes("antigravity")) {
    return "agy";
  }
  return "shell";
}

/** The question the agent has stopped on, or null when it is not asking anything. */
function paneQuestion(provider, name, paneInfo) {
  if (!paneInfo.hasInteractivePrompt) return null;
  return extractInteractivePromptFromPane(provider, name)?.question || "";
}

function buildUnifiedThreads({ force = false } = {}) {
  const mac = discoverAllMacSessions({ force });
  const tmuxList = listSessions();
  const liveByTmux = findSessionIdsByTmuxPanes(listPanePids());

  const tmuxBySessionId = new Map();
  const tmuxByPrefix = new Map();
  const tmuxByName = new Map(tmuxList.map((s) => [s.name, s]));
  const matchedTmuxNames = new Set();
  const hidden = readHiddenThreads();

  for (const s of tmuxList) {
    const live = liveByTmux.get(s.name);
    if (live?.sessionId) {
      if (!tmuxBySessionId.has(live.sessionId)) tmuxBySessionId.set(live.sessionId, s);
      continue;
    }
    const meta = getSessionMeta(s.name);
    if (meta?.sessionId) {
      if (!tmuxBySessionId.has(meta.sessionId)) tmuxBySessionId.set(meta.sessionId, s);
    } else {
      const m = s.name.match(/^(claude|codex|agy)-([a-z0-9]{6,})$/i);
      if (m) {
        tmuxByPrefix.set(`${m[1].toLowerCase()}:${m[2].toLowerCase()}`, s);
      }
    }
  }

  function attachTmux(thread) {
    let hit = tmuxBySessionId.get(thread.id) || null;
    if (!hit && Array.isArray(thread.tmuxHints)) {
      for (const h of thread.tmuxHints) {
        if (tmuxByName.has(h)) {
          hit = tmuxByName.get(h);
          break;
        }
      }
    }
    if (!hit && thread.id && thread.provider !== "codex") {
      hit = tmuxByPrefix.get(`${thread.provider}:${String(thread.id).slice(0, 6).toLowerCase()}`) || null;
    }
    thread.question = null;
    if (hit) {
      matchedTmuxNames.add(hit.name);
      for (const [tName, live] of liveByTmux.entries()) {
        if (live.sessionId === thread.id) matchedTmuxNames.add(tName);
      }
      thread.tmuxName = hit.name;
      thread.status = "active";
      if (!thread.startedAtMs && hit.createdMs) thread.startedAtMs = hit.createdMs;
      const paneInfo = inspectLivePane(thread.provider, hit.name);
      thread.question = paneQuestion(thread.provider, hit.name, paneInfo);
      const waiting = paneInfo.queued.length + outboxCount({ provider: thread.provider, sessionId: thread.id, tmuxName: hit.name });
      if (waiting > 0) thread.queuedCount = waiting;
      if (paneInfo.working !== null) {
        thread.paneWorking = paneInfo.working;
        thread.liveState = paneInfo.working ? "busy" : "idle";
      }
      const meta = getSessionMeta(hit.name);
      if (meta?.model || meta?.effort) {
        const fmtM = formatModelAndEffort(
          thread.provider,
          preferRecordedModel(meta.model, thread.model),
          meta.effort || thread.effort,
        );
        thread.model = fmtM.model || thread.model;
        thread.effort = fmtM.effort || thread.effort;
        thread.modelLabel = fmtM.label || thread.modelLabel;
      }
    } else {
      thread.tmuxName = null;
    }
    if (Array.isArray(thread.children)) {
      for (const ch of thread.children) attachTmux(ch);
    }
  }

  for (const t of mac) attachTmux(t);

  const standalone = [];
  for (const s of tmuxList) {
    if (matchedTmuxNames.has(s.name)) continue;
    const provider = detectTmuxProvider(s);
    let meta = liveByTmux.get(s.name) || getSessionMeta(s.name);
    if (!meta && s.name.startsWith("claude-")) {
      const found = findClaudeSessionByPrefix(s.name.slice("claude-".length));
      if (found) meta = { provider: "claude", ...found };
    }
    const resolvedProv = meta?.provider || provider;
    const fmtM = formatModelAndEffort(resolvedProv, meta?.model, meta?.effort);
    const savedTitle =
      meta?.sessionId && readThreadTitle({ provider: resolvedProv, sessionId: meta.sessionId, cwd: meta.cwd, messages: [] });
    const rawName = savedTitle || meta?.title || s.name;
    let displayTitle = humanizeTitle(rawName, s.name);
    if (/^(claude|codex|agy)-[0-9a-f]{6}$/i.test(displayTitle)) {
      const labels = { claude: "New Claude session", codex: "New Codex session", agy: "New Antigravity session" };
      displayTitle = labels[resolvedProv] || "New session";
    }
    const paneInfo = inspectLivePane(resolvedProv, s.name);
    standalone.push({
      id: meta?.sessionId || `tmux:${s.name}`,
      provider: resolvedProv,
      kind: "main",
      title: displayTitle,
      cwd: shortProject(meta?.cwd || s.cwd),
      rawCwd: meta?.cwd || s.cwd,
      status: "active",
      startedAtMs: s.createdMs || 0,
      liveState: paneInfo.working ? "busy" : "idle",
      paneWorking: paneInfo.working,
      question: paneQuestion(resolvedProv, s.name, paneInfo),
      queuedCount: paneInfo.queued.length + outboxCount({ provider: resolvedProv, sessionId: `tmux:${s.name}`, tmuxName: s.name }),
      model: fmtM.model || null,
      effort: fmtM.effort || null,
      modelLabel: fmtM.label || "",
      updatedAtMs: s.activityMs || Date.now(),
      lastLine: "",
      resumable: true,
      tmuxName: s.name,
      children: [],
    });
  }

  const result = [...standalone, ...mac];
  showRestartedThreads(result, hidden, tmuxByName);
  for (const thread of result) {
    thread.hidden = threadKeys(thread).some((key) => hidden.has(key));
    if (typeof thread.paneWorking === "boolean") {
      thread.working = thread.paneWorking;
      if (thread.provider === "codex" && UUID.test(thread.id)) {
        const activity = readCodexActivity(thread.id);
        thread.readyAtMs = activity?.readyAtMs || null;
      }
    } else if (thread.provider === "codex" && UUID.test(thread.id)) {
      const activity = readCodexActivity(thread.id);
      thread.readyAtMs = activity?.readyAtMs || null;
      thread.working = thread.status === "active" && Boolean(activity?.busy);
    } else {
      thread.working = ["busy", "working", "running"].includes(thread.liveState);
    }
    delete thread.paneWorking;
    thread.openOnMac = Boolean(tmuxByName.get(thread.tmuxName)?.attached);
    if (thread.kind === "main" && thread.readyAtMs && thread.readyAtMs > readAt(thread)) {
      // An open tab only counts as read once the Mac has been used after the answer arrived.
      const seenOnMac = thread.status !== "active" || (thread.openOnMac && lastMacInputMs() > thread.readyAtMs);
      if (seenOnMac) acknowledgeThreads([{ provider: thread.provider, id: thread.id, readyAtMs: thread.readyAtMs }]);
    }
    thread.readAtMs = readAt(thread);
    if (thread.status === "active") enrichThread(thread);
  }
  return result.sort((a, b) => {
    if (a.status === "active" && b.status !== "active") return -1;
    if (b.status === "active" && a.status !== "active") return 1;
    if (a.status === "active" && b.status === "active") {
      return (a.startedAtMs || 0) - (b.startedAtMs || 0) || String(a.id || "").localeCompare(String(b.id || ""));
    }
    return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
  });
}

function ensureThreadTmux(body) {
  const provider = body.provider;
  const sessionId = body.sessionId;
  const existing = resolveLiveTmuxName(body);
  if (existing) return { name: existing, created: false };
  if (sessionId?.startsWith("tmux:")) {
    throw new Error("This session is no longer open. Re-open it from the thread list and try again.");
  }
  if (!provider || !sessionId) {
    throw new Error("Missing provider or sessionId.");
  }
  const res = resumeExternalSession({
    provider,
    sessionId,
    name: `${provider}-${String(sessionId).slice(0, 6)}`,
    cwd: body.cwd,
    title: body.title,
  });
  return { name: res.name, created: !res.reused };
}

/** Folders to start in: the default first, then the ones used most recently. */
function recentFolders() {
  const used = [...getCachedMacSessions()]
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .map((t) => path.resolve(String(t.rawCwd || "").replace(/^~(?=\/|$)/, HOME)))
    .filter((dir) => dir.startsWith(HOME) && fs.existsSync(dir));
  return [...new Set([DEFAULT_CWD, ...used])].slice(0, 14).map((dir) => dir.replace(HOME, "~"));
}

const lastTypedAt = new Map();

/** What the agent is doing right now: idle, busy, sent (just got a message), prompt (it asked something) or closed. */
function readiness(ref) {
  const sessionId = ref.provider === "claude" ? currentClaudeSessionId(ref.sessionId) : ref.sessionId;
  if (sessionId !== ref.sessionId) adoptThread({ ...ref, sessionId });
  const name = resolveLiveTmuxName({ provider: ref.provider, sessionId, tmuxName: ref.tmuxName });
  if (!name) return "closed";
  const pane = inspectLivePane(ref.provider, name);
  if (pane.hasInteractivePrompt || extractInteractivePromptFromPane(ref.provider, name)) return "prompt";
  if (pane.working || pane.queued.length) return "busy";
  if (Date.now() - (lastTypedAt.get(name) || 0) < 3000) return "sent";
  if (ref.provider === "codex") return UUID.test(sessionId || "") && readCodexActivity(sessionId)?.busy ? "busy" : "idle";
  const known = getCachedMacSessions().find((t) => t.provider === ref.provider && t.id === sessionId);
  return ["busy", "waiting", "working", "running"].includes(known?.liveState) ? "busy" : "idle";
}

/** Types a message into the agent. With now, a working agent gets it straight away. */
async function deliverMessage(ref, text, now) {
  const state = readiness(ref);
  if (state === "prompt") throw new Error("Answer the agent's question first.");
  const { name } = ensureThreadTmux(ref);
  await sendText(name, text, true, ref.provider);
  lastTypedAt.set(name, Date.now());
  recordHubQueued({ sessionId: ref.sessionId, tmuxName: name, text });
  if (now && (state === "busy" || state === "sent") && ref.provider !== "codex") {
    await new Promise((r) => setTimeout(r, 350));
    sendQueuedImmediately(ref.provider, name);
    markSendingNow([name, ref.sessionId], [text]);
  }
  return name;
}

function outboxBlockFor(interactivePrompt, liveTmux) {
  if (interactivePrompt) return "prompt";
  return liveTmux ? "" : "closed";
}

const outboxHub = { readiness, deliver: deliverMessage };

const PUBLIC_ASSETS = {
  "/favicon.png": { file: "favicon.png", mime: "image/png" },
  "/favicon.svg": { file: "favicon.svg", mime: "image/svg+xml" },
  "/apple-touch-icon.png": { file: "apple-touch-icon.png", mime: "image/png" },
  "/icon-512.png": { file: "icon-512.png", mime: "image/png" },
  "/assets/claude.svg": { file: "claude.svg", mime: "image/svg+xml" },
  "/assets/codex.svg": { file: "codex.svg", mime: "image/svg+xml" },
  "/assets/agy.png": { file: "agy.png", mime: "image/png" },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  if (req.method === "GET" && url.pathname === "/manifest.webmanifest") {
    res.writeHead(200, { "content-type": "application/manifest+json; charset=utf-8" });
    res.end(MANIFEST);
    return;
  }

  if (req.method === "GET" && url.pathname === "/sw.js") {
    res.writeHead(200, {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "no-cache",
    });
    res.end(SERVICE_WORKER);
    return;
  }

  const asset = PUBLIC_ASSETS[url.pathname];
  if (req.method === "GET" && asset) {
    const fp = path.join(ASSETS_DIR, asset.file);
    if (fs.existsSync(fp)) {
      res.writeHead(200, { "content-type": asset.mime, "cache-control": "public, max-age=86400" });
      res.end(fs.readFileSync(fp));
      return;
    }
  }

  if (url.searchParams.has("t")) {
    const candidate = url.searchParams.get("t");
    if (safeEqual(candidate, TOKEN)) {
      const isHttps = req.headers["x-forwarded-proto"] === "https";
      const secureFlag = isHttps ? "; Secure" : "";
      res.writeHead(302, {
        "set-cookie": `hub_token=${TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secureFlag}`,
        location: "/",
      });
      res.end();
      return;
    }
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Invalid token");
    return;
  }

  if (!isAuthed(req)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not authenticated. Scan the QR code from 'hub status --qr' on your Mac.");
    return;
  }

  try {
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      const catalog = JSON.stringify(getModelCatalog()).replace(/</g, "\\u003c");
      res.end(HTML.replace("__MODEL_CATALOG__", () => catalog));
      return;
    }

    const imageMatch = url.pathname.match(/^\/api\/images\/([0-9a-f]{32})$/);
    if (req.method === "GET" && imageMatch) {
      await serveImage(res, imageMatch[1], url.searchParams.get("thumb") === "1");
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/models") {
      sendJson(res, 200, getModelCatalog());
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/folders") {
      sendJson(res, 200, { folders: recentFolders() });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/usage") {
      const force = url.searchParams.get("fresh") === "1";
      sendJson(res, 200, await collectAllUsage({ force }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/threads") {
      const force = url.searchParams.get("fresh") === "1";
      const threads = buildUnifiedThreads({ force }).map((thread) => ({
        ...thread,
        children: thread.children?.filter((item) => item.kind !== "task") || [],
      }));
      markApps(threads);
      sendJson(res, 200, { threads, presets: listPresets() });
      return;
    }

    if (req.method === "POST" && (url.pathname === "/api/apps/find" || url.pathname === "/api/apps/open")) {
      // JSON only, so a page on another address cannot start anything.
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
        return sendJson(res, 415, { error: "App actions require JSON." });
      }
      const body = await readBody(req);
      const threads = buildUnifiedThreads();
      const thread = body.id
        ? await appThread(body.id, threads)
        : threads.find((item) => item.provider === body.provider && item.id === body.sessionId);
      if (url.pathname === "/api/apps/open") {
        if (!thread) throw new Error("This app is no longer open. Open it from its thread.");
        return sendJson(res, 200, { app: publicView(await openApp(thread, threads)) });
      }
      return sendJson(res, 200, thread ? await findApp(thread, threads) : { available: false, app: null });
    }

    if (req.method === "GET" && url.pathname === "/api/threads/search") {
      refreshSearchIndex();
      const hidden = readHiddenThreads();
      const found = searchThreads(url.searchParams.get("q"));
      for (const thread of found.results) thread.hidden = threadKeys(thread).some((key) => hidden.has(key));
      sendJson(res, 200, found);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/read") {
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
        return sendJson(res, 415, { error: "Read status requires JSON." });
      }
      const { threads } = await readBody(req);
      acknowledgeThreads(threads);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/manage") {
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
        return sendJson(res, 415, { error: "Thread actions require JSON." });
      }
      const body = await readBody(req);
      await changeThread(body);
      if (body.action === "delete") dropThread(body);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/push/vapid") {
      sendJson(res, 200, { publicKey: getVapidPublicKey(), subscribers: subscriptionCount() });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/push/subscribe") {
      const sub = await readBody(req);
      const count = addSubscription(sub);
      sendJson(res, 200, { ok: true, subscribers: count });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/push/unsubscribe") {
      const body = await readBody(req);
      const count = removeSubscription(body.endpoint);
      sendJson(res, 200, { ok: true, subscribers: count });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/threads/chat") {
      const provider = url.searchParams.get("provider") || "claude";
      let id = url.searchParams.get("id") || "";
      let cwd = url.searchParams.get("cwd") || "";
      let file = url.searchParams.get("file") || "";
      let tmux = url.searchParams.get("tmux") || "";
      const before = url.searchParams.get("before");
      if (before !== null) {
        if (provider !== "codex" || !UUID.test(id)) throw new Error("Invalid history request.");
        const page = readCodexChat(id, 40, before);
        sendJson(res, 200, { ...page, messages: withImages(page.messages, cwd) });
        return;
      }

      if (id.startsWith("run:")) {
        sendJson(res, 200, readDelegatedRunChat(id.slice(4), provider));
        return;
      }

      const currentId = provider === "claude" ? currentClaudeSessionId(id) : id;
      const continued = currentId !== id;
      if (continued) {
        id = currentId;
        file = "";
      }

      const isTempId = !id || id.startsWith("tmux:");
      if (isTempId && !tmux && id.startsWith("tmux:")) {
        tmux = id.slice("tmux:".length);
      }

      let resolvedTitle = "";
      if (isTempId && tmux) {
        const liveByTmux = findSessionIdsByTmuxPanes(listPanePids());
        const live = liveByTmux.get(tmux);
        const meta = getSessionMeta(tmux);
        if (live?.sessionId) {
          id = live.sessionId;
          if (live.cwd && !cwd) cwd = live.cwd;
          if (live.title) resolvedTitle = live.title;
        } else if (meta?.sessionId) {
          id = meta.sessionId;
          if (meta.cwd && !cwd) cwd = meta.cwd;
          if (meta.title && meta.title !== tmux) resolvedTitle = meta.title;
        }
      }

      const hasRealId = Boolean(id && !id.startsWith("tmux:"));
      let chat = hasRealId
        ? readUnifiedChat({ provider, sessionId: id, cwd, filePath: file, maxMessages: 40 })
        : { supported: false, messages: [] };

      if (!chat.supported && !tmux && hasRealId) {
        tmux = resolveLiveTmuxName({ provider, sessionId: id, tmuxName: tmux }) || "";
      }

      if (!chat.supported && tmux && ["claude", "codex", "agy"].includes(provider)) {
        const meta = getSessionMeta(tmux) || {};
        const fmtM = formatModelAndEffort(provider, meta.model, meta.effort);
        chat = {
          supported: true,
          provider,
          model: fmtM.model || meta.model || null,
          effort: fmtM.effort || meta.effort || null,
          modelLabel: fmtM.label || "",
          updatedAtMs: Date.now(),
          busy: false,
          messages: [],
          children: [],
          pendingSession: true,
        };
      }

      let readyAtMs = chat.readyAtMs || null;
      let threadState = null;
      if (hasRealId) {
        const all = getCachedMacSessions();
        const found = all.find((t) => t.provider === provider && t.id === id);
        threadState = found || null;
        if (found && provider !== "codex") readyAtMs = found.readyAtMs || null;
        const title = readThreadTitle({ provider, sessionId: id, cwd, messages: chat.messages || [] });
        resolvedTitle = found?.title || title || resolvedTitle;
        if (title && (provider === "codex" || /^New .*session$/.test(resolvedTitle))) resolvedTitle = title;
      }

      const liveTmux = resolveLiveTmuxName({ provider, sessionId: hasRealId ? id : "", tmuxName: tmux });
      // The transcript only records model and effort once the agent answers, so a newer switch in the hub wins until then.
      const switched = liveTmux ? getSessionMeta(liveTmux) : null;
      if (switched?.modelSetAtMs > (chat.modelAtMs || 0)) {
        const fmtM = formatModelAndEffort(provider, switched.model || chat.model, switched.effort || chat.effort);
        chat = { ...chat, model: fmtM.model, effort: fmtM.effort, modelLabel: fmtM.label };
      }
      let busy = false;
      if (provider === "codex") {
        busy = Boolean(chat.busy && (threadState?.status === "active" || liveTmux));
      } else if (threadState) {
        busy = threadState.liveState === "busy";
      } else {
        busy = Boolean(chat.busy && liveTmux);
      }
      if (hasRealId) adoptThread({ provider, sessionId: id, tmuxName: liveTmux || tmux });
      const qRes = buildThreadQueue({ provider, sessionId: hasRealId ? id : "", tmuxName: tmux, chat, isBusy: busy });
      const interactivePrompt = liveTmux ? extractInteractivePromptFromPane(provider, liveTmux) : null;
      const hasSending = qRes.queued.some((item) => item.state === "sending");
      const paneLive =
        !interactivePrompt && liveTmux
          ? extractLiveStateFromPane(provider, liveTmux)
          : { activity: "", status: null };
      if (paneLive.status) busy = true;
      const rawStreaming =
        !interactivePrompt && (busy || hasSending) && liveTmux ? extractStreamingFromPane(provider, liveTmux) : "";
      const streamingText = dedupeStreamingText(rawStreaming, chat.messages);
      if (streamingText) busy = true;
      if (interactivePrompt) busy = false;
      sendJson(res, 200, {
        ...chat,
        messages: withImages(chat.messages || [], cwd),
        readyAtMs,
        sessionId: hasRealId ? id : undefined,
        continued,
        title: resolvedTitle || undefined,
        tmuxName: qRes.tmuxName,
        queued: qRes.queued,
        outbox: outboxView({ provider, sessionId: id, tmuxName: liveTmux || tmux }),
        outboxBlock: outboxBlockFor(interactivePrompt, liveTmux),
        streamingText,
        liveActivity: busy ? paneLive.activity || chat.currentActivity || "" : "",
        liveStatus: busy ? paneLive.status : null,
        interactivePrompt,
        busy,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/ensure") {
      const body = await readBody(req);
      sendJson(res, 200, ensureThreadTmux(body));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/queue-now") {
      const body = await readBody(req);
      const ensured = ensureThreadTmux(body);
      const ok = sendQueuedImmediately(body.provider || "agy", ensured.name);
      if (ok) {
        markSendingNow([ensured.name, body.sessionId], body.texts);
      }
      sendJson(res, 200, { ok, tmuxName: ensured.name });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/prompt-respond") {
      const body = await readBody(req);
      const ensured = ensureThreadTmux(body);
      const currentPrompt = extractInteractivePromptFromPane(body.provider || "claude", ensured.name);
      const currentIndex =
        currentPrompt && Number.isInteger(currentPrompt.selectedIndex)
          ? currentPrompt.selectedIndex
          : Number(body.currentIndex) || 0;
      const multiSelect = currentPrompt ? Boolean(currentPrompt.multiSelect) : Boolean(body.multiSelect);
      await respondToInteractivePrompt(ensured.name, {
        provider: body.provider || "claude",
        action: body.action || "select",
        targetIndex: Number(body.targetIndex) || 0,
        currentIndex,
        multiSelect,
        customText: body.customText || "",
      });
      sendJson(res, 200, { ok: true, tmuxName: ensured.name });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/outbox") {
      const body = await readBody(req);
      let error = "";
      try {
        if (body.action !== "view") await changeOutbox(body, body, outboxHub);
      } catch (err) {
        error = err.message;
      }
      sendJson(res, 200, { ok: !error, error, outbox: outboxView(body) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/send") {
      const body = await readBody(req);
      const isMessage = !body.key && !body.direct && body.enter !== false && String(body.text ?? "").trim();
      if (isMessage) {
        const state = readiness(body);
        const follows = outboxCount(body) > 0 && !outboxView(body).paused;
        if (["busy", "sent", "prompt"].includes(state) || follows) {
          enqueue(body, String(body.text).trim());
          sendJson(res, 200, { ok: true, queued: true, tmuxName: body.tmuxName, outbox: outboxView(body) });
          return;
        }
        const name = await deliverMessage(body, String(body.text));
        sendJson(res, 200, { ok: true, tmuxName: name, outbox: outboxView(body) });
        return;
      }
      const ensured = ensureThreadTmux(body);
      if (ensured.created && body.key) {
        await new Promise((r) => setTimeout(r, 1400));
      }
      if (body.key) {
        // Stopping the agent must not set off the next message.
        if (body.key === "Escape" || body.key === "C-c") pauseThread({ ...body, tmuxName: ensured.name });
        sendKey(ensured.name, body.key);
      } else {
        const pressEnter = body.enter !== false;
        await sendText(ensured.name, String(body.text ?? ""), pressEnter, pressEnter ? body.provider : undefined);
      }
      sendJson(res, 200, { ok: true, tmuxName: ensured.name });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/transcribe/warm") {
      warmWhisperServer();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/transcribe/silent-mic") {
      const body = await readBody(req, 4096);
      console.log(`[${new Date().toISOString()}] silent microphone: ${JSON.stringify(body).slice(0, 400)}`);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/transcribe") {
      const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (contentType.startsWith("audio/") || contentType === "application/octet-stream") {
        const audioBytes = await readAttachment(req, 30);
        const promptHeader = req.headers["x-agent-hub-prompt"]
          ? decodeURIComponent(String(req.headers["x-agent-hub-prompt"]))
          : "";
        const result = await transcribeAudioBuffer(audioBytes, contentType, { prompt: promptHeader });
        sendJson(res, 200, result);
        return;
      }
      const body = await readBody(req, 40 * 1024 * 1024);
      const result = await transcribeAudioDataUrl(body.dataUrl, { prompt: body.prompt || "" });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/upload") {
      const body = await readBody(req, 18 * 1024 * 1024);
      const match = String(body.dataUrl || "").match(/^data:image\/([a-z0-9+.-]+)(?:;[^,]*)?;base64,(.+)$/i);
      if (!match) {
        throw new Error("Invalid image format.");
      }
      const rawType = match[1].toLowerCase().replace(/[^a-z0-9]/g, "");
      const extMap = { jpeg: "jpg", jpg: "jpg", png: "png", webp: "webp", gif: "gif", heic: "heic", heif: "heif", tiff: "tiff" };
      const ext = extMap[rawType] || "png";
      const uploadsDir = dataPath("uploads");
      fs.mkdirSync(uploadsDir, { recursive: true, mode: 0o700 });
      const fileName = `img-${Date.now()}.${ext}`;
      const filePath = path.join(uploadsDir, fileName);
      fs.writeFileSync(filePath, Buffer.from(match[2], "base64"));
      sendJson(res, 200, { ok: true, name: fileName, path: filePath });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/files/attach") {
      if (req.headers["content-type"] !== "application/octet-stream") {
        return sendJson(res, 415, { error: "Invalid file upload." });
      }
      res.setHeader("cache-control", "no-store");
      sendJson(res, 200, await storeUploadedFile(req));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/threads/model") {
      const body = await readBody(req);
      const provider = body.provider;
      const model = body.model || "";
      const effort = body.effort || "";
      if (!provider || (!body.sessionId && !body.tmuxName)) {
        throw new Error("Missing provider or sessionId.");
      }
      const fmtM = formatModelAndEffort(provider, model, effort);
      if (!hasSavedConversation({ provider, sessionId: body.sessionId, cwd: body.cwd })) {
        const prevMeta = body.tmuxName ? getSessionMeta(body.tmuxName) : null;
        const created = restartFreshSession({
          provider,
          name: body.tmuxName || undefined,
          model,
          effort,
          cwd: body.cwd || prevMeta?.cwd,
        });
        clearHubQueued({ sessionId: body.sessionId, tmuxName: created.name });
        rekeyThread(body, { sessionId: `tmux:${created.name}`, tmuxName: created.name });
        sendJson(res, 200, {
          ok: true,
          tmuxName: created.name,
          sessionId: `tmux:${created.name}`,
          model: fmtM.model,
          effort: fmtM.effort,
          modelLabel: fmtM.label,
        });
        return;
      }
      const resTmux = resumeExternalSession({
        provider,
        sessionId: body.sessionId,
        name: body.tmuxName || `${provider}-${String(body.sessionId).slice(0, 6)}`,
        cwd: body.cwd,
        title: body.title,
        model,
        effort,
        forceRestart: true,
      });
      sendJson(res, 200, {
        ok: true,
        tmuxName: resTmux.name,
        model: fmtM.model,
        effort: fmtM.effort,
        modelLabel: fmtM.label,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sessions") {
      const body = await readBody(req);
      const created = createSession({
        name: body.name,
        preset: body.preset,
        provider: body.provider,
        model: body.model,
        effort: body.effort,
        cwd: body.cwd,
      });
      sendJson(res, 201, created);
      return;
    }

    const resizeMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/resize$/);
    if (req.method === "POST" && resizeMatch) {
      const name = decodeURIComponent(resizeMatch[1]);
      const body = await readBody(req);
      sendJson(res, 200, resizeSession(name, body.cols, body.rows));
      return;
    }

    const streamMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/stream$/);
    if (req.method === "GET" && streamMatch) {
      const name = decodeURIComponent(streamMatch[1]);
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      let lastContent = null;
      let timer = null;
      const stop = () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      };
      const push = () => {
        if (res.writableEnded) {
          stop();
          return;
        }
        try {
          const content = capturePane(name, 250);
          if (content !== lastContent) {
            lastContent = content;
            res.write(`data: ${JSON.stringify({ content })}\n\n`);
          }
        } catch {
          res.write(`event: error\ndata: ${JSON.stringify({ error: "Session no longer exists" })}\n\n`);
          stop();
          res.end();
        }
      };

      push();
      if (!res.writableEnded) {
        timer = setInterval(push, 450);
        req.on("close", stop);
      }
      return;
    }

    const deleteMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === "DELETE" && deleteMatch) {
      const name = decodeURIComponent(deleteMatch[1]);
      killSession(name);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) res.end();
      return;
    }
    sendJson(res, 400, { error: err.message });
  }
});

const STATE_PATH = dataPath("state.json");
let wakeLockChild = null;

function startWakeLock() {
  if (process.platform !== "darwin" || process.env.AGENT_HUB_NO_CAFFEINATE === "1") return null;
  if (!fs.existsSync(CAFFEINATE_BIN)) return null;
  try {
    const child = spawn(CAFFEINATE_BIN, ["-s", "-w", String(process.pid)], {
      stdio: "ignore",
    });
    child.unref();
    wakeLockChild = child;
    return child.pid || null;
  } catch (err) {
    console.error(`[${new Date().toISOString()}] failed to start caffeinate: ${err.message}`);
    return null;
  }
}

function stopWakeLock() {
  if (!wakeLockChild?.pid) return;
  try {
    process.kill(wakeLockChild.pid, "SIGTERM");
  } catch {
    // Already exited.
  }
  wakeLockChild = null;
}

function recordRuntimeState(caffeinatePid) {
  try {
    ensureDataDir();
    let existing = {};
    try {
      existing = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    } catch {
      existing = {};
    }
    const next = {
      ...existing,
      serverPid: process.pid,
      caffeinatePid,
      startedAt: new Date().toISOString(),
    };
    const temp = `${STATE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(next, null, 2));
    fs.renameSync(temp, STATE_PATH);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] failed to update state.json: ${err.message}`);
  }
}

server.listen(PORT, "127.0.0.1", () => {
  const caffeinatePid = startWakeLock();
  recordRuntimeState(caffeinatePid);
  console.log(`[${new Date().toISOString()}] agent-hub listening on http://127.0.0.1:${PORT} (pid ${process.pid})`);
  startCompletionWatcher(() =>
    // A question stops the queue, so it is always worth a notification.
    buildUnifiedThreads().filter((t) => t.question !== null || !(t.tmuxName && outboxContinues({ provider: t.provider, sessionId: t.id, tmuxName: t.tmuxName }))),
  );
  startOutbox(outboxHub);
  const rememberOpenSessions = () => {
    try {
      recordOpenSessions(buildUnifiedThreads());
    } catch (err) {
      console.error(`[${new Date().toISOString()}] failed to remember open sessions: ${err.message}`);
    }
  };
  setTimeout(rememberOpenSessions, 2000).unref();
  setInterval(rememberOpenSessions, 15_000).unref();
  refreshSearchIndex();
  void refreshAgyModels();
  pruneImages();
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    console.log(`[${new Date().toISOString()}] agent-hub received ${signal}, shutting down`);
    stopWakeLock();
    stopWhisperServer();
    process.exit(0);
  });
}

process.on("uncaughtException", (err) => {
  console.error(`[${new Date().toISOString()}] uncaughtException:`, err);
  stopWakeLock();
  stopWhisperServer();
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error(`[${new Date().toISOString()}] unhandledRejection:`, reason);
  stopWakeLock();
  stopWhisperServer();
  process.exit(1);
});
