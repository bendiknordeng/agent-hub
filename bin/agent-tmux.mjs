#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  PROVIDERS,
  TMUX,
  attachTmuxSession,
  codexOpenSession,
  describeHolder,
  extractModelAndEffort,
  liveHolders,
  readHubMeta,
  removeHubMeta,
  resumeId,
  saveHubMeta,
  tmuxName,
  tmuxSessionExists,
} from "../src/sessions.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLAUDE_SESSIONS = path.join(os.homedir(), ".claude/sessions");
const AGY_DB = path.join(os.homedir(), ".gemini/antigravity-cli/conversation_summaries.db");
const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
const [command, provider, ...args] = process.argv.slice(2);

if (!PROVIDERS.includes(provider)) {
  console.error(`agent-tmux: unknown provider ${provider}`);
  process.exit(2);
}

function panePid(name) {
  const out = spawnSync(TMUX, ["list-panes", "-t", name, "-F", "#{pane_pid}"], { encoding: "utf8" });
  return Number((out.stdout ?? "").trim().split("\n")[0]) || 0;
}

function descendants(pid) {
  const out = spawnSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" }).stdout ?? "";
  const children = new Map();
  for (const line of out.split("\n")) {
    const [p, pp] = line.trim().split(/\s+/).map(Number);
    if (!p) continue;
    if (!children.has(pp)) children.set(pp, []);
    children.get(pp).push(p);
  }
  const found = [];
  const queue = [pid];
  while (queue.length > 0) {
    const next = queue.shift();
    for (const child of children.get(next) ?? []) {
      found.push(child);
      queue.push(child);
    }
  }
  return found;
}

function discoverNewAgyId(startedAtMs) {
  if (!fs.existsSync(AGY_DB)) return null;
  let db = null;
  try {
    db = new DatabaseSync(AGY_DB, { open: true, readOnly: true });
    const rows = db
      .prepare(
        "SELECT conversation_id, last_modified_time FROM conversation_summaries WHERE parent_conversation_id = '' ORDER BY last_modified_time DESC LIMIT 10",
      )
      .all();
    const meta = readHubMeta();
    const claimed = new Set(Object.values(meta).map((m) => m?.sessionId).filter(Boolean));
    for (const row of rows) {
      const id = String(row.conversation_id || "");
      if (!id || claimed.has(id)) continue;
      const modifiedMs = Date.parse(String(row.last_modified_time || ""));
      if (!Number.isFinite(modifiedMs) || modifiedMs < startedAtMs - 2000) continue;
      if (tmuxSessionExists(tmuxName("agy", id))) continue;
      return id;
    }
  } catch {
    return null;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close errors.
      }
    }
  }
  return null;
}

function discoverId(name, startedAtMs) {
  const root = panePid(name);
  if (!root) return null;
  for (const pid of descendants(root)) {
    if (provider === "claude") {
      try {
        const info = JSON.parse(fs.readFileSync(path.join(CLAUDE_SESSIONS, `${pid}.json`), "utf8"));
        if (info.sessionId) return info.sessionId;
      } catch {
        continue;
      }
    }
    const cmd = spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout?.trim() ?? "";
    const commandName = path.basename(cmd.split(/\s+/)[0] || "");
    if (provider === "codex" && commandName !== "codex") continue;
    const fromArgs = resumeId(provider, cmd.split(/\s+/).slice(1));
    if (provider === "codex") {
      const id = codexOpenSession(pid) || fromArgs;
      if (id) return id;
    } else if (fromArgs) {
      return fromArgs;
    }
  }
  if (provider === "agy" && startedAtMs) {
    return discoverNewAgyId(startedAtMs);
  }
  return null;
}

