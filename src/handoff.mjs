import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SESSIONS_DIR = path.join(os.homedir(), ".claude/sessions");
const JOBS_DIR = path.join(os.homedir(), ".claude/jobs");

function isAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// Claude moves a conversation to a background job under a new session id, while the
// old process keeps its terminal and its old id with a frozen "busy" status.
export function successorSessionId(entry) {
  if (!entry?.parkedJobId || !/^[a-zA-Z0-9_-]+$/.test(entry.parkedJobId)) return null;
  const next = readJson(path.join(JOBS_DIR, entry.parkedJobId, "state.json"))?.sessionId;
  return next && next !== entry.sessionId ? next : null;
}

export function currentClaudeSessionId(sessionId) {
  if (!sessionId) return sessionId;
  let files = [];
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((file) => file.endsWith(".json"));
  } catch {
    return sessionId;
  }
  let next = null;
  for (const file of files) {
    const entry = readJson(path.join(SESSIONS_DIR, file));
    if (entry?.sessionId !== sessionId || !isAlive(entry.pid)) continue;
    const successor = successorSessionId(entry);
    if (!successor) return sessionId;
    next = successor;
  }
  return next || sessionId;
}
