import fs from "node:fs";
import { createRequire } from "node:module";
import { VAPID_SUBJECT, dataPath, ensureDataDir } from "./paths.mjs";
import { takeNotificationFor } from "./thread-activity.mjs";

const require = createRequire(import.meta.url);
const webpush = require("web-push");

const VAPID_PATH = dataPath(".vapid.json");
const SUBS_PATH = dataPath("push-subs.json");
const PROVIDER_NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity" };

function ensureVapidKeys() {
  if (fs.existsSync(VAPID_PATH)) {
    try {
      const existing = JSON.parse(fs.readFileSync(VAPID_PATH, "utf8"));
      if (existing.publicKey && existing.privateKey) return existing;
    } catch {
      // Regenerate if corrupt.
    }
  }
  ensureDataDir();
  const keys = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_PATH, JSON.stringify(keys, null, 2), { mode: 0o600 });
  fs.chmodSync(VAPID_PATH, 0o600);
  return keys;
}

const VAPID = ensureVapidKeys();
webpush.setVapidDetails(VAPID_SUBJECT, VAPID.publicKey, VAPID.privateKey);

export function getVapidPublicKey() {
  return VAPID.publicKey;
}

function readSubs() {
  try {
    const arr = JSON.parse(fs.readFileSync(SUBS_PATH, "utf8"));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveSubs(subs) {
  ensureDataDir();
  fs.writeFileSync(SUBS_PATH, JSON.stringify(subs, null, 2), { mode: 0o600 });
}

export function addSubscription(sub) {
  if (!sub?.endpoint) throw new Error("Invalid push subscription.");
  const subs = readSubs().filter((s) => s.endpoint !== sub.endpoint);
  subs.push(sub);
  saveSubs(subs);
  return subs.length;
}

export function removeSubscription(endpoint) {
  const subs = readSubs().filter((s) => s.endpoint !== endpoint);
  saveSubs(subs);
  return subs.length;
}

export function subscriptionCount() {
  return readSubs().length;
}

export async function sendPushToAll({ title, body, tag, url = "/", threadId = "", childId = "", provider = "" }) {
  const subs = readSubs();
  if (!subs.length) return { sent: 0 };
  const payload = JSON.stringify({
    title,
    body,
    tag: tag || "agent-hub",
    url,
    threadId,
    childId,
    provider,
  });
  const keep = [];
  let sent = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(sub, payload, { TTL: 300 });
        keep.push(sub);
        sent += 1;
      } catch (err) {
        if (err.statusCode !== 404 && err.statusCode !== 410) {
          keep.push(sub);
        }
      }
    }),
  );

  if (keep.length !== subs.length) {
    saveSubs(keep);
  }
  return { sent };
}

function notificationBody(thread, reason) {
  if (reason === "question") return `Needs your answer: ${thread.question || "open the thread"}`.slice(0, 180);
  return String(thread.lastLine || "").replace(/^(?:Claude|Du): /, "").replace(/[*`#]+/g, "").trim().slice(0, 180);
}

function threadUrl(thread) {
  const params = new URLSearchParams({ open: thread.id, provider: thread.provider });
  return `/?${params}`;
}

export function startCompletionWatcher(getMacSessions) {
  let running = false;

  const check = async () => {
    if (running || !subscriptionCount()) return;
    running = true;
    try {
      const now = Date.now();
      for (const thread of getMacSessions()) {
        const reason = takeNotificationFor(thread, now);
        if (!reason) continue;
        await sendPushToAll({
          title: `${PROVIDER_NAMES[thread.provider] || "Agent Hub"} · ${thread.title}`,
          body: notificationBody(thread, reason),
          tag: `${thread.provider}:${thread.id}`,
          url: threadUrl(thread),
          threadId: thread.id,
          provider: thread.provider,
        });
      }
    } catch {
      // Retry on the next poll.
    } finally {
      running = false;
    }
  };

  setTimeout(check, 3000).unref();
  const timer = setInterval(check, 8000);
  timer.unref();
  return timer;
}
