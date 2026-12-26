import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { agyModelArg } from "./models.mjs";
import {
  AGY_BIN,
  BIN_DIR,
  CLAUDE_BIN,
  CODEX_BIN,
  DEFAULT_CWD,
  NODE_BIN,
  TMUX_BIN,
  dataPath,
  ensureDataDir,
} from "./paths.mjs";
import { describeHolder, liveHolders } from "./sessions.mjs";

const META_PATH = dataPath("session-meta.json");
const TMUX = TMUX_BIN;
const NAME_RE = /^[a-zA-Z0-9._-]{1,40}$/;

function readSessionMeta() {
  try {
    return JSON.parse(fs.readFileSync(META_PATH, "utf8"));
  } catch {
    return {};
  }
}

function saveSessionMeta(name, info) {
  const all = readSessionMeta();
  if (info === null) {
    delete all[name];
  } else {
    all[name] = info;
  }
  ensureDataDir();
  fs.writeFileSync(META_PATH, JSON.stringify(all, null, 2));
}

export function getSessionMeta(name) {
  return readSessionMeta()[name] || null;
}

const PRESETS = {
  opus: { label: "Claude Opus", cmd: `${CLAUDE_BIN} --model opus` },
  sonnet: { label: "Claude Sonnet", cmd: `${CLAUDE_BIN} --model sonnet` },
  claude: { label: "Claude Code", cmd: CLAUDE_BIN },
  codex: { label: "Codex", cmd: CODEX_BIN },
  agy: { label: "Antigravity", cmd: `${AGY_BIN} --dangerously-skip-permissions` },
  shell: { label: "Shell (zsh)", cmd: null },
};

const ALLOWED_KEYS = new Set([
  "Enter",
  "Escape",
  "C-c",
  "C-d",
  "C-z",
  "C-l",
  "Up",
  "Down",
  "Left",
  "Right",
  "Tab",
  "BTab",
  "BSpace",
  "M-m",
]);

function runTmux(args) {
  return execFileSync(TMUX, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 5000,
  });
}

export function validateSessionName(name) {
  if (!NAME_RE.test(String(name || ""))) {
    throw new Error("Invalid session name. Use letters, numbers, . _ - only (max 40 chars).");
  }
  return name;
}

export function listPresets() {
  return Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label }));
}

