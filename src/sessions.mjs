import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { successorSessionId } from "./handoff.mjs";
import { TMUX_BIN, dataPath, ensureDataDir } from "./paths.mjs";

export const TMUX = TMUX_BIN;
export const PROVIDERS = ["claude", "codex", "agy"];
const HUB_META = dataPath("session-meta.json");
const CLAUDE_SESSIONS = path.join(os.homedir(), ".claude/sessions");
const ID_RE = /^[A-Za-z0-9._-]{4,80}$/;
const CODEX_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function resumeId(provider, args) {
  const flags = {
    claude: ["--resume", "-r"],
    codex: [],
    agy: ["--conversation", "--resume", "-r"],
  }[provider];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    for (const flag of flags) {
      if (arg === flag && ID_RE.test(args[i + 1] ?? "") && !String(args[i + 1]).startsWith("-")) return args[i + 1];
      if (arg.startsWith(`${flag}=`) && ID_RE.test(arg.slice(flag.length + 1))) return arg.slice(flag.length + 1);
    }
  }
  if (provider === "codex" && args[0] === "resume") {
    return args.slice(1).find((arg) => CODEX_ID_RE.test(arg)) || null;
  }
  return null;
}

export function tmuxName(provider, id) {
  return `${provider}-${String(id).slice(0, 6).toLowerCase()}`;
}

function processes() {
  const rows = new Map();
  for (const line of run("ps", ["-Ao", "pid=,ppid=,command="]).split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (m) rows.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), command: m[3] });
  }
  return rows;
}

function paneSessions() {
  const panes = new Map();
  for (const line of run(TMUX, ["list-panes", "-a", "-F", "#{pane_pid} #{session_name}"]).split("\n")) {
    const [pid, name] = line.trim().split(" ");
    if (pid && name) panes.set(Number(pid), name);
  }
  return panes;
}

function tmuxOf(pid, rows, panes) {
  let current = pid;
  for (let i = 0; i < 20 && current > 1; i += 1) {
    if (panes.has(current)) return panes.get(current);
    current = rows.get(current)?.ppid ?? 0;
  }
  return null;
}

function binaryOf(command) {
  const first = command.trim().split(/\s+/)[0] ?? "";
  return path.basename(first);
}

const codexProcessSessions = new Map();

export function codexOpenSession(pid) {
  const now = Date.now();
  const cached = codexProcessSessions.get(pid);
  if (cached && now - cached.at < 3000) return cached.id;
  let db;
  let id = null;
  try {
    const file = path.join(os.homedir(), ".codex/logs_2.sqlite");
    if (!fs.existsSync(file)) return null;
    db = new DatabaseSync(file, { readOnly: true });
    id =
      db
        .prepare(`
      SELECT thread_id FROM logs
      WHERE ts >= ? AND process_uuid LIKE ? AND target = 'codex_core::shell_snapshot'
        AND thread_id IS NOT NULL
      ORDER BY ts DESC, ts_nanos DESC LIMIT 1
    `)
        .get(Math.floor(now / 1000) - 14 * 86400, `pid:${Number(pid)}:%`)?.thread_id || null;
  } catch {
    // A newer Codex version may use a different log database.
  } finally {
    db?.close();
  }
  for (const [key, entry] of codexProcessSessions) {
    if (now - entry.at > 60_000) codexProcessSessions.delete(key);
  }
  codexProcessSessions.set(pid, { at: now, id });
  return id;
}

function claudeRegistry() {
  const byPid = new Map();
  let files = [];
  try {
    files = fs.readdirSync(CLAUDE_SESSIONS).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return byPid;
  }
  for (const file of files) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(CLAUDE_SESSIONS, file), "utf8"));
      if (info.sessionId && alive(info.pid)) {
        byPid.set(info.pid, { sessionId: successorSessionId(info) || info.sessionId, bgJob: info.kind === "bg" ? info.jobId || null : null });
      }
    } catch {
      continue;
    }
  }
  return byPid;
}

function providerOfCommand(command) {
  const bin = binaryOf(command);
  if (PROVIDERS.includes(bin)) return bin;
  if (/^\d+\.\d+\.\d+/.test(bin) && String(command || "").includes("/claude/")) return "claude";
  return null;
}

