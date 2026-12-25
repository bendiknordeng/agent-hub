import crypto from "node:crypto";
import fs from "node:fs";
import { dataPath, ensureDataDir } from "./paths.mjs";

// Follow-ups wait here, not in the agent's own terminal queue, so they can be edited, moved, removed and sent
// one at a time. The hub delivers the first one when the agent is idle.
const FILE = dataPath("outbox.json");
const TICK_MS = 1200;
const SETTLE_MS = 9000;

let state = load();
const locks = new Set();
const idleSeen = new WeakSet();
const deliveredAt = new WeakMap();

function load() {
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    // Nothing saved yet.
  }
  const threads = Array.isArray(saved?.threads) ? saved.threads : [];
  for (const thread of threads) {
    for (const item of thread.items) {
      if (!item.sending) continue;
      item.sending = false;
      item.error = "The hub restarted while sending. Check the chat before sending again.";
      thread.paused = true;
    }
  }
  return { rev: Number(saved?.rev) || 0, threads };
}

function save() {
  state.rev = Math.max(state.rev + 1, Date.now());
  state.threads = state.threads.filter((thread) => thread.items.length);
  ensureDataDir();
  const temp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(temp, FILE);
}

const isReal = (id) => Boolean(id) && !String(id).startsWith("tmux:");

function find(ref) {
  const tmuxName = ref.tmuxName || (isReal(ref.sessionId) ? "" : String(ref.sessionId || "").slice(5));
  return state.threads.find((thread) => {
    if (thread.provider !== ref.provider) return false;
    if (isReal(thread.sessionId) && isReal(ref.sessionId)) return thread.sessionId === ref.sessionId;
    return Boolean(tmuxName) && thread.tmuxName === tmuxName;
  });
}

const lockKey = (thread) => `${thread.provider}:${thread.sessionId || thread.tmuxName}`;

export function outboxView(ref) {
  const thread = find(ref);
  return {
    rev: state.rev,
    paused: Boolean(thread?.paused),
    items: (thread?.items || []).map(({ id, text, held, sending, error }) => ({ id, text, held, sending, error })),
  };
}

export function outboxCount(ref) {
  return find(ref)?.items.length || 0;
}

/** True when a finished turn is only a pause before the next queued message. */
export function outboxContinues(ref) {
  const thread = find(ref);
  return Boolean(thread && !thread.paused && !thread.items[0].held);
}

/** The first message of a new session gives the thread its real id. */
export function adoptThread(ref) {
  const thread = find(ref);
  if (!thread || !isReal(ref.sessionId) || thread.sessionId === ref.sessionId) return;
  thread.sessionId = ref.sessionId;
  save();
}

export function rekeyThread(ref, next) {
  const thread = find(ref);
  if (!thread) return;
  Object.assign(thread, next);
  save();
}

export function dropThread(ref) {
  const thread = find(ref);
  if (!thread) return;
  thread.items = [];
  save();
}

export function enqueue(ref, text) {
  let thread = find(ref);
  if (!thread) {
    thread = { provider: ref.provider, sessionId: ref.sessionId || "", items: [], paused: false };
    state.threads.push(thread);
  }
  thread.tmuxName = ref.tmuxName || thread.tmuxName || "";
  thread.cwd = ref.cwd || thread.cwd || "";
  thread.title = ref.title || thread.title || "";
  thread.items.push({ id: crypto.randomBytes(6).toString("hex"), text, atMs: Date.now() });
  save();
}

export function pauseThread(ref) {
  const thread = find(ref);
  if (!thread || thread.paused) return;
  thread.paused = true;
  save();
}

export async function changeOutbox(ref, { action, id, text, index }, hub) {
  const thread = find(ref);
  if (action === "restore") {
    enqueue(ref, String(text || ""));
    const items = find(ref).items;
    items.splice(Math.max(0, Math.min(Number(index) || 0, items.length - 1)), 0, items.pop());
    save();
    return;
  }
  if (!thread) return;
  if (action === "pause" || action === "resume") {
    thread.paused = action === "pause";
    if (!thread.paused) for (const item of thread.items) delete item.error;
    save();
    return;
  }
  const at = thread.items.findIndex((item) => item.id === id);
  const item = thread.items[at];
  if (!item || item.sending) throw new Error("This message has already been sent.");
  if (action === "remove") thread.items.splice(at, 1);
  else if (action === "hold") item.held = true;
  else if (action === "release") delete item.held;
  else if (action === "edit") {
    if (!String(text || "").trim()) throw new Error("The message is empty.");
    item.text = String(text).trim();
    delete item.held;
    delete item.error;
  } else if (action === "move") {
    thread.items.splice(at, 1);
    thread.items.splice(Math.max(0, Math.min(Number(index) || 0, thread.items.length)), 0, item);
  } else if (action === "send") {
    await deliver(thread, item, hub, true);
    return;
  } else throw new Error("Unknown queue action.");
  save();
}

async function deliver(thread, item, hub, now) {
  const key = lockKey(thread);
  if (locks.has(key)) throw new Error("Another message is being sent. Try again in a moment.");
  locks.add(key);
  item.sending = true;
  delete item.error;
  save();
  try {
    await hub.deliver(thread, item.text, now);
    thread.items = thread.items.filter((other) => other !== item);
    deliveredAt.set(thread, Date.now());
    idleSeen.delete(thread);
  } catch (err) {
    item.sending = false;
    item.error = err.message;
    if (!now) thread.paused = true;
    throw err;
  } finally {
    locks.delete(key);
    save();
  }
}

async function tick(hub) {
  for (const thread of [...state.threads]) {
    const item = thread.items[0];
    const key = lockKey(thread);
    if (!item || thread.paused || item.held || locks.has(key)) {
      idleSeen.delete(thread);
      continue;
    }
    const now = hub.readiness(thread);
    if (now !== "idle") {
      idleSeen.delete(thread);
      if (now === "busy") deliveredAt.delete(thread);
      continue;
    }
    // Two looks in a row: agents seem idle for a moment between steps. A message just sent needs time to start a turn.
    if (!idleSeen.has(thread)) {
      idleSeen.add(thread);
      continue;
    }
    if (Date.now() - (deliveredAt.get(thread) || 0) < SETTLE_MS) continue;
    await deliver(thread, item, hub, false).catch(() => {});
  }
}

/** hub: { readiness(thread) → idle | busy | sent | prompt | closed, deliver(thread, text, now) } */
export function startOutbox(hub) {
  let running = false;
  setInterval(async () => {
    if (running || !state.threads.length) return;
    running = true;
    try {
      await tick(hub);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] queue delivery failed: ${err.message}`);
    } finally {
      running = false;
    }
  }, TICK_MS).unref();
}
