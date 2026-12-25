import fs from "node:fs";
import { dataPath, ensureDataDir } from "./paths.mjs";
import { lastMacInputMs } from "./presence.mjs";

const stateFile = dataPath("thread-activity.json");
const providers = new Set(["claude", "codex", "agy"]);
const SETTLE_MS = 12_000;
// With the thread open on the Mac, wait this long without input there before the phone is notified.
const AWAY_MS = 60_000;
const questionSince = new Map();

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return { baseline: Date.now(), read: {}, notified: {} };
  }
}

const state = loadState();

function saveState() {
  ensureDataDir();
  const temp = `${stateFile}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(temp, stateFile);
}

if (!fs.existsSync(stateFile)) saveState();

function keyFor({ provider, id }) {
  return `${provider}:${id}`;
}

export function readAt(thread) {
  return Math.max(state.baseline, state.read[keyFor(thread)] || 0);
}

export function acknowledgeThreads(updates) {
  if (!Array.isArray(updates) || updates.length > 200) throw new Error("Invalid read status payload.");
  let changed = false;
  for (const thread of updates) {
    if (
      !thread ||
      !providers.has(thread.provider) ||
      !/^[a-zA-Z0-9._-]{4,80}$/.test(thread.id || "") ||
      !Number.isSafeInteger(thread.readyAtMs) ||
      thread.readyAtMs <= 0 ||
      thread.readyAtMs > Date.now()
    ) {
      continue;
    }
    if (thread.readyAtMs <= readAt(thread)) continue;
    state.read[keyFor(thread)] = thread.readyAtMs;
    changed = true;
  }
  if (changed) saveState();
}

function questionIsDue(key, question, now) {
  if (question === null) {
    questionSince.delete(key);
    if (state.asked?.[key] !== undefined) {
      delete state.asked[key];
      saveState();
    }
    return false;
  }
  if (questionSince.get(key)?.question !== question) questionSince.set(key, { question, at: now });
  return now - questionSince.get(key).at >= SETTLE_MS && state.asked?.[key] !== question;
}

/** Returns "question", "finished" or null, and records that the thread has been notified. */
export function takeNotificationFor(thread, now) {
  if (thread.kind !== "main") return null;
  const key = keyFor(thread);
  const question = thread.question ?? null;
  const questionDue = questionIsDue(key, question, now);
  if (thread.hidden) return null;

  const read = readAt(thread);
  const age = now - (thread.readyAtMs || 0);
  const finishedDue =
    question === null && thread.readyAtMs > read && age >= SETTLE_MS && age <= 5 * 60_000 && (state.notified[key] || 0) <= read;
  if (!questionDue && !finishedDue) return null;
  if (thread.openOnMac && now - lastMacInputMs() < AWAY_MS) return null;

  if (questionDue) state.asked = { ...state.asked, [key]: question };
  else state.notified[key] = thread.readyAtMs;
  saveState();
  return questionDue ? "question" : "finished";
}