export function listPanePids() {
  try {
    const out = runTmux(["list-panes", "-a", "-F", "#{session_name}\t#{pane_pid}"]);
    const map = new Map();
    for (const line of out.trim().split("\n").filter(Boolean)) {
      const [name, pidStr] = line.split("\t");
      const pid = Number(pidStr);
      if (name && pid) {
        if (!map.has(name)) map.set(name, []);
        map.get(name).push(pid);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

export function listSessions() {
  try {
    const out = runTmux([
      "list-sessions",
      "-F",
      "#{session_name}\t#{session_windows}\t#{session_attached}\t#{session_activity}\t#{session_created}\t#{pane_current_command}\t#{pane_current_path}",
    ]);
    return out
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [name, windows, attached, activity, created, command, cwd] = line.split("\t");
        return {
          name,
          windows: Number(windows) || 1,
          attached: Number(attached) > 0,
          activityMs: (Number(activity) || 0) * 1000,
          createdMs: (Number(created) || 0) * 1000,
          command: command || "zsh",
          cwd: (cwd || "").replace(os.homedir(), "~"),
        };
      })
      .sort((a, b) => b.activityMs - a.activityMs);
  } catch {
    return [];
  }
}

const SAFE_TOKEN_RE = /^[a-zA-Z0-9._-]{1,64}$/;

function sanitizeArg(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (!SAFE_TOKEN_RE.test(s)) throw new Error(`Invalid argument: ${s}`);
  return s;
}

function buildAgentCommand({ provider, model, effort, sessionId }) {
  const m = sanitizeArg(model);
  const e = sanitizeArg(effort);
  const sid = sessionId ? sanitizeArg(sessionId) : "";

  if (provider === "claude") {
    const parts = [CLAUDE_BIN];
    if (sid) parts.push("--resume", sid);
    if (m) parts.push("--model", m);
    if (e) parts.push("--effort", e);
    return parts.join(" ");
  }

  if (provider === "codex") {
    const parts = [CODEX_BIN];
    if (sid) parts.push("resume");
    if (m) parts.push("-m", m);
    if (e) parts.push("-c", `model_reasoning_effort="${e}"`);
    if (sid) parts.push(sid);
    return parts.join(" ");
  }

  if (provider === "agy") {
    const parts = [AGY_BIN, "--dangerously-skip-permissions"];
    if (sid) parts.push("--conversation", sid);
    if (m) {
      parts.push("--model", agyModelArg(m, e));
    }
    if (e) parts.push("--effort", e);
    return parts.join(" ");
  }

  return null;
}

export function createSession({ name, preset = "opus", provider, model, effort, cwd }) {
  let resolvedProvider = provider;
  let resolvedModel = model;
  const resolvedEffort = effort;

  if (!resolvedProvider) {
    if (preset === "fable" || preset === "opus" || preset === "sonnet" || preset === "claude") {
      resolvedProvider = "claude";
      if (!resolvedModel && preset !== "claude") resolvedModel = preset;
    } else if (preset === "codex") {
      resolvedProvider = "codex";
    } else if (preset === "agy") {
      resolvedProvider = "agy";
    } else {
      resolvedProvider = "shell";
    }
  }

  const finalName = name ? validateSessionName(name) : `${resolvedProvider}-${crypto.randomBytes(3).toString("hex")}`;

  const resolvedCwd = cwd ? path.resolve(cwd.replace(/^~/, os.homedir())) : DEFAULT_CWD;
  const startDir = fs.existsSync(resolvedCwd) ? resolvedCwd : os.homedir();

  const cmd = buildAgentCommand({
    provider: resolvedProvider,
    model: resolvedModel,
    effort: resolvedEffort,
  });

  const startedAtMs = Date.now();
  runTmux(["new-session", "-d", "-s", finalName, "-c", startDir, "-x", "120", "-y", "38"]);
  if (cmd) {
    runTmux(["send-keys", "-t", finalName, "-l", "--", cmd]);
    runTmux(["send-keys", "-t", finalName, "Enter"]);
  }
  saveSessionMeta(finalName, {
    provider: resolvedProvider,
    model: resolvedModel || "",
    effort: resolvedEffort || "",
    modelSetAtMs: startedAtMs,
    cwd: startDir,
  });

  if (["claude", "codex", "agy"].includes(resolvedProvider)) {
    const linkerPath = path.join(BIN_DIR, "agent-tmux.mjs");
    if (fs.existsSync(linkerPath)) {
      const linkArgs = [linkerPath, "link", resolvedProvider, finalName, startDir, String(startedAtMs), "--keep-name"];
      const linker = spawn(NODE_BIN, linkArgs, { detached: true, stdio: "ignore" });
      linker.unref();
    }
  }

  return {
    name: finalName,
    provider: resolvedProvider,
    model: resolvedModel || "",
    effort: resolvedEffort || "",
    cwd: startDir.replace(os.homedir(), "~"),
  };
}

export function restartFreshSession({ provider, name, model, effort, cwd }) {
  const safeName = name ? validateSessionName(name) : null;
  if (safeName) {
    try {
      runTmux(["kill-session", "-t", `=${safeName}`]);
    } catch {
      // Ignore if session already exited.
    }
    saveSessionMeta(safeName, null);
  }
  return createSession({
    name: safeName || undefined,
    provider,
    model,
    effort,
    cwd,
  });
}

export function capturePane(name, historyLines = 250) {
  validateSessionName(name);
  return runTmux(["capture-pane", "-t", name, "-p", "-e", "-J", "-S", `-${historyLines}`]);
}

export function capturePlainPane(name, historyLines = 45) {
  validateSessionName(name);
  return runTmux(["capture-pane", "-t", name, "-p", "-J", "-S", `-${historyLines}`]);
}

function cleanQueuedLine(raw) {
  return String(raw || "")
    .replace(/\s*\((?:alt\+m|esc|ctrl\+[a-z]|tab|press\s+(?:up|↑))[^)]*\)\s*$/i, "")
    .trim();
}

function readCodexQueuePreview(lines) {
  const items = [];
  let inQueue = false;
  let current = null;

  for (const line of lines) {
    // Codex also uses this arrow for conversation recaps and other output.
    if (/^•\s+(?:Queued follow-up inputs\s*$|Messages to be submitted\b)/.test(line)) {
      inQueue = true;
      current = null;
      continue;
    }
    if (!inQueue) continue;
    const entry = line.match(/^ {2}↳\s+(\S.*)$/);
    if (entry) {
      current = { text: entry[1].trimEnd(), truncated: false, source: "pane", canSendNow: false };
      items.push(current);
      continue;
    }
    if (current && /^ {4}\S/.test(line) && !/\sedit last queued message\s*$/.test(line)) {
      const continuation = line.trim();
      if (continuation === "…") current.truncated = true;
      else current.text += ` ${continuation}`;
      continue;
    }
    if (!current && /^ {2}\S/.test(line)) continue;
    inQueue = false;
    current = null;
  }

  return items;
}

const SENDING_TO_AGENT_LINE_RE =
  /^\s*(?:[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣷⣯⣟⡿⢿⣻⣽⣾•●▸▹▶]\s*)?sending\s+to\s+agent(?:\.{3}|…)?\s*$/i;
const QUEUE_CUE_LINE_RE =
  /^\s*(?:[❯>›▸▹▶•]?\s*)?(?:press\s+up\s+to\s+edit\s+queued\s+messages?|edit\s+queued\s+messages?|ctrl\+x\s+ctrl\+s\s+to\s+send\s+now|alt\+m\s+to\s+send\s+immediately|tab\s+to\s+queue|\d+\s+queued\s+messages?)|\(\s*(?:alt\+m\s+to\s+send\s+immediately|press\s+up\s+to\s+edit|tab\s+to\s+queue)/i;

function extractQueuedFromLines(provider, lines) {
  const trimmedLines = [...lines];
  while (trimmedLines.length > 0 && !trimmedLines[trimmedLines.length - 1].trim()) trimmedLines.pop();
  const tail = trimmedLines.slice(-28);
  if (tail.length === 0) return [];
  const cueWindow = tail.slice(-14);
  const isSendingToAgent = cueWindow.some((l) => SENDING_TO_AGENT_LINE_RE.test(l));
  const hasQueueCue = isSendingToAgent || cueWindow.some((l) => QUEUE_CUE_LINE_RE.test(l));

  const items = [];
  if (provider === "agy" && hasQueueCue) {
    let promptIdx = -1;
    for (let i = tail.length - 1; i >= 0; i -= 1) {
      if (/^\s*>\s*/.test(tail[i])) {
        promptIdx = i;
        break;
      }
    }
    const searchEnd = promptIdx > 0 ? promptIdx : tail.length;
    const searchStart = Math.max(0, searchEnd - 14);
    for (let i = searchStart; i < searchEnd; i += 1) {
      const m = tail[i].match(/^\s*[▸▹▶]\s+(.+)$/);
      if (!m) continue;
      const text = cleanQueuedLine(m[1]);
      if (!text || /^Thought\s+for\s+\d/i.test(text)) continue;
      items.push({
        text,
        truncated: /(?:\.{3}|…)$/.test(text),
        source: "pane",
        canSendNow: !isSendingToAgent,
        sendingNow: isSendingToAgent,
      });
    }
    return items;
  }

  if (provider === "claude" && hasQueueCue) {
    let promptIdx = -1;
    for (let i = tail.length - 1; i >= 0; i -= 1) {
      if (/^\s*[❯>]\s*/.test(tail[i])) {
        promptIdx = i;
        break;
      }
    }
    const searchEnd = promptIdx > 0 ? promptIdx : tail.length;
    const searchStart = Math.max(0, searchEnd - 12);
    for (let i = searchStart; i < searchEnd; i += 1) {
      const m = tail[i].match(/^\s*[▸▹❯>›]\s+(.+)$/);
      if (!m) continue;
      const text = cleanQueuedLine(m[1]);
      if (!text) continue;
      items.push({
        text,
        truncated: /(?:\.{3}|…)$/.test(text),
        source: "pane",
        canSendNow: !isSendingToAgent,
        sendingNow: isSendingToAgent,
      });
    }
    return items;
  }

  return [];
}

export function extractQueuedFromPane(provider, name) {
  if (!name) return [];
  try {
    validateSessionName(name);
    if (provider === "codex") {
      return readCodexQueuePreview(capturePlainPane(name, 0).split("\n"));
    }
    const plain = capturePlainPane(name, 45);
    return extractQueuedFromLines(provider, plain.split("\n"));
  } catch {
    return [];
  }
}

const STREAM_CHROME_RE =
  /^(?:[·✢✳✶✻✽⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣷⣯⣟⡿⢿⣻⣽⣾]\s+|\+\s+[A-Z][^\n]+(?:…|\.\.\.)|※\s+|[⎿└]\s+Tip:|Kopier(?:\s+utkast\s+\[-\])?$|Press\s+up\s+to\s+edit|ctrl\+x\s+ctrl\+s\s+to\s+send\s+now|esc\s+to\s+cancel|ctrl\+o\s+to\s+expand|\(ctrl\+b\b)/i;
const CLAUDE_TOOL_HEAD_RE =
  /^(?:(?:Read|Edit|Write|Bash|Glob|Grep|Agent|Task|WebFetch|WebSearch|Update|Search|List|Explore)\s*\(|(?:Calling|Called|Running|Ran|Reading|Read|Searching|Searched|Editing|Edited|Writing|Wrote|Exploring|Explored|Fetching|Fetched|Compacted)\b)/;
const CLAUDE_ACTIVITY_LINE_RE =
  /^(?:Calling|Called|Running|Ran|Reading|Read|Searching|Searched|Editing|Edited|Writing|Wrote|Exploring|Explored|Fetching|Fetched|Updating|Updated|Listing|Listed)\s+.+/;
const CLAUDE_DONE_STATUS_RE =
  /(?:\bdone\s+\d|\b(?:Baked|Brewed|Churned|Cogitated|Cooked|Crafted|Crunched|Saut[eé]ed|Simmered|Stewed|Worked|Thought)\s+for\s+\d)/i;
const CODEX_STATUS_HEAD_RE = /^(?:Queued follow-up|Messages to be submitted|Working\b|Ran\b|Explored\b|Edited\b|Thinking\b)/i;
const CODEX_ACTIVITY_HEAD_RE = /^(?:Ran\b|Explored\b|Edited\b|Calling\b|Called\b|Searched\b|Read\b)/i;

function isClaudeToolSummaryLine(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return false;
  if (/^\s*⎿/.test(line) || /^·\s+/.test(trimmed)) return true;
  if (CLAUDE_ACTIVITY_LINE_RE.test(trimmed)) {
    return /(?:\.\.\.|…|\btimes?\b|\bcommands?\b|\bfiles?\b|\bpatterns?\b|\bsearches?\b|\bagents?\b|\btool\b|^Calling\s|^Called\s|^Running\s|^Ran\s|^Searched\s+for\s|^Searching\s+for\s|^Explored\s+\d)/i.test(
      trimmed,
    );
  }
  return false;
}

function splitStatusParts(rawText) {
  const cleaned = String(rawText || "")
    .replace(/\s*\(\s*ctrl\+b[^)]*\)/gi, "")
    .replace(/\.{3}/g, "…")
    .trim();
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (!parenMatch) {
    const trailingTime = cleaned.match(/^(.+?)\s+(\d+m\s*\d+s|\d+(?:\.\d+)?s)$/);
    if (trailingTime) {
      return { verb: trailingTime[1].trim().slice(0, 80), meta: trailingTime[2].trim() };
    }
    return { verb: cleaned.slice(0, 80), meta: "" };
  }
  const verb = parenMatch[1].trim().slice(0, 80);
  const metaParts = parenMatch[2]
    .split(/\s*[·•]\s*/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(?:esc\s+to\s+(?:interrupt|cancel)|ctrl\+c|shift\+tab)/i.test(p));
  return { verb, meta: metaParts.join(" · ").slice(0, 96) };
}

function extractLiveStatusFromLines(provider, rawLines) {
  let end = rawLines.length;
  while (end > 0 && !rawLines[end - 1].trim()) end -= 1;
  if (end === 0) return null;

  let promptIdx = -1;
  const promptSearchFrom = Math.max(0, end - 18);
  for (let i = end - 1; i >= promptSearchFrom; i -= 1) {
    if (/^\s*[❯>›](?:\s|$)/.test(rawLines[i])) {
      promptIdx = i;
      break;
    }
  }
  const bottom = promptIdx > 0 ? promptIdx : end;
  const top = Math.max(0, bottom - 12);

  if (provider === "claude") {
    for (let i = bottom - 1; i >= top; i -= 1) {
      const trimmed = rawLines[i].trim();
      if (!trimmed || /^[─━]{16,}$/.test(trimmed)) continue;
      const m = trimmed.match(/^[+·✢✳✶✻✽*⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣷⣯⣟⡿⢿⣻⣽⣾]\s+(.+)$/);
      if (!m) continue;
      const body = m[1].trim();
      if (CLAUDE_DONE_STATUS_RE.test(body)) return null;
      if (/(?:…|\.\.\.|\([^)]*(?:\d+[ms]|tokens?|thinking|effort))/i.test(body)) {
        const parts = splitStatusParts(body);
        if (parts.verb) return parts;
      }
    }
    return null;
  }

  if (provider === "agy") {
    for (let i = bottom - 1; i >= top; i -= 1) {
      const trimmed = rawLines[i].trim();
      if (!trimmed || /^[─━]{16,}$/.test(trimmed)) continue;
      const m = trimmed.match(/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣷⣯⣟⡿⢿⣻⣽⣾]\s+(.+)$/);
      if (!m) continue;
      const parts = splitStatusParts(m[1]);
      if (parts.verb) return parts;
    }
    return null;
  }

  if (provider === "codex") {
    for (let i = bottom - 1; i >= top; i -= 1) {
      const trimmed = rawLines[i].trim();
      if (!trimmed || /^[─━]{16,}$/.test(trimmed)) continue;
      const m = trimmed.match(/^[•◦⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s+((?:Working|Thinking|Running|Searching|Editing|Planning|Waiting)\b.*)$/i);
      if (!m) continue;
      const parts = splitStatusParts(m[1]);
      if (parts.verb) return parts;
    }
    return null;
  }

  return null;
}

function trimPaneBottomChrome(lines) {
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end -= 1;

  const searchFrom = Math.max(0, end - 18);
  let promptIdx = -1;
  for (let i = end - 1; i >= searchFrom; i -= 1) {
    if (/^\s*[❯>›](?:\s|$)/.test(lines[i])) {
      promptIdx = i;
      break;
    }
  }
  if (promptIdx > 0) {
    end = promptIdx;
    if (end > 0 && /^[─━]{16,}$/.test(lines[end - 1].trim())) end -= 1;
  }

  while (end > 0) {
    const trimmed = lines[end - 1].trim();
    if (!trimmed || STREAM_CHROME_RE.test(trimmed) || /^[─━]{16,}$/.test(trimmed)) {
      end -= 1;
      continue;
    }
    break;
  }
  return lines.slice(0, end);
}

function sliceCurrentTurn(provider, bodyLines) {
  let promptRe = /^❯\s+\S/;
  if (provider === "agy") promptRe = /^>\s+\S/;
  else if (provider === "codex") promptRe = /^›\s+\S/;

  let userIdx = -1;
  for (let i = bodyLines.length - 1; i >= 0; i -= 1) {
    if (promptRe.test(bodyLines[i])) {
      userIdx = i;
      break;
    }
  }
  if (userIdx < 0) return bodyLines.slice(-45);

  let start = userIdx + 1;
  while (start < bodyLines.length) {
    const line = bodyLines[start];
    if (!line.trim()) {
      start += 1;
      break;
    }
    if (/^[⏺•○●]/.test(line)) break;
    start += 1;
  }
  return bodyLines.slice(start);
}

function extractActivityFromTurnLines(provider, turnLines) {
  if (!turnLines.length) return "";

  if (provider === "claude") {
    const minIdx = Math.max(0, turnLines.length - 24);
    for (let i = turnLines.length - 1; i >= minIdx; i -= 1) {
      const line = turnLines[i];
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^·\s+/.test(trimmed) || /^\s*⎿/.test(line) || /^\(ctrl\+b\b/i.test(trimmed)) continue;
      if (isClaudeToolSummaryLine(line)) {
        return trimmed.replace(/\.{3}/g, "…").slice(0, 120);
      }
      const m = line.match(/^[⏺●○]\s+(.+)$/);
      if (m) {
        const text = m[1].trim();
        const nextLine = turnLines[i + 1] || "";
        const looksLikeTool =
          CLAUDE_TOOL_HEAD_RE.test(text) ||
          /^\s*⎿/.test(nextLine) ||
          /(?:…|\.\.\.|·\s*\d+[ms])$/.test(text);
        if (looksLikeTool) {
          return text.replace(/\.{3}/g, "…").slice(0, 120);
        }
        return "";
      }
    }
    return "";
  }

  if (provider === "agy") {
    const minIdx = Math.max(0, turnLines.length - 14);
    for (let i = turnLines.length - 1; i >= minIdx; i -= 1) {
      const line = turnLines[i];
      const trimmed = line.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^[○●]\s+(.+)$/);
      if (m) {
        let cleaned = m[1].replace(/\s*\(ctrl\+o[^)]*\)\s*$/i, "").replace(/\.{3}/g, "…").trim();
        if (/^Thought\s+for\s+\d/i.test(cleaned)) continue;
        if (cleaned.length > 96) {
          const hasOpenParen = cleaned.includes("(") && !cleaned.slice(0, 96).includes(")");
          cleaned = `${cleaned.slice(0, 94).trimEnd()}…${hasOpenParen ? ")" : ""}`;
        }
        return cleaned;
      }
      if (line.startsWith("  ")) return "";
    }
    return "";
  }

  if (provider === "codex") {
    const minIdx = Math.max(0, turnLines.length - 14);
    for (let i = turnLines.length - 1; i >= minIdx; i -= 1) {
      const trimmed = turnLines[i].trim();
      const m = trimmed.match(/^•\s+(.+)$/);
      if (m && CODEX_ACTIVITY_HEAD_RE.test(m[1].trim())) {
        return m[1].trim().replace(/\.{3}/g, "…").slice(0, 120);
      }
    }
    return "";
  }

  return "";
}

export function inspectLivePane(provider, name) {
  if (!name || !["claude", "codex", "agy"].includes(provider)) {
    return { queued: [], status: null, working: null, hasInteractivePrompt: false, sendingNow: false };
  }
  try {
    validateSessionName(name);
    const rawLines = capturePlainPane(name, 50).split("\n").map((l) => l.replace(/\s+$/, ""));
    let end = rawLines.length;
    while (end > 0 && !rawLines[end - 1].trim()) end -= 1;
    const tailEnd = rawLines.slice(Math.max(0, end - 8), end);
    const hasInteractivePrompt = tailEnd.some((l) => INTERACTIVE_FOOTER_RE.test(l));
    const status = hasInteractivePrompt ? null : extractLiveStatusFromLines(provider, rawLines);
    const queued =
      provider === "codex" ? readCodexQueuePreview(rawLines) : extractQueuedFromLines(provider, rawLines);
    const sendingNow = queued.some((item) => item.sendingNow);
    const working = !hasInteractivePrompt && Boolean(status);
    return { queued, status, working, hasInteractivePrompt, sendingNow };
  } catch {
    return { queued: [], status: null, working: null, hasInteractivePrompt: false, sendingNow: false };
  }
}

export function extractLiveStateFromPane(provider, name) {
  if (!name || !["claude", "codex", "agy"].includes(provider)) {
    return { activity: "", status: null };
  }
  try {
    validateSessionName(name);
    const rawLines = capturePlainPane(name, 55).split("\n").map((l) => l.replace(/\s+$/, ""));
    const status = extractLiveStatusFromLines(provider, rawLines);
    const bodyLines = trimPaneBottomChrome(rawLines);
    const turnLines = bodyLines.length ? sliceCurrentTurn(provider, bodyLines) : [];
    const activity = extractActivityFromTurnLines(provider, turnLines);
    return { activity, status };
  } catch {
    return { activity: "", status: null };
  }
}

export function extractLiveActivityFromPane(provider, name) {
  return extractLiveStateFromPane(provider, name).activity;
}

export function extractStreamingFromPane(provider, name) {
  if (!name || !["claude", "codex", "agy"].includes(provider)) return "";
  try {
    validateSessionName(name);
    const rawLines = capturePlainPane(name, 90).split("\n").map((l) => l.replace(/\s+$/, ""));
    const bodyLines = trimPaneBottomChrome(rawLines);
    if (!bodyLines.length) return "";
    const turnLines = sliceCurrentTurn(provider, bodyLines);
    if (!turnLines.length) return "";

    if (provider === "claude") {
      let lastBlockStart = -1;
      for (let i = turnLines.length - 1; i >= 0; i -= 1) {
        const line = turnLines[i];
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (isClaudeToolSummaryLine(line)) return "";
        const m = line.match(/^⏺\s+(.+)$/);
        if (m) {
          const nextLine = turnLines[i + 1] || "";
          if (CLAUDE_TOOL_HEAD_RE.test(m[1].trim()) || /^\s*⎿/.test(nextLine)) return "";
          lastBlockStart = i;
          break;
        }
      }
      if (lastBlockStart < 0) return "";
      const out = [turnLines[lastBlockStart].replace(/^⏺\s+/, "")];
      for (let i = lastBlockStart + 1; i < turnLines.length; i += 1) {
        const line = turnLines[i];
        const trimmed = line.trim();
        if (
          trimmed &&
          (/^[⏺✻※]/.test(trimmed) ||
            /^·\s+\S/.test(trimmed) ||
            /^\s*⎿/.test(line) ||
            isClaudeToolSummaryLine(line) ||
            STREAM_CHROME_RE.test(trimmed))
        ) {
          break;
        }
        out.push(line.replace(/^  /, ""));
      }
      return out.join("\n").trim().slice(0, 12000);
    }

    if (provider === "agy") {
      let out = [];
      for (const line of turnLines) {
        const trimmed = line.trim();
        if (!trimmed) {
          if (out.length) out.push("");
          continue;
        }
        if (/^[○●]\s+/.test(trimmed) || /^[─━]{16,}$/.test(trimmed)) {
          out = [];
          continue;
        }
        if (STREAM_CHROME_RE.test(trimmed)) break;
        if (line.startsWith("  ")) {
          out.push(line.slice(2));
        }
      }
      return out.join("\n").trim().slice(0, 12000);
    }

    if (provider === "codex") {
      let blockStart = -1;
      for (let i = turnLines.length - 1; i >= 0; i -= 1) {
        const m = turnLines[i].match(/^•\s+(.+)$/);
        if (!m) continue;
        if (CODEX_STATUS_HEAD_RE.test(m[1].trim())) return "";
        blockStart = i;
        break;
      }
      if (blockStart < 0) return "";
      const out = [turnLines[blockStart].replace(/^•\s+/, "")];
      for (let i = blockStart + 1; i < turnLines.length; i += 1) {
        const line = turnLines[i];
        const trimmed = line.trim();
        if (trimmed && (/^•\s+/.test(trimmed) || STREAM_CHROME_RE.test(trimmed))) break;
        out.push(line.replace(/^  /, ""));
      }
      return out.join("\n").trim().slice(0, 12000);
    }

    return "";
  } catch {
    return "";
  }
}

const INTERACTIVE_FOOTER_RE =
  /(?:enter\s+to\s+(?:select|confirm|submit)|press\s+enter\s+to\s+confirm|tab\/arrow\s+keys\s+to\s+navigate|esc\s+to\s+cancel\s*·\s*tab|space\s+to\s+(?:select|toggle)|↑\/↓\s+to\s+(?:navigate|move|select)|arrow\s+keys\s+to\s+navigate)/i;

function isCustomOptionLabel(label) {
  return /^(?:type\s+something|other|custom|write\s+(?:your\s+own|something)|tell\s+(?:claude|codex|antigravity)|chat\s+about\s+this)/i.test(
    String(label || "").trim(),
  );
}

export function extractInteractivePromptFromPane(provider, name) {
  if (!name || !["claude", "codex", "agy"].includes(provider)) return null;
  try {
    validateSessionName(name);
    const rawLines = capturePlainPane(name, 50).split("\n").map((l) => l.replace(/\s+$/, ""));
    let end = rawLines.length;
    while (end > 0 && !rawLines[end - 1].trim()) end -= 1;
    if (end < 3) return null;

    const tailStart = Math.max(0, end - 8);
    let footerIdx = -1;
    for (let i = end - 1; i >= tailStart; i -= 1) {
      if (INTERACTIVE_FOOTER_RE.test(rawLines[i])) {
        footerIdx = i;
        break;
      }
    }
    if (footerIdx < 0) return null;

    const windowStart = Math.max(0, footerIdx - 34);
    const block = rawLines.slice(windowStart, footerIdx);

    const options = [];
    let firstOptionIdx = -1;
    let multiSelect = false;

    for (let i = 0; i < block.length; i += 1) {
      const line = block[i];
      const numMatch = line.match(/^\s*([❯>›●])?\s*(\d+)\.\s+(?:\[([ xX✓])\]\s+)?(.+)$/);
      if (numMatch) {
        if (firstOptionIdx < 0) firstOptionIdx = i;
        if (numMatch[3] !== undefined) multiSelect = true;
        const label = numMatch[4].trim();
        options.push({
          index: options.length,
          number: Number(numMatch[2]),
          label,
          description: "",
          selected: Boolean(numMatch[1]),
          checked: Boolean(numMatch[3] && numMatch[3].trim()),
          isCustom: isCustomOptionLabel(label) && !/^chat\s+about\s+this/i.test(label),
        });
        continue;
      }
      if (options.length > 0) {
        const trimmed = line.trim();
        if (!trimmed || /^[─━]{12,}$/.test(trimmed)) continue;
        if (/^\s{2,}\S/.test(line) && !/^\s*[❯>›●]/.test(line)) {
          const cur = options[options.length - 1];
          cur.description = cur.description ? `${cur.description} ${trimmed}` : trimmed;
        }
      }
    }

    if (options.length === 0) {
      for (let i = 0; i < block.length; i += 1) {
        const m = block[i].match(/^\s*([❯>›●])\s+(?:\[([ xX✓])\]\s+)?(.+)$/);
        if (!m) continue;
        if (firstOptionIdx < 0) firstOptionIdx = i;
        if (m[2] !== undefined) multiSelect = true;
        const label = m[3].trim();
        options.push({
          index: options.length,
          number: options.length + 1,
          label,
          description: "",
          selected: true,
          checked: Boolean(m[2] && m[2].trim()),
          isCustom: isCustomOptionLabel(label),
        });
        for (let j = i + 1; j < block.length; j += 1) {
          const sib = block[j];
          const trimmed = sib.trim();
          if (!trimmed || /^[─━]{12,}$/.test(trimmed)) break;
          if (/^\s{2,4}(?:\[([ xX✓])\]\s+)?\S/.test(sib)) {
            const cb = sib.match(/^\s+(?:\[([ xX✓])\]\s+)?(.+)$/);
            if (cb) {
              if (cb[1] !== undefined) multiSelect = true;
              const sLabel = cb[2].trim();
              options.push({
                index: options.length,
                number: options.length + 1,
                label: sLabel,
                description: "",
                selected: false,
                checked: Boolean(cb[1] && cb[1].trim()),
                isCustom: isCustomOptionLabel(sLabel),
              });
            }
          }
        }
        break;
      }
    }

    if (options.length < 1) return null;

    let selectedIndex = options.findIndex((o) => o.selected);
    if (selectedIndex < 0) selectedIndex = 0;

    let topCut = 0;
    for (let i = firstOptionIdx - 1; i >= 0; i -= 1) {
      if (/^[─━]{16,}$/.test(block[i].trim())) {
        topCut = i + 1;
        break;
      }
    }

    let tabs = "";
    const questionLines = [];
    for (let i = topCut; i < firstOptionIdx; i += 1) {
      const cleaned = block[i].replace(/^\s*[│|]\s?/, "").trim();
      if (!cleaned) continue;
      if (!tabs && /[←→□✓☑☐]/.test(cleaned) && questionLines.length === 0) {
        tabs = cleaned;
        continue;
      }
      questionLines.push(cleaned);
    }

    const question = questionLines.join(" ").replace(/\s+/g, " ").trim();
    if (!question && options.length < 2) return null;

    return {
      tabs,
      question: question || "Action required",
      footer: rawLines[footerIdx].trim(),
      multiSelect,
      selectedIndex,
      options,
    };
  } catch {
    return null;
  }
}

export async function respondToInteractivePrompt(
  name,
  { provider = "claude", action = "select", targetIndex = 0, currentIndex = 0, multiSelect = false, customText = "" } = {},
) {
  validateSessionName(name);
  if (action === "cancel") {
    runTmux(["send-keys", "-t", name, "Escape"]);
    return { ok: true };
  }
  if (action === "submit") {
    runTmux(["send-keys", "-t", name, "Enter"]);
    return { ok: true };
  }
  const delta = Number(targetIndex) - Number(currentIndex);
  const key = delta >= 0 ? "Down" : "Up";
  const steps = Math.min(20, Math.abs(delta));
  for (let i = 0; i < steps; i += 1) {
    runTmux(["send-keys", "-t", name, key]);
    await delay(45);
  }
  if (customText && String(customText).trim()) {
    const clean = String(customText).replace(/\r\n?/g, " ").trim();
    if (provider !== "claude") {
      runTmux(["send-keys", "-t", name, "Enter"]);
      await delay(90);
    }
    const bufName = `ah-q-${process.pid}-${Date.now()}`;
    execFileSync(TMUX, ["load-buffer", "-b", bufName, "-"], {
      input: clean,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 5000,
    });
    runTmux(["paste-buffer", "-p", "-d", "-b", bufName, "-t", name]);
    await delay(100);
    runTmux(["send-keys", "-t", name, "Enter"]);
    return { ok: true };
  }
  runTmux(["send-keys", "-t", name, multiSelect ? "Space" : "Enter"]);
  return { ok: true };
}

const SHELL_COMMANDS = new Set(["zsh", "bash", "sh", "fish", "dash", "tcsh", "ksh"]);

function providerDisplayName(provider) {
  if (provider === "claude") return "Claude";
  if (provider === "codex") return "Codex";
  if (provider === "agy") return "Antigravity";
  return "Agent";
}

function isProviderCommand(provider, command) {
  const cmd = String(command || "").trim().toLowerCase();
  if (!cmd || SHELL_COMMANDS.has(cmd)) return false;
  if (provider === "codex") return cmd === "codex";
  if (provider === "agy") return cmd === "agy" || cmd === "node" || cmd === "python3";
  if (provider === "claude") {
    return cmd === "claude" || cmd === "node" || cmd === "python3" || /^\d+\.\d+/.test(cmd);
  }
  return true;
}

function lastPaneErrorLine(name) {
  try {
    const lines = capturePlainPane(name, 20)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i];
      if (/^[➜$%❯>]/.test(line)) continue;
      if (line.length > 4) return line.slice(0, 140);
    }
  } catch {
    // Ignore pane capture errors.
  }
  return "";
}

