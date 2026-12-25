#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverAllMacSessions, readAgyChat, readClaudeChat, readCodexChat } from "../src/discovery.mjs";
import { agyModelArg } from "../src/models.mjs";
import { openSessionTab, showSession } from "../src/ghostty.mjs";
import { lostSessions } from "../src/open-sessions.mjs";
import { CAFFEINATE_BIN, PORT, dataPath, ensureDataDir } from "../src/paths.mjs";
import {
  TMUX,
  attachTmuxSession,
  currentTmuxSession,
  listTmuxSessions,
  liveHolderIndex,
  readHubMeta,
  removeHubMeta,
  saveHubMeta,
  tmuxName,
  tmuxSessionExists,
} from "../src/sessions.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LAUNCHER = path.join(__dirname, "agent-tmux.mjs");
const HUB_BIN = path.join(__dirname, "hub.mjs");
const USAGE_BIN = path.join(__dirname, "model-usage.mjs");
const HUB_STATE = dataPath("state.json");

const AGENT = { claude: "Claude", codex: "Codex", agy: "agy" };
const PROVIDER_ALIAS = {
  c: "claude",
  claude: "claude",
  x: "codex",
  codex: "codex",
  z: "agy",
  agy: "agy",
  antigravity: "agy",
};
const COLOR = { claude: "\x1b[38;5;173m", codex: "\x1b[38;5;75m", agy: "\x1b[38;5;141m" };
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (color ? `${code}${text}${RESET}` : text);

const EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);
const MODEL_SHORTHAND =
  /^(opus|sonnet|haiku|fable|auto|claude-[a-z0-9._-]+|gpt-[a-z0-9._-]+|o[134][a-z0-9._-]*|codex[a-z0-9._-]*|gemini-[a-z0-9._-]+)$/i;

function resolveProvider(input) {
  if (!input) return null;
  return PROVIDER_ALIAS[String(input).toLowerCase()] ?? null;
}

function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

function width(text, n) {
  const plain = String(text ?? "");
  return plain.length > n ? `${plain.slice(0, n - 1)}…` : plain.padEnd(n);
}

function threadRank(t) {
  if (t.tmux) return 0;
  if (t.outside || t.bgJob || t.status === "active") return 1;
  return 2;
}