export function liveHolderIndex() {
  const rows = processes();
  const panes = paneSessions();
  const claude = claudeRegistry();
  const codexCache = new Map();
  const byKey = new Map();
  const liveTmuxAgents = new Map();

  for (const row of rows.values()) {
    const provider = providerOfCommand(row.command);
    if (!provider) continue;
    const tmux = tmuxOf(row.pid, rows, panes);
    if (tmux) {
      if (!liveTmuxAgents.has(tmux)) liveTmuxAgents.set(tmux, []);
      liveTmuxAgents.get(tmux).push({ pid: row.pid, provider });
    }
    const args = row.command.trim().split(/\s+/).slice(1);
    let held = resumeId(provider, args);
    const registered = provider === "claude" ? claude.get(row.pid) : null;
    if (registered) held = registered.sessionId;
    if (provider === "codex" && !/^(app-server|exec|review|mcp|queue|archive|delete)\b/.test(args[0] || "")) {
      if (!codexCache.has(row.pid)) codexCache.set(row.pid, codexOpenSession(row.pid));
      held = codexCache.get(row.pid) || held;
    }
    if (!held) continue;
    const key = `${provider}:${held}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ pid: row.pid, tmux, bgJob: tmux ? null : registered?.bgJob ?? null });
  }

  for (const [tmuxSession, meta] of Object.entries(readHubMeta())) {
    if (!meta?.sessionId || !PROVIDERS.includes(meta.provider)) continue;
    const procs = liveTmuxAgents.get(tmuxSession);
    if (!procs?.length) continue;
    const match = procs.find((p) => p.provider === meta.provider);
    if (!match) continue;
    const key = `${meta.provider}:${meta.sessionId}`;
    const list = byKey.get(key) ?? [];
    if (!list.some((item) => item.tmux === tmuxSession)) {
      list.push({ pid: match.pid, tmux: tmuxSession });
      byKey.set(key, list);
    }
  }

  return (provider, id) => byKey.get(`${provider}:${id}`) ?? [];
}

export function liveHolders(provider, id) {
  return liveHolderIndex()(provider, id);
}

export function describeHolder(holder) {
  if (holder.tmux) return `tmux session ${holder.tmux}`;
  if (holder.bgJob) return `Claude background session ${holder.bgJob} (claude attach ${holder.bgJob})`;
  return `a terminal outside tmux (pid ${holder.pid})`;
}

export function readHubMeta() {
  try {
    return JSON.parse(fs.readFileSync(HUB_META, "utf8"));
  } catch {
    return {};
  }
}

export function saveHubMeta(name, meta) {
  const all = readHubMeta();
  const prev = all[name] ?? {};
  const next = { ...prev, ...meta };
  if (meta.title === undefined && prev.title) next.title = prev.title;
  all[name] = next;
  ensureDataDir();
  fs.writeFileSync(HUB_META, `${JSON.stringify(all, null, 2)}\n`);
}

export function removeHubMeta(name) {
  const all = readHubMeta();
  if (!(name in all)) return;
  delete all[name];
  ensureDataDir();
  fs.writeFileSync(HUB_META, `${JSON.stringify(all, null, 2)}\n`);
}

export function tmuxSessionExists(name) {
  return run(TMUX, ["list-sessions", "-F", "#{session_name}"]).split("\n").includes(name);
}

function terminalOpen() {
  try {
    fs.closeSync(fs.openSync("/dev/tty", "r+"));
    return true;
  } catch {
    return false;
  }
}

function tmuxSessionField(filter, format) {
  return run(TMUX, ["list-sessions", "-f", filter, "-F", format]).trim().split("\n")[0];
}

export function attachTmuxSession(name) {
  if (process.env.TMUX) {
    const ran = spawnSync(TMUX, ["switch-client", "-t", name], { stdio: "inherit" });
    process.exit(ran.status ?? 0);
  }
  const sessionId = tmuxSessionField(`#{==:#{session_name},${name}}`, "#{session_id}");
  process.on("SIGHUP", () => {});
  const ran = spawnSync(TMUX, ["attach-session", "-t", name], { stdio: "inherit" });
  if (sessionId && !terminalOpen()) {
    const currentName = tmuxSessionField(`#{==:#{session_id},${sessionId}}`, "#{session_name}");
    const otherClients = run(TMUX, ["list-clients", "-t", sessionId, "-F", "#{client_tty}"]).trim();
    if (currentName && !otherClients) {
      run(TMUX, ["kill-session", "-t", sessionId]);
      removeHubMeta(currentName);
    }
  }
  process.exit(ran.status ?? 0);
}

export function currentTmuxSession() {
  if (!process.env.TMUX) return null;
  const name = run(TMUX, ["display-message", "-p", "#S"]).trim();
  return name || null;
}

export function listTmuxSessions() {
  const out = run(TMUX, [
    "list-sessions",
    "-F",
    "#{session_name}\t#{session_attached}\t#{session_activity}\t#{pane_current_path}",
  ]).trim();
  if (!out) return [];
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, attached, activity, cwd] = line.split("\t");
      return {
        name,
        attached: Number(attached) > 0,
        activityMs: (Number(activity) || 0) * 1000,
        cwd: cwd || "",
      };
    })
    .sort((a, b) => b.activityMs - a.activityMs);
}

export function extractModelAndEffort(provider, args) {
  let model = null;
  let effort = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = String(args[i] ?? "");
    const next = args[i + 1];
    if ((arg === "--model" || arg === "-m") && next && !String(next).startsWith("-")) {
      model = String(next);
      i += 1;
      continue;
    }
    if (arg.startsWith("--model=")) {
      model = arg.slice("--model=".length);
      continue;
    }
    if (arg === "--effort" && next && !String(next).startsWith("-")) {
      effort = String(next);
      i += 1;
      continue;
    }
    if (arg.startsWith("--effort=")) {
      effort = arg.slice("--effort=".length);
      continue;
    }
    if (provider === "codex" && (arg === "-c" || arg === "--config") && next) {
      const match = String(next).match(/^model_reasoning_effort\s*=\s*"?([a-zA-Z0-9_-]+)"?$/);
      if (match) effort = match[1];
      i += 1;
    }
  }
  return { model, effort };
}