async function waitForAgentInput(name, provider) {
  const label = providerDisplayName(provider);
  const deadline = Date.now() + 15_000;
  const format = "#{pane_id}\t#{pane_current_command}\t#{bracket_paste_flag}\t#{pane_in_mode}\t#{session_created}";
  while (Date.now() < deadline) {
    let raw = "";
    try {
      raw = runTmux(["display-message", "-p", "-t", `=${name}:`, format]).trim();
    } catch {
      throw new Error(`The ${label} session is no longer open.`);
    }
    const [paneId, command, bracketedPaste, inMode, createdStr] = raw.split("\t");
    if (!paneId) throw new Error(`The ${label} session is no longer open.`);
    if (isProviderCommand(provider, command) && bracketedPaste === "1") {
      if (inMode === "1") throw new Error(`Exit copy mode in the ${label} terminal before sending.`);
      return paneId;
    }
    const createdMs = (Number(createdStr) || 0) * 1000;
    const cmdLower = String(command || "").trim().toLowerCase();
    if (SHELL_COMMANDS.has(cmdLower) && createdMs > 0 && Date.now() - createdMs >= 4000) {
      const detail = lastPaneErrorLine(name);
      const suffix = detail ? ` (${detail})` : "";
      throw new Error(`The ${label} session is not running${suffix}. Open raw terminal or start a new session.`);
    }
    await delay(100);
  }
  throw new Error(`${label} is not ready to receive input yet. Check the terminal and try again.`);
}