if (command === "link") {
  const [name, cwd, startedAtStr, nameOption] = args;
  const startedAtMs = Number(startedAtStr) || Date.now();
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline && tmuxSessionExists(name)) {
    const id = discoverId(name, startedAtMs);
    if (id) {
      const prevMeta = readHubMeta()[name] ?? {};
      const canonical = tmuxName(provider, id);
      let final = name;
      if (nameOption !== "--keep-name" && canonical !== name && !tmuxSessionExists(canonical)) {
        spawnSync(TMUX, ["rename-session", "-t", name, canonical]);
        final = canonical;
      }
      if (final !== name) removeHubMeta(name);
      const nextMeta = { ...prevMeta, provider, sessionId: id, cwd };
      if (nextMeta.title === name) delete nextMeta.title;
      saveHubMeta(final, nextMeta);
      process.exit(0);
    }
    const pollMs = Date.now() - startedAtMs < 30_000 ? 500 : 2000;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  process.exit(0);
}

if (command !== "run") {
  console.error("Usage: agent-tmux run <claude|codex|agy> [args...]");
  process.exit(2);
}

const MENU = path.join(__dirname, "agents.mjs");

function resumeIntent(rawArgs) {
  if (provider === "claude") {
    if (rawArgs.some((a) => a === "-c" || a === "--continue")) return "last";
    const i = rawArgs.findIndex((a) => a === "--resume" || a === "-r");
    if (i >= 0 && !resumeId(provider, rawArgs)) return "pick";
  } else if (provider === "codex") {
    if (rawArgs[0] === "resume" && !resumeId(provider, rawArgs)) return rawArgs.includes("--last") ? "last" : "pick";
  } else if (provider === "agy") {
    if (rawArgs.includes("--continue")) return "last";
    const i = rawArgs.findIndex((a) => a === "--resume" || a === "--conversation" || a === "-r");
    if (i >= 0 && !resumeId(provider, rawArgs)) return "pick";
  }
  return null;
}

const intent = resumeIntent(args);
if (intent) {
  const ran = spawnSync(process.execPath, [MENU, intent, provider], { stdio: "inherit" });
  process.exit(ran.status ?? 0);
}

const id = resumeId(provider, args);
if (id) {
  const holders = liveHolders(provider, id);
  const inTmux = holders.find((h) => h.tmux);
  if (inTmux) attachTmuxSession(inTmux.tmux);
  if (holders.length > 0) {
    console.error(
      `This conversation is already open in ${holders.map(describeHolder).join(", ")}. Close it there or continue in that window.`,
    );
    process.exit(1);
  }
}

const name = id ? tmuxName(provider, id) : `${provider}-${crypto.randomBytes(3).toString("hex")}`;
if (tmuxSessionExists(name)) attachTmuxSession(name);

const cwd = process.cwd();
const startedAtMs = Date.now();
const inner = `${provider} ${args.map(quote).join(" ")}`.trim();
const tmuxCreateArgs = ["new-session", "-d", "-s", name, "-c", cwd];
if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  tmuxCreateArgs.push("-e", `CLAUDE_CODE_OAUTH_TOKEN=${process.env.CLAUDE_CODE_OAUTH_TOKEN}`);
}
tmuxCreateArgs.push("env", "AGENT_TMUX_INNER=1", "zsh", "-ic", inner);

const created = spawnSync(TMUX, tmuxCreateArgs, { stdio: "inherit" });
if (created.status !== 0) process.exit(created.status ?? 1);

const { model, effort } = extractModelAndEffort(provider, args);
const title = process.env.AGENT_TMUX_TITLE || undefined;
const initialMeta = { provider, cwd };
if (id) initialMeta.sessionId = id;
if (title) initialMeta.title = title;
if (model) initialMeta.model = model;
if (effort) initialMeta.effort = effort;
saveHubMeta(name, initialMeta);

if (!id) {
  const linker = spawn(
    process.execPath,
    [__filename, "link", provider, name, cwd, String(startedAtMs)],
    { detached: true, stdio: "ignore" },
  );
  linker.unref();
}
attachTmuxSession(name);