function threads(providerFilter = null) {
  const found = discoverAllMacSessions({ limit: 80, provider: providerFilter }).filter((t) => {
    if (!AGENT[t.provider]) return false;
    if (providerFilter && t.provider !== providerFilter) return false;
    return true;
  });
  const holdersFor = liveHolderIndex();
  for (const t of found) {
    const holders = t.id ? holdersFor(t.provider, t.id) : [];
    t.tmux = holders.find((h) => h.tmux)?.tmux ?? null;
    t.outside = holders.some((h) => !h.tmux && !h.bgJob);
    t.bgJob = holders.find((h) => h.bgJob)?.bgJob ?? null;
  }
  return found.sort((a, b) => threadRank(a) - threadRank(b) || (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
}

function state(t) {
  if (t.tmux) return paint(GREEN, "● tmux ");
  if (t.outside || t.bgJob) return paint(YELLOW, "● open ");
  return paint(DIM, "○ idle ");
}

function row(t, i) {
  const agent = paint(COLOR[t.provider] ?? "", width(AGENT[t.provider], 6));
  return [
    paint(BOLD, String(i + 1).padStart(2)),
    state(t),
    agent,
    width(t.modelLabel || t.model || "", 22),
    width(t.title || "", 58),
    paint(DIM, width(t.cwd || "", 14)),
    paint(DIM, ago(t.updatedAtMs).padStart(6)),
  ].join("  ");
}

function subagentRow(c) {
  const dot = c.status === "active" ? paint(GREEN, "●") : paint(DIM, "○");
  return [
    "     ↳",
    `${dot} sub `,
    paint(DIM, width(c.kind || "sub", 6)),
    width(c.modelLabel || c.model || "", 22),
    width(c.title || "", 58),
    paint(DIM, width(c.cwd || "", 14)),
    paint(DIM, ago(c.updatedAtMs).padStart(6)),
  ].join("  ");
}

function printList(all, providerFilter = null) {
  if (all.length === 0) {
    const label = providerFilter ? `${AGENT[providerFilter]} threads` : "threads";
    console.log(`No ${label} found.`);
    return;
  }
  console.log(paint(DIM, "  #  status   agent   model                   title"));
  all.forEach((t, i) => {
    console.log(row(t, i));
    if (Array.isArray(t.children)) {
      for (const c of t.children) {
        if (c.kind !== "task") console.log(subagentRow(c));
      }
    }
  });
  console.log(paint(DIM, "\na  menu · a <#>  open · c/x/z  new session · cr/xr/zr  resume · a help"));
}

function find(all, key) {
  if (!key) return null;
  if (/^\d+$/.test(key)) return all[Number(key) - 1] ?? null;
  const lower = key.toLowerCase();
  return all.find((t) => String(t.id).toLowerCase().startsWith(lower) || t.tmux === key) ?? null;
}

function resumeArgsForThread(t) {
  if (t.provider === "claude") return ["--resume", t.id];
  if (t.provider === "codex") return ["resume", t.id];
  return ["--conversation", t.id];
}

function rawResumeArgs(provider, args) {
  const first = args[0] ?? "";
  if (provider === "claude") {
    if (first === "--resume" || first === "-r") return args;
    return ["--resume", ...args];
  }
  if (provider === "codex") {
    if (first === "resume") return args;
    return ["resume", ...args];
  }
  if (first === "--conversation" || first === "--resume" || first === "-r") return args;
  return ["--conversation", ...args];
}

function modelArgs(provider, model, effort) {
  const args = [];
  if (provider === "claude") {
    if (model) args.push("--model", model);
    if (effort) args.push("--effort", effort);
  } else if (provider === "codex") {
    if (model) args.push("-m", model);
    if (effort) args.push("-c", `model_reasoning_effort="${effort}"`);
  } else {
    if (model) {
      args.push("--model", agyModelArg(model, effort));
    }
    if (effort) args.push("--effort", effort);
  }
  return args;
}

function resolveLaunchArgs(provider, rawArgs) {
  if (rawArgs.length === 0) return [];
  if (rawArgs[0].startsWith("-")) return rawArgs;
  if (rawArgs.length === 1) {
    const token = rawArgs[0];
    if (EFFORTS.has(token.toLowerCase())) return modelArgs(provider, null, token.toLowerCase());
    if (MODEL_SHORTHAND.test(token)) return modelArgs(provider, token, null);
    return rawArgs;
  }
  if (rawArgs.length === 2 && MODEL_SHORTHAND.test(rawArgs[0]) && EFFORTS.has(rawArgs[1].toLowerCase())) {
    return modelArgs(provider, rawArgs[0], rawArgs[1].toLowerCase());
  }
  return rawArgs;
}

function launch(provider, args, title = "") {
  const env = { ...process.env };
  if (title) env.AGENT_TMUX_TITLE = title;
  else delete env.AGENT_TMUX_TITLE;
  const ran = spawnSync(process.execPath, [LAUNCHER, "run", provider, ...args], { stdio: "inherit", env });
  process.exit(ran.status ?? 0);
}

function attachBackgroundInTmux(t) {
  const name = tmuxName("claude", t.id);
  if (tmuxSessionExists(name)) attachTmuxSession(name);
  const wanted = (t.rawCwd || "").replace(/^~/, os.homedir());
  const cwd = wanted && fs.existsSync(wanted) ? wanted : os.homedir();
  const createArgs = ["new-session", "-d", "-s", name, "-c", cwd];
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    createArgs.push("-e", `CLAUDE_CODE_OAUTH_TOKEN=${process.env.CLAUDE_CODE_OAUTH_TOKEN}`);
  }
  createArgs.push("env", "AGENT_TMUX_INNER=1", "zsh", "-ic", `claude attach '${t.bgJob}'`);
  const created = spawnSync(TMUX, createArgs, { stdio: "inherit" });
  if (created.status !== 0) process.exit(created.status ?? 1);
  const meta = { provider: "claude", cwd, sessionId: t.id };
  if (t.title) meta.title = t.title;
  saveHubMeta(name, meta);
  attachTmuxSession(name);
}

function open(t) {
  if (t.tmux) attachTmuxSession(t.tmux);
  if (t.bgJob && t.provider === "claude" && !t.outside) attachBackgroundInTmux(t);
  if (t.outside) {
    console.error("This thread is open in a terminal outside tmux. Close it there first so `a` can open it inside tmux.");
    process.exit(1);
  }
  if (t.rawCwd) {
    const dir = t.rawCwd.replace(/^~/, os.homedir());
    if (fs.existsSync(dir)) process.chdir(dir);
  }
  launch(t.provider, resumeArgsForThread(t), t.title || "");
}

function killTmuxSession(name) {
  const ran = spawnSync(TMUX, ["kill-session", "-t", name], { stdio: "inherit" });
  removeHubMeta(name);
  return ran.status === 0;
}

const NEW_ROWS = [
  ["claude", "+ new Claude session"],
  ["codex", "+ new Codex session"],
  ["agy", "+ new Antigravity session"],
];

function pick(initialAll, providerFilter = null) {
  let all = initialAll;
  while (true) {
    const rows = all.map((t, i) =>
      [row(t, i), String(i + 1), t.provider, t.id, t.rawCwd || "", t.filePath || "", t.tmux || ""].join("\t"),
    );
    const newChoices = providerFilter ? NEW_ROWS.filter(([p]) => p === providerFilter) : NEW_ROWS;
    for (const [provider, label] of newChoices) {
      rows.push([paint(COLOR[provider], `    ${label}`), `new:${provider}`, provider, "", "", "", ""].join("\t"));
    }
    const prompt = providerFilter ? `${AGENT[providerFilter]} › ` : "thread › ";
    const ran = spawnSync(
      "fzf",
      [
        "--ansi",
        "--reverse",
        "--height=100%",
        "--delimiter=\t",
        "--with-nth=1",
        "--no-sort",
        `--prompt=${prompt}`,
        "--header=Enter attach/open · Ctrl-X close tmux session · type to filter · Esc cancel",
        "--expect=ctrl-x",
        "--preview",
        `${process.execPath} ${__filename} preview {3} {4} {5} {6} {7}`,
        "--preview-window=down,45%,wrap",
      ],
      { input: rows.join("\n"), stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" },
    );
    const lines = (ran.stdout ?? "").replace(/\n$/, "").split("\n");
    const pressed = lines[0] ?? "";
    const selected = lines[1] ?? "";
    if (!selected) return;
    const fields = selected.split("\t");
    const key = fields[1];
    if (!key) return;
    if (pressed === "ctrl-x") {
      if (!key.startsWith("new:")) {
        const chosen = all[Number(key) - 1];
        if (chosen?.tmux) {
          killTmuxSession(chosen.tmux);
          all = threads(providerFilter);
        }
      }
      continue;
    }
    if (key.startsWith("new:")) launch(key.slice(4), []);
    open(all[Number(key) - 1]);
  }
}

function preview([provider, id, cwd, filePath, tmux]) {
  if (!id) {
    console.log("Starts a new tmux session in the current directory.");
    return;
  }
  if (tmux) {
    const pane = spawnSync(TMUX, ["capture-pane", "-p", "-t", tmux, "-S", "-60"], { encoding: "utf8" }).stdout ?? "";
    console.log(pane.replace(/\n+$/, "").split("\n").slice(-40).join("\n"));
    return;
  }
  const readers = {
    claude: () => readClaudeChat(cwd, id, filePath || undefined, 6),
    codex: () => readCodexChat(id, 6),
    agy: () => readAgyChat(id, 6),
  };
  const read = readers[provider];
  const chat = read ? read() : { messages: [] };
  for (const m of (chat.messages ?? []).slice(-6)) {
    const who = m.role === "user" ? paint(BOLD, "You") : paint(COLOR[provider] ?? "", AGENT[provider]);
    console.log(`${who}: ${String(m.text ?? "").trim().slice(0, 600)}\n`);
  }
}

function handleResume(provider, args) {
  if (args.length === 0) {
    const filtered = threads(provider);
    if (!process.stdout.isTTY) {
      printList(filtered, provider);
      return;
    }
    pick(filtered, provider);
    return;
  }
  if (args.length === 1 && ["--last", "-l", "--continue", "-c", "last"].includes(args[0])) {
    const filtered = threads(provider);
    if (filtered.length === 0) {
      console.error(`No ${AGENT[provider]} threads found.`);
      process.exit(1);
    }
    open(filtered[0]);
  }
  if (args.length === 1 && !args[0].startsWith("-")) {
    const filtered = threads(provider);
    const hit = find(filtered, args[0]);
    if (hit) open(hit);
  }
  launch(provider, rawResumeArgs(provider, args));
}

function handleTmuxList() {
  const sessions = listTmuxSessions();
  if (sessions.length === 0) {
    console.log("No active tmux sessions.");
    return;
  }
  const meta = readHubMeta();
  const byTmux = new Map();
  for (const t of threads()) {
    if (t.tmux) byTmux.set(t.tmux, t);
  }
  console.log(paint(DIM, "session          status     model                   title                                      last"));
  for (const s of sessions) {
    const thread = byTmux.get(s.name);
    const title = thread?.title || meta[s.name]?.title || "";
    const model = thread?.modelLabel || "";
    const status = s.attached ? paint(GREEN, "● attached ") : paint(DIM, "○ detached ");
    console.log(
      [
        paint(BOLD, width(s.name, 16)),
        status,
        width(model, 22),
        width(title, 42),
        paint(DIM, ago(s.activityMs).padStart(6)),
      ].join("  "),
    );
    if (Array.isArray(thread?.children)) {
      for (const c of thread.children) {
        if (c.kind === "task") continue;
        const dot = c.status === "active" ? paint(GREEN, "●") : paint(DIM, "○");
        console.log(
          [
            "  ↳ subagent    ",
            `${dot} ${width(c.status === "active" ? "active" : "done", 9)}`,
            width(c.modelLabel || "", 22),
            width(c.title || "", 42),
            paint(DIM, ago(c.updatedAtMs).padStart(6)),
          ].join("  "),
        );
      }
    }
  }
}

function handleKill(target) {
  if (!target) {
    const sessions = listTmuxSessions();
    if (sessions.length === 0) {
      console.log("No active tmux sessions to close.");
      return;
    }
    if (!process.stdout.isTTY) {
      console.error("Usage: a kill <#|id|tmux|.>");
      process.exit(2);
    }
    const meta = readHubMeta();
    const lines = sessions.map((s) => `${width(s.name, 18)}  ${width(meta[s.name]?.title || "", 44)}\t${s.name}`);
    const ran = spawnSync(
      "fzf",
      ["--reverse", "--height=45%", "--delimiter=\t", "--with-nth=1", "--prompt=close session › "],
      { input: lines.join("\n"), stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" },
    );
    const chosen = (ran.stdout ?? "").trim().split("\t")[1];
    if (!chosen) return;
    if (killTmuxSession(chosen)) console.log(`Closed ${chosen}.`);
    return;
  }

  let sessionName = null;
  if (target === "." || target === "--current") {
    sessionName = currentTmuxSession();
  } else if (tmuxSessionExists(target)) {
    sessionName = target;
  } else {
    const hit = find(threads(), target);
    if (hit?.tmux) sessionName = hit.tmux;
  }

  if (!sessionName) {
    console.error(`No running tmux session found for "${target}".`);
    process.exit(1);
  }
  if (killTmuxSession(sessionName)) console.log(`Closed ${sessionName}.`);
}

function seenAtBySession() {
  const out = spawnSync(TMUX, ["list-sessions", "-F", "#{session_name}\t#{@seen_at}"], { encoding: "utf8" }).stdout ?? "";
  return new Map(
    out.split("\n").filter(Boolean).map((line) => {
      const [name, seenAt] = line.split("\t");
      return [name, (Number(seenAt) || 0) * 1000];
    }),
  );
}

/** Agents with a question come first, then finished ones you have not looked at, longest wait first. */
function waitingSessions(threads, current) {
  const seenAt = seenAtBySession();
  const seen = (t) => seenAt.get(t.tmuxName) ?? 0;
  const candidates = threads.filter(
    (t) => t.kind === "main" && !t.hidden && t.tmuxName !== current && seenAt.has(t.tmuxName),
  );
  const asking = candidates.filter((t) => typeof t.question === "string").sort((a, b) => seen(a) - seen(b));
  const finished = candidates
    .filter((t) => typeof t.question !== "string" && !t.working && t.readyAtMs > seen(t))
    .sort((a, b) => a.readyAtMs - b.readyAtMs);
  return [...asking, ...finished];
}

async function handleNext(args) {
  const from = args[0] === "--from" ? args[1] : "";
  const say = (text) => {
    if (from) spawnSync(TMUX, ["display-message", "-d", "2500", text]);
    else console.log(text);
  };
  let threads;
  try {
    const token = fs.readFileSync(dataPath(".token"), "utf8").trim();
    const res = await fetch(`http://127.0.0.1:${PORT}/api/threads`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(String(res.status));
    threads = (await res.json()).threads;
  } catch {
    say("Agent Hub is not answering. Run: hub start");
    return;
  }
  const next = waitingSessions(threads, from || currentTmuxSession())[0];
  if (!next) {
    say("No agents are waiting for you.");
    return;
  }
  if (!showSession(next.tmuxName)) {
    say("Could not open the tab in Ghostty.");
    return;
  }
  spawnSync(TMUX, ["set-option", "-t", next.tmuxName, "@seen_at", String(Math.floor(Date.now() / 1000))]);
}

async function handleRestore(args) {
  let lost = lostSessions();
  if (lost.length === 0) {
    console.log("No agents to restore.");
    return;
  }
  const label = (s) => `${width(AGENT[s.provider], 8)} ${width(s.title, 70)} ${ago(s.lostAtMs)}`;
  if (args[0] !== "--all") {
    if (!process.stdout.isTTY) {
      for (const s of lost) console.log(label(s));
      return;
    }
    const ran = spawnSync(
      "fzf",
      ["--multi", "--reverse", "--height=60%", "--delimiter=\t", "--with-nth=1", "--sync", "--bind=start:select-all",
        "--prompt=restore › ", "--header=Enter opens the marked agents · Tab marks or unmarks · Esc cancel"],
      { input: lost.map((s, i) => `${label(s)}\t${i}`).join("\n"), stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" },
    );
    const chosen = (ran.stdout ?? "").split("\n").filter(Boolean).map((line) => Number(line.split("\t")[1]));
    lost = chosen.map((i) => lost[i]);
  }
  const { resumeExternalSession } = await import("../src/tmux.mjs");
  for (const s of lost) {
    try {
      const { name } = resumeExternalSession({ provider: s.provider, sessionId: s.id, cwd: s.cwd, title: s.title });
      const tab = openSessionTab(name);
      console.log(`${paint(GREEN, "●")} ${s.title}${tab ? "" : " (running, but the tab did not open)"}`);
    } catch (err) {
      console.error(`${paint(YELLOW, "!")} ${s.title}: ${err.message}`);
    }
  }
}

function runNodeScript(scriptPath, args, fallbackName) {
  if (!fs.existsSync(scriptPath)) {
    console.error(`Could not find ${fallbackName} (${scriptPath}).`);
    process.exit(1);
  }
  const ran = spawnSync(process.execPath, [scriptPath, ...args], { stdio: "inherit" });
  process.exit(ran.status ?? 0);
}

function readHubState() {
  try {
    return JSON.parse(fs.readFileSync(HUB_STATE, "utf8"));
  } catch {
    return {};
  }
}

function saveHubState(stateObj) {
  ensureDataDir();
  fs.writeFileSync(HUB_STATE, JSON.stringify(stateObj, null, 2));
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readSleepDisabled() {
  const out = spawnSync("pmset", ["-g"], { encoding: "utf8" }).stdout ?? "";
  const m = out.match(/SleepDisabled\s+(\d+)/);
  return m ? m[1] === "1" : false;
}

function readPowerSource() {
  const out = spawnSync("pmset", ["-g", "batt"], { encoding: "utf8" }).stdout ?? "";
  return out.includes("AC Power") ? "AC Power" : "Battery";
}

function handleAwake(sub, arg) {
  const st = readHubState();
  if (sub === "lid") {
    const currentlyDisabled = readSleepDisabled();
    let next;
    if (arg === "on") next = true;
    else if (arg === "off") next = false;
    else next = !currentlyDisabled;
    const ran = spawnSync("sudo", ["pmset", "-a", "disablesleep", next ? "1" : "0"], { stdio: "inherit" });
    if (ran.status !== 0) process.exit(ran.status ?? 1);
    if (next) console.log("Lid-closed sleep disabled (disablesleep=1). Re-enable before putting the laptop in a bag.");
    else console.log("Normal sleep restored (disablesleep=0).");
    return;
  }

  if (sub === "on") {
    if (isPidAlive(st.caffeinatePid)) {
      console.log(`AC wake lock is already running (PID ${st.caffeinatePid}).`);
      return;
    }
    const caffArgs = isPidAlive(st.serverPid) ? ["-s", "-w", String(st.serverPid)] : ["-s"];
    const child = spawn(CAFFEINATE_BIN, caffArgs, { detached: true, stdio: "ignore" });
    child.unref();
    saveHubState({ ...st, caffeinatePid: child.pid });
    console.log(`AC wake lock enabled (caffeinate -s, PID ${child.pid}). The display can still turn off.`);
    return;
  }

  if (sub === "off") {
    if (isPidAlive(st.caffeinatePid)) {
      try {
        process.kill(st.caffeinatePid, "SIGTERM");
      } catch {
        // Ignore if already exited.
      }
      saveHubState({ ...st, caffeinatePid: null });
      console.log("AC wake lock disabled.");
    } else {
      console.log("AC wake lock was already off.");
    }
    return;
  }

  const caffUp = isPidAlive(st.caffeinatePid);
  const lidDisabled = readSleepDisabled();
  console.log(`Power source:     ${readPowerSource()}`);
  console.log(`Awake on AC:      ${caffUp ? paint(GREEN, `on (caffeinate -s, PID ${st.caffeinatePid})`) : paint(DIM, "off")}`);
  console.log(`Closed-lid lock:  ${lidDisabled ? paint(YELLOW, "on (disablesleep=1)") : paint(DIM, "off (normal)")}`);
  console.log(
    paint(
      DIM,
      "\na awake on|off     keep Mac awake on AC power (display can still lock/sleep)\na awake lid        toggle sleep when lid is closed (requires sudo)",
    ),
  );
}

function help() {
  console.log(`a                        interactive picker (Enter attach/open, Ctrl-X kill tmux session)
a ls [c|x|z]             list threads with active tmux sessions on top
a <#|id|tmux>            attach or resume a thread directly
a last [c|x|z]           jump straight into the most recent thread

New sessions (always backed by tmux):
  c [model] [effort]     or a c  / a new claude ...
  x [model] [effort]     or a x  / a new codex ...
  z [model] [effort]     or a z  / a new agy ...

Resume (always backed by tmux):
  cr [id|#|--last]       or a cr / a resume claude ...
  xr [id|#|--last]       or a xr / a resume codex ...
  zr [id|#|--last]       or a zr / a resume agy ...

Operations & telemetry:
  a tmux (t)             active tmux sessions with titles and subagents
  a kill [#|id|tmux|.]   close a tmux session (empty = picker)
  a next (Option+N)      go to the next agent that is waiting for you
  a restore [--all]      reopen the agents that were lost when the Mac or Ghostty restarted
  a d                    detach from tmux (session keeps running in background)
  a hub [status|start|stop|restart|--qr]
  a awake [on|off|lid]   keep Mac awake on AC power (or with closed lid)
  a usage (u)            live quota and reset times for Claude, Codex, and Antigravity
  a help                 show this help`);
}

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === "help" || cmd === "-h" || cmd === "--help") {
  help();
} else if (cmd === "c" || cmd === "x" || cmd === "z") {
  const provider = resolveProvider(cmd);
  launch(provider, resolveLaunchArgs(provider, rest));
} else if (cmd === "cr" || cmd === "xr" || cmd === "zr") {
  const provider = resolveProvider(cmd[0]);
  handleResume(provider, rest);
} else if (cmd === "new" || cmd === "n") {
  const [rawProvider, ...args] = rest;
  const provider = resolveProvider(rawProvider);
  if (!provider) {
    console.error("Usage: a new <c|x|z|claude|codex|agy> [model] [effort]");
    process.exit(2);
  }
  launch(provider, resolveLaunchArgs(provider, args));
} else if (cmd === "resume" || cmd === "r") {
  const [rawProvider, ...args] = rest;
  const provider = resolveProvider(rawProvider);
  if (!provider) {
    const all = threads();
    if (!process.stdout.isTTY) printList(all);
    else pick(all);
  } else {
    handleResume(provider, args);
  }
} else if (cmd === "tmux" || cmd === "t") {
  handleTmuxList();
} else if (cmd === "kill" || cmd === "k" || cmd === "rm") {
  handleKill(rest[0]);
} else if (cmd === "next") {
  await handleNext(rest);
} else if (cmd === "restore") {
  await handleRestore(rest);
} else if (cmd === "d" || cmd === "detach") {
  spawnSync(TMUX, ["detach-client"], { stdio: "inherit" });
} else if (cmd === "hub" || cmd === "h") {
  const hubArgs = rest.length > 0 ? rest : ["status"];
  runNodeScript(HUB_BIN, hubArgs, "hub");
} else if (cmd === "awake" || cmd === "w") {
  handleAwake(rest[0], rest[1]);
} else if (cmd === "usage" || cmd === "u") {
  runNodeScript(USAGE_BIN, rest, "model-usage");
} else if (cmd === "preview") {
  preview(rest);
} else if (cmd === "last") {
  const provider = resolveProvider(rest[0]);
  const all = threads(provider);
  if (all.length === 0) {
    console.error("No threads found.");
    process.exit(1);
  }
  open(all[0]);
} else if (cmd === "ls" || cmd === "l") {
  const provider = resolveProvider(rest[0]);
  printList(threads(provider), provider);
} else if (!cmd || cmd === "p" || cmd === "pick") {
  const provider = resolveProvider(rest[0]);
  const all = threads(provider);
  if (!process.stdout.isTTY) printList(all, provider);
  else pick(all, provider);
} else {
  const all = threads();
  const key = cmd === "open" || cmd === "o" ? rest[0] : cmd;
  const hit = find(all, key);
  if (!hit) {
    console.error(`No thread or command found for "${cmd}". Run 'a help'.`);
    process.exit(1);
  }
  open(hit);
}