export async function sendText(name, text, pressEnter = true, provider, submitKey = "Enter") {
  validateSessionName(name);
  const str = String(text ?? "").replace(/\r\n?/g, "\n");
  const codex = provider === "codex";
  const isAgent = provider === "claude" || provider === "codex" || provider === "agy";
  const target = isAgent ? await waitForAgentInput(name, provider) : name;
  const isMultiline = str.includes("\n");
  if (str.length > 0) {
    if (isAgent || isMultiline || str.length > 200) {
      const bufName = `ah-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      execFileSync(TMUX, ["load-buffer", "-b", bufName, "-"], {
        input: str,
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 5000,
      });
      runTmux(["paste-buffer", "-p", "-d", "-b", bufName, "-t", target]);
      if (pressEnter) {
        const settleMs = codex
          ? Math.min(200, Math.floor(str.length / 40))
          : Math.min(400, 100 + Math.floor(str.length / 20));
        if (settleMs > 0) await delay(settleMs);
      }
    } else {
      runTmux(["send-keys", "-t", target, "-l", "--", str]);
    }
  }
  if (pressEnter) {
    runTmux(["send-keys", "-t", target, submitKey]);
  }
}

export function sendKey(name, key) {
  validateSessionName(name);
  if (!ALLOWED_KEYS.has(key)) {
    throw new Error(`Key not allowed: ${key}`);
  }
  runTmux(["send-keys", "-t", name, key]);
}

export function sendQueuedImmediately(provider, name) {
  validateSessionName(name);
  if (provider === "agy") {
    runTmux(["send-keys", "-t", name, "Up"]);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 110);
    runTmux(["send-keys", "-t", name, "M-m"]);
    return true;
  }
  if (provider === "claude") {
    runTmux(["send-keys", "-t", name, "C-x"]);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
    runTmux(["send-keys", "-t", name, "C-s"]);
    return true;
  }
  return false;
}

export function resumeExternalSession({
  provider,
  sessionId,
  name,
  cwd,
  title,
  model,
  effort,
  forceRestart = false,
}) {
  const safeId = String(sessionId || "").trim();
  if (!/^[a-zA-Z0-9._-]{4,80}$/.test(safeId)) {
    throw new Error("Invalid sessionId.");
  }
  const baseName = (name || `${provider}-${safeId.slice(0, 6)}`)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const existing = new Set(listSessions().map((s) => s.name));
  const finalName = baseName || `${provider}-session`;
  validateSessionName(finalName);

  const prevMeta = getSessionMeta(finalName) || {};
  const nextModel = model ?? prevMeta.model ?? "";
  const nextEffort = effort ?? prevMeta.effort ?? "";

  if (existing.has(finalName) && !forceRestart) {
    saveSessionMeta(finalName, {
      ...prevMeta,
      provider,
      sessionId: safeId,
      cwd: cwd || prevMeta.cwd || os.homedir(),
      title: title || prevMeta.title || finalName,
      model: nextModel,
      effort: nextEffort,
    });
    return { name: finalName, reused: true };
  }

  const holders = liveHolders(provider, safeId).filter((h) => !(forceRestart && h.tmux === finalName));
  const heldInTmux = holders.find((h) => h.tmux);
  if (heldInTmux && !forceRestart) {
    saveSessionMeta(heldInTmux.tmux, {
      ...(getSessionMeta(heldInTmux.tmux) || {}),
      provider,
      sessionId: safeId,
      cwd: cwd || prevMeta.cwd || os.homedir(),
      title: title || prevMeta.title || heldInTmux.tmux,
    });
    return { name: heldInTmux.tmux, reused: true };
  }
  const background = provider === "claude" ? holders.find((h) => h.bgJob) : null;
  const blocking = holders.filter((h) => !(background && h.bgJob));
  if (blocking.length > 0) {
    throw new Error(
      `This conversation is already open in ${holders.map(describeHolder).join(", ")}. Close it there first to avoid running two copies of the same session.`,
    );
  }

  if (existing.has(finalName) && forceRestart) {
    try {
      runTmux(["kill-session", "-t", finalName]);
    } catch {
      // Ignore if already exited.
    }
  }

  const resolvedCwd = cwd ? path.resolve(cwd.replace(/^~/, os.homedir())) : DEFAULT_CWD;
  const startDir = fs.existsSync(resolvedCwd) ? resolvedCwd : os.homedir();

  const cmd = background
    ? `${CLAUDE_BIN} attach ${sanitizeArg(background.bgJob)}`
    : buildAgentCommand({
        provider,
        model: nextModel,
        effort: nextEffort,
        sessionId: safeId,
      });
  if (!cmd) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  runTmux(["new-session", "-d", "-s", finalName, "-c", startDir, "-x", "56", "-y", "36"]);
  runTmux(["send-keys", "-t", finalName, "-l", "--", cmd]);
  runTmux(["send-keys", "-t", finalName, "Enter"]);
  saveSessionMeta(finalName, {
    provider,
    sessionId: safeId,
    cwd: startDir,
    title: title || prevMeta.title || finalName,
    model: nextModel,
    effort: nextEffort,
    modelSetAtMs: forceRestart ? Date.now() : prevMeta.modelSetAtMs,
  });
  return { name: finalName, reused: false, cwd: startDir.replace(os.homedir(), "~") };
}

export function resizeSession(name, cols, rows) {
  validateSessionName(name);
  try {
    const attached = Number(runTmux(["display-message", "-p", "-t", name, "#{session_attached}"]).trim()) || 0;
    if (attached > 0) {
      return { cols: 0, rows: 0, skipped: true };
    }
  } catch {
    return { cols: 0, rows: 0, skipped: true };
  }
  const safeCols = Math.max(42, Math.min(200, Math.floor(Number(cols) || 56)));
  const safeRows = Math.max(18, Math.min(80, Math.floor(Number(rows) || 36)));
  try {
    runTmux(["resize-window", "-t", name, "-x", String(safeCols), "-y", String(safeRows)]);
  } catch {
    // Ignore if window size cannot be changed.
  }
  return { cols: safeCols, rows: safeRows };
}

export function killSession(name) {
  validateSessionName(name);
  runTmux(["kill-session", "-t", `=${name}`]);
  saveSessionMeta(name, null);
}
