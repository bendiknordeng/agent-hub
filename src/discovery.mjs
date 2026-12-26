import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { successorSessionId } from "./handoff.mjs";
import { fileImage, fromFile, inlineImage } from "./images.mjs";
import { codexLabel, describeAgyModel, describeClaudeModel, getDefaultCodexConfig } from "./models.mjs";
import { DEFAULT_CWD, DELEGATED_RUNS_DIR } from "./paths.mjs";
import { codexOpenSession, liveHolderIndex, resumeId } from "./sessions.mjs";

const HOME = os.homedir();

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

/** Claude wraps text pasted into its terminal, which is how the hub sends longer messages, in a tag. */
export function unwrapPasted(text) {
  return String(text || "").replace(/<\/?pasted_content\b[^>]*>\n?/g, "");
}

function shortHome(p) {
  return String(p || "").replace(HOME, "~");
}

export function formatModelAndEffort(provider, rawModel, rawEffort) {
  const model = String(rawModel || "").trim();
  let effort = String(rawEffort || "").trim().toLowerCase();

  if (provider === "agy" && model) {
    const agy = describeAgyModel(model);
    effort = effort || agy.effort;
    return { model: agy.id, effort, label: effort ? `${agy.label} · ${effort}` : agy.label };
  }

  if (provider === "claude" && model) {
    const claude = describeClaudeModel(model);
    return { model: claude.id, effort, label: effort ? `${claude.label} · ${effort}` : claude.label };
  }

  if (provider === "codex" && model) {
    const label = codexLabel(model);
    return { model, effort, label: effort ? `${label} · ${effort}` : label };
  }

  if (!model) return { model: "", effort, label: "" };
  return { model, effort, label: effort ? `${model} · ${effort}` : model };
}

function getDefaultClaudeEffort() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(HOME, ".claude/settings.json"), "utf8"));
    return s.effortLevel || "high";
  } catch {
    return "high";
  }
}

export function shortProject(p) {
  const s = String(p || "").replace(/\/+$/, "");
  if (!s || s === HOME || s === "~") return "Home";
  return path.basename(s);
}

export function humanizeTitle(raw, fallback = "Session") {
  let s = String(raw || "").trim();
  if (!s) return fallback;

  // Strip boilerplate instructions after first sentence/period if it starts with a role prompt
  const roleMatch = s.match(/^You are\s+(?:an?\s+|the\s+)?([^.!?\n]{3,65})/i);
  if (roleMatch) {
    s = roleMatch[1].trim();
    s = s.replace(/\s+in\s+docs\/[^\s,]+/gi, "");
    s = s.replace(/,\s*on branch.*$/i, "");
    s = s.replace(/^(?:the\s+)?builder\s+(?:for|in)\s+/i, "Builder · ");
    s = s.replace(/^(?:the\s+)?critic\s+(?:for|in)\s+/i, "Critic · ");
    s = s.replace(/^(?:the\s+)?architect\s+(?:for|in)\s+/i, "Architect · ");
    s = s.replace(/^(?:the\s+)?reviewer\s+(?:for|in)\s+/i, "Reviewer · ");
  }

  // Strip trailing noisy directives while keeping code identifiers inside backticks
  s = s.replace(/`([^`]+)`/g, "$1");
  s = s.replace(/^Reply in English\.?\s*/i, "");
  s = s.split(/\.\s+(?:Reply|Write|Read|Use|Remember|Follow)\b/i)[0];
  s = s.replace(/\s+/g, " ").trim();

  // Format issue keys cleanly: "ENG-123 Build feature..." -> "ENG-123 · Build feature..."
  s = s.replace(/^([A-Z]{2,5}-\d+)\s+(?!·)/, "$1 · ");

  // Capitalize first letter
  if (s.length > 0) {
    s = s[0].toUpperCase() + s.slice(1);
  }
  // The screen shortens titles to fit; this only stops a whole prompt from becoming one.
  if (s.length > 140) s = `${s.slice(0, 140).replace(/\s+\S*$/, "")}…`;
  return s || fallback;
}

function unquoteArg(val) {
  return String(val || "")
    .trim()
    .replace(/^"+|"+$/g, "")
    .trim();
}

function cleanMcpServer(server) {
  return String(server || "")
    .trim()
    .replace(/-server$/i, "")
    .replace(/^workspace-/, "")
    .replace(/^agent-/, "")
    .replace(/_(prod|official)$/i, "");
}

function formatMcpTool(server, tool, inp) {
  const srv = cleanMcpServer(server);
  const lowerTool = String(tool || "").toLowerCase();
  if (srv === "ccd_turn") {
    if (lowerTool === "update_plan") return "Updated plan";
    if (lowerTool === "wrap_up") return "Wrapped up";
  }
  let action = String(tool || "");
  if (srv && action.toLowerCase().startsWith(`${srv.toLowerCase()}_`)) {
    action = action.slice(srv.length + 1);
  }
  action = action.replace(/[_-]+/g, " ").trim();
  const rawHint = unquoteArg(inp.id || inp.query || inp.sql_name || inp.channel_id);
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawHint);
  const argHint = isUuid ? "" : rawHint;
  const detail = argHint && !action.includes(argHint) ? `${action} ${argHint.slice(0, 32)}` : action;
  if (srv && detail) return `Called ${srv} (${detail.slice(0, 48)})`;
  if (srv) return `Called ${srv}`;
  return detail || "Called tool";
}

function cleanToolLine(name, input) {
  let inp = input || {};
  if (typeof inp === "string") {
    try {
      inp = JSON.parse(inp);
    } catch {
      inp = {};
    }
  }
  const rawName = String(name || "tool");
  const lower = rawName.toLowerCase();
  const mcpMatch = rawName.match(/^mcp__([^_]+(?:[-_][^_]+)*)__(.+)$/);
  if (mcpMatch) {
    return formatMcpTool(mcpMatch[1], mcpMatch[2], inp);
  }
  if (lower === "call_mcp_tool" && (inp.ServerName || inp.ToolName)) {
    return formatMcpTool(inp.ServerName, inp.ToolName, inp.Arguments || {});
  }
  if (inp.toolSummary) return unquoteArg(inp.toolSummary).split("\n")[0].slice(0, 80);
  if (inp.description && !lower.includes("agent")) {
    return unquoteArg(inp.description).split("\n")[0].slice(0, 80);
  }
  if (lower === "agent" || lower === "invoke_subagent") {
    const label = unquoteArg(inp.Role || inp.description || inp.subagent_type || inp.TypeName);
    return label ? `Subagent: ${label.slice(0, 60)}` : "Launched subagent";
  }
  if (lower === "sendmessage" || lower === "send_message") {
    const to = unquoteArg(inp.to || inp.recipient || inp.Recipient);
    return to ? `Messaged ${to.slice(0, 40)}` : "Sent message";
  }
  if (lower === "skill") {
    const sk = unquoteArg(inp.skill);
    return sk ? `Loaded skill ${sk}` : "Loaded skill";
  }
  if (lower === "toolsearch") {
    const q = unquoteArg(inp.query);
    if (q) {
      const cleanedParts = q
        .replace(/^select:/i, "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      const servers = new Set();
      const actions = [];
      for (const part of cleanedParts) {
        const mcpSel = part.match(/^mcp__([^_]+(?:[-_][^_]+)*)__(.+)$/);
        if (mcpSel) {
          const srv = cleanMcpServer(mcpSel[1]);
          servers.add(srv);
          let act = mcpSel[2];
          if (srv && act.toLowerCase().startsWith(`${srv.toLowerCase()}_`)) act = act.slice(srv.length + 1);
          actions.push(act.replace(/[_-]+/g, " ").trim());
        } else {
          actions.push(part.replace(/[_-]+/g, " ").trim());
        }
      }
      const srvLabel = servers.size === 1 ? [...servers][0] : "tools";
      const actLabel = actions.join(", ").slice(0, 44);
      return actLabel ? `Loaded ${srvLabel} (${actLabel})` : `Loaded ${srvLabel}`;
    }
    return "Loaded tools";
  }
  if (lower === "update_steps") return "Updated checklist";
  if (lower === "askuserquestion" || lower === "ask_question") return "Asked a question";
  if (lower === "taskstop") return "Stopped task";
  if (lower === "artifact") {
    const title = unquoteArg(inp.title || inp.file_path);
    return title ? `Updated artifact ${path.basename(title)}` : "Updated artifact";
  }
  if (lower === "webfetch") {
    const rawUrl = unquoteArg(inp.url);
    if (rawUrl) {
      try {
        return `Fetched ${new URL(rawUrl).hostname}`;
      } catch {
        return `Fetched ${rawUrl.slice(0, 48)}`;
      }
    }
    return "Fetched web page";
  }
  if (lower === "websearch" || lower === "search_web") {
    const q = unquoteArg(inp.query);
    return q ? `Searched web "${q.slice(0, 48)}"` : "Searched web";
  }
  if (lower === "glob") {
    const pat = unquoteArg(inp.pattern);
    return pat ? `Found files ${pat.slice(0, 48)}` : "Found files";
  }
  if (lower === "grep") {
    const pat = unquoteArg(inp.pattern);
    if (pat) return `Searched "${pat.slice(0, 48)}"`;
  }
  const filePath = unquoteArg(inp.file_path || inp.Path || inp.path || inp.TargetFile);
  if (filePath) {
    const base = path.basename(filePath);
    if (lower.includes("read") || lower.includes("view")) return `Read ${base}`;
    if (lower.includes("edit") || lower.includes("replace") || lower.includes("patch")) return `Edited ${base}`;
    if (lower.includes("write") || lower.includes("create")) return `Wrote ${base}`;
    return `${rawName} ${base}`;
  }
  const command = unquoteArg(inp.command || inp.cmd || inp.CommandLine);
  if (command) {
    const cmd = command
      .split("\n")[0]
      .replaceAll(HOME, "~")
      .replace(/^cd\s+[^\s;&]+\s*&&\s*/, "");
    return `Ran ${cmd.slice(0, 64)}`;
  }
  const query = unquoteArg(inp.pattern || inp.query || inp.Query);
  if (query) return `Searched "${query.slice(0, 48)}"`;
  if (lower === "apply_patch") return "Edited files (patch)";
  return rawName.replace(/[_-]+/g, " ").trim();
}

function encodeClaudeProjectDir(cwd) {
  return String(cwd || "").replace(/[^a-zA-Z0-9]/g, "-");
}

function getProcessTable() {
  const byPid = new Map();
  try {
    const out = execFileSync("ps", ["-Ao", "pid=,ppid=,tty=,command="], {
      encoding: "utf8",
      timeout: 3000,
    });
    for (const line of out.split("\n")) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      const ppid = Number(m[2]);
      byPid.set(pid, { pid, ppid, tty: m[3], command: m[4] });
    }
  } catch {
    // Ignore ps errors.
  }
  return byPid;
}

function findAncestorPid(pid, candidatePids, procTable) {
  let cur = procTable.get(Number(pid))?.ppid;
  let hops = 0;
  while (cur && cur > 1 && hops < 16) {
    if (candidatePids.has(cur)) return cur;
    cur = procTable.get(cur)?.ppid;
    hops += 1;
  }
  return null;
}

export function findClaudeTranscript(cwd, sessionId) {
  if (!sessionId) return null;
  const projectsDir = path.join(HOME, ".claude/projects");
  if (cwd) {
    const direct = path.join(projectsDir, encodeClaudeProjectDir(cwd), `${sessionId}.jsonl`);
    if (fs.existsSync(direct)) return direct;
  }
  try {
    for (const dir of fs.readdirSync(projectsDir)) {
      const candidate = path.join(projectsDir, dir, `${sessionId}.jsonl`);
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    // Ignore errors.
  }
  return null;
}

function readFirstUserPrompt(file) {
  try {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(16 * 1024);
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    } finally {
      fs.closeSync(fd);
    }
    const text = buf.subarray(0, bytesRead).toString("utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type !== "user" && ev.type !== "queue-operation") continue;
      if (ev.isMeta || ev.isCompactSummary || ev.isVisibleInTranscriptOnly) continue;
      if (ev.origin && ev.origin.kind && ev.origin.kind !== "human") continue;
      let raw = "";
      if (ev.type === "queue-operation" && typeof ev.content === "string") {
        raw = ev.content;
      } else {
        const c = ev.message?.content;
        if (typeof c === "string") raw = c;
        else if (Array.isArray(c)) raw = c.find((p) => p.type === "text")?.text || "";
      }
      const cleaned = unwrapPasted(raw)
        .replace(/^Another Claude session sent a message[^\n]*\n*/i, "")
        .replace(/^<[^>]+>[\s\S]*?<\/[^>]+>\s*/g, "")
        .trim();
      const firstLine = cleaned.split("\n").find((l) => l.trim() && !l.trim().startsWith("<"));
      if (firstLine) return humanizeTitle(firstLine, "");
    }
  } catch {
    // Ignore read errors.
  }
  return "";
}

export function readTranscriptFile(file, maxLines = 20) {
  if (!file || !fs.existsSync(file)) return { lines: [], lastActivityMs: null, model: null, firstPrompt: "" };
  try {
    const stat = fs.statSync(file);
    const tailBytes = Math.min(stat.size, 128 * 1024);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(tailBytes);
    try {
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
    } finally {
      fs.closeSync(fd);
    }
    const rawLines = buf.toString("utf8").split("\n").filter(Boolean);
    const entries = [];
    let model = null;
    let effort = null;
    let firstPrompt = "";
    let customTitle = "";
    let lastMsgMs = null;
    let readyAtMs = null;
    for (const line of rawLines) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.message?.model) model = ev.message.model;
      if (ev.effort) effort = ev.effort;
      if (ev.type === "custom-title" && ev.customTitle) customTitle = String(ev.customTitle).trim();
      else if (ev.type === "agent-name" && ev.agentName && !customTitle) customTitle = String(ev.agentName).trim();
      else if (ev.type === "summary" && ev.summary && !customTitle) customTitle = String(ev.summary).trim();
      const evMs = ev.timestamp ? Date.parse(ev.timestamp) : NaN;
      if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
        if (Number.isFinite(evMs)) lastMsgMs = evMs;
        if (Number.isFinite(evMs) && !ev.isMeta && !ev.isSidechain && ev.message.stop_reason === "end_turn" &&
            ev.message.content.some((part) => part.type === "text" && part.text?.trim())) readyAtMs = evMs;
        for (const part of ev.message.content) {
          if (part.type === "text" && part.text?.trim()) {
            entries.push(`Claude: ${part.text.trim().split("\n")[0].slice(0, 140)}`);
          } else if (ev.thinkingDisplay === "updates" && part.type === "thinking" && part.thinking?.trim()) {
            entries.push(`Claude: ${part.thinking.trim().split("\n")[0].slice(0, 140)}`);
          } else if (part.type === "tool_use") {
            entries.push(cleanToolLine(part.name, part.input));
          }
        }
      } else if (ev.type === "user") {
        if (ev.isMeta || ev.isCompactSummary || ev.isVisibleInTranscriptOnly) continue;
        if (ev.origin && ev.origin.kind && ev.origin.kind !== "human") continue;
        const c = ev.message?.content;
        let txt = "";
        if (typeof c === "string") {
          txt = c;
        } else if (Array.isArray(c)) {
          txt = c.find((p) => p.type === "text")?.text || "";
        }
        const trimmed = unwrapPasted(txt).trim();
        if (
          trimmed &&
          !trimmed.startsWith("<") &&
          !/^This session is being continued from a previous conversation\b/i.test(trimmed) &&
          !/^Another Claude session sent a message/i.test(trimmed) &&
          !/^\[Subagent hand-back\]/i.test(trimmed) &&
          !/^\[Request interrupted by user\]$/i.test(trimmed)
        ) {
          if (Number.isFinite(evMs)) lastMsgMs = evMs;
          if (!ev.isMeta && !ev.isSidechain) readyAtMs = null;
          if (!firstPrompt) firstPrompt = trimmed.split("\n")[0].slice(0, 80);
          entries.push(`Du: ${trimmed.split("\n")[0].slice(0, 120)}`);
        }
      }
    }
    return {
      lines: entries.slice(-maxLines),
      lastActivityMs: lastMsgMs || stat.mtimeMs,
      readyAtMs,
      model,
      effort,
      firstPrompt,
      customTitle,
    };
  } catch {
    return { lines: [], lastActivityMs: null, model: null, effort: null, firstPrompt: "", customTitle: "" };
  }
}

export function findClaudeSessionByPrefix(prefix) {
  if (!prefix) return null;
  const dir = path.join(HOME, ".claude/sessions");
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
        if (data.sessionId && data.sessionId.startsWith(prefix)) {
          return { sessionId: data.sessionId, cwd: data.cwd, title: data.name };
        }
      } catch {
        // Ignore malformed file.
      }
    }
  }
  const projectsDir = path.join(HOME, ".claude/projects");
  if (fs.existsSync(projectsDir)) {
    for (const proj of fs.readdirSync(projectsDir)) {
      const pDir = path.join(projectsDir, proj);
      try {
        for (const f of fs.readdirSync(pDir)) {
          if (f.startsWith(prefix) && f.endsWith(".jsonl")) {
            return { sessionId: f.replace(/\.jsonl$/, ""), cwd: null, filePath: path.join(pDir, f) };
          }
        }
      } catch {
        // Ignore non-dir.
      }
    }
  }
  return null;
}

export function readClaudeChat(cwd, sessionId, filePath, maxMessages = 40) {
  const file = filePath && fs.existsSync(filePath) ? filePath : findClaudeTranscript(cwd, sessionId);
  if (!file) return { supported: false, messages: [] };
  const size = fs.statSync(file).size;
  let chat = { supported: false, messages: [] };
  for (const windowBytes of [2, 8, 32, 96].map((mb) => mb * 1024 * 1024)) {
    chat = readClaudeChatWindow(file, maxMessages, windowBytes);
    if (!chat.supported || (chat.messages || []).length >= maxMessages || windowBytes >= size) break;
  }
  return chat;
}

function readClaudeChatWindow(file, maxMessages, windowBytes) {
  try {
    const stat = fs.statSync(file);
    const tailBytes = Math.min(stat.size, windowBytes);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(tailBytes);
    try {
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
    } finally {
      fs.closeSync(fd);
    }
    let textChunk = buf.toString("utf8");
    if (tailBytes < stat.size) {
      const firstNl = textChunk.indexOf("\n");
      if (firstNl >= 0) textChunk = textChunk.slice(firstNl + 1);
    }
    const rawLines = textChunk.split("\n").filter(Boolean);
    const messages = [];
    const queued = [];
    let model = null;
    let effort = null;
    let modelAtMs = 0;
    let turnStartedAtMs = null;

    function cleanClaudeUserText(raw) {
      return unwrapPasted(raw)
        .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
        .replace(/<task-notification>[\s\S]*?<\/task-notification>/g, "")
        .replace(/<teammate-message[^>]*>[\s\S]*?<\/teammate-message>/g, "")
        .replace(/<agent-message[^>]*>[\s\S]*?<\/agent-message>/g, "")
        .replace(/<local-command-caveat>[\s\S]*?<\/local-command-caveat>/g, "")
        .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/g, "")
        .replace(/<command-name>[\s\S]*?<\/command-name>/g, "")
        .replace(/<command-message>[\s\S]*?<\/command-message>/g, "")
        .replace(/<command-args>[\s\S]*?<\/command-args>/g, "")
        .trim();
    }

    function isNonHumanUserText(cleaned) {
      if (!cleaned) return true;
      if (/^<[a-z][a-z0-9_-]*[\s>]/i.test(cleaned)) return true;
      if (/^Another Claude session sent a message/i.test(cleaned)) return true;
      if (/^\[Subagent hand-back\]/i.test(cleaned)) return true;
      if (/^This session is being continued from a previous conversation\b/i.test(cleaned)) return true;
      if (/^\[Request interrupted by user\]$/i.test(cleaned)) return true;
      return false;
    }

    // Pasted pictures sit in the message, screenshots in the result of the tool that took or read them.
    function imageLoaders(parts, key, source = "") {
      return (Array.isArray(parts) ? parts : [])
        .filter((p) => p?.type === "image" && p.source?.data)
        .map((p, i) => fromFile(source, () => inlineImage(`claude:${key}:${i}`, p.source.data, path.basename(source))));
    }

    const toolFiles = new Map();

    function appendToolImages(content) {
      for (const part of Array.isArray(content) ? content : []) {
        if (part?.type !== "tool_result") continue;
        const images = imageLoaders(part.content, part.tool_use_id, toolFiles.get(part.tool_use_id));
        if (!images.length) continue;
        if (messages.at(-1)?.role !== "assistant") messages.push({ role: "assistant", text: "", tools: [] });
        const turn = messages.at(-1);
        turn.images = [...(turn.images || []), ...images];
      }
    }

    function appendAssistantTurn(texts, tools) {
      const joined = texts.join("\n\n").trim();
      if (!joined && !tools.length) return;
      const prev = messages.at(-1);
      if (joined) {
        if (prev && prev.role === "assistant" && !prev.tools.length) {
          prev.text = prev.text ? `${prev.text}\n\n${joined}` : joined;
          if (tools.length) prev.tools.push(...tools);
        } else {
          messages.push({ role: "assistant", text: joined, tools: [...tools] });
        }
        return;
      }
      if (prev && prev.role === "assistant") {
        prev.tools.push(...tools);
      } else {
        messages.push({ role: "assistant", text: "", tools: [...tools] });
      }
    }

    for (const line of rawLines) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.message?.model) {
        model = ev.message.model;
        modelAtMs = Date.parse(ev.timestamp || "") || modelAtMs;
      }
      if (ev.effort) effort = ev.effort;

      if (ev.type === "queue-operation") {
        const op = ev.operation;
        if (op === "enqueue") {
          const cleaned = cleanClaudeUserText(ev.content);
          if (!isNonHumanUserText(cleaned)) {
            queued.push({
              text: cleaned.slice(0, 12000),
              atMs: ev.timestamp ? Date.parse(ev.timestamp) || Date.now() : Date.now(),
              source: "cli",
              canSendNow: true,
            });
          }
        } else if (op === "dequeue") {
          queued.shift();
        } else if (op === "remove") {
          const target = cleanClaudeUserText(ev.content);
          const idx = target ? queued.findIndex((q) => q.text === target) : queued.length - 1;
          if (idx >= 0) queued.splice(idx, 1);
        } else if (op === "popAll") {
          queued.length = 0;
        }
        continue;
      }

      if (ev.type === "attachment" && ev.attachment?.type === "queued_command" && ev.attachment?.origin?.kind === "human") {
        const prompt = ev.attachment.prompt;
        const promptText = Array.isArray(prompt)
          ? prompt.filter((p) => p.type === "text" && p.text).map((p) => p.text).join("\n")
          : prompt;
        const delivered = cleanClaudeUserText(promptText);
        const images = imageLoaders(prompt, ev.uuid);
        if (!isNonHumanUserText(delivered) || (!delivered && images.length)) {
          const target = queued.findIndex((q) => q.text === delivered);
          if (target >= 0) queued.splice(target, 1);
          messages.push({ role: "user", text: delivered.slice(0, 12000), tools: [], steps: [], images, midTurn: true });
        }
        continue;
      }

      if (ev.type === "user") {
        if (ev.origin && ev.origin.kind && ev.origin.kind !== "human") {
          if (ev.origin.kind === "peer") {
            const label = ev.origin.name ? `Subagent ${ev.origin.name} returned` : "Subagent returned";
            appendAssistantTurn([], [label]);
          }
          continue;
        }
        if (ev.isMeta || ev.isCompactSummary || ev.isVisibleInTranscriptOnly) continue;
        const c = ev.message?.content;
        appendToolImages(c);
        let txt = "";
        if (typeof c === "string") {
          txt = c;
        } else if (Array.isArray(c)) {
          txt = c
            .filter((p) => p.type === "text" && p.text)
            .map((p) => p.text)
            .join("\n");
        }
        const cleaned = cleanClaudeUserText(txt);
        const images = imageLoaders(c, ev.uuid);
        if (isNonHumanUserText(cleaned) && (cleaned || !images.length)) continue;
        const evMs = ev.timestamp ? Date.parse(ev.timestamp) : NaN;
        if (Number.isFinite(evMs)) turnStartedAtMs = evMs;
        messages.push({ role: "user", text: cleaned.slice(0, 12000), tools: [], steps: [], images });
      } else if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
        const texts = [];
        const tools = [];
        for (const part of ev.message.content) {
          if (part.type === "text" && part.text?.trim()) {
            texts.push(part.text.trim());
          } else if (ev.thinkingDisplay === "updates" && part.type === "thinking" && part.thinking?.trim()) {
            texts.push(part.thinking.trim());
          } else if (part.type === "tool_use") {
            if (part.input?.file_path) toolFiles.set(part.id, String(part.input.file_path));
            tools.push(cleanToolLine(part.name, part.input));
          }
        }
        appendAssistantTurn(texts, tools);
      }
    }

    const fmtModel = formatModelAndEffort("claude", model, effort || getDefaultClaudeEffort());
    const isFresh = Date.now() - stat.mtimeMs < 15_000;
    const activeQueued = isFresh || Date.now() - stat.mtimeMs < 180_000 ? queued : [];
    const busy = isFresh || activeQueued.length > 0;
    const lastMsg = messages.at(-1);
    const currentTool = lastMsg && lastMsg.role === "assistant" && lastMsg.tools.length ? lastMsg.tools.at(-1) : "";
    return {
      supported: true,
      provider: "claude",
      model: fmtModel.model,
      effort: fmtModel.effort,
      modelLabel: fmtModel.label,
      modelAtMs,
      updatedAtMs: stat.mtimeMs,
      turnStartedAtMs,
      currentTool,
      busy,
      messages: messages.slice(-maxMessages),
      queued: activeQueued,
    };
  } catch {
    return { supported: false, messages: [] };
  }
}

function findCodexTranscript(sessionId) {
  if (!sessionId) return null;
  if (sessionId.length === 36) {
    const [row] = readCodexThreads(sessionId);
    if (row?.rollout_path && fs.existsSync(row.rollout_path)) return row.rollout_path;
  }
  const root = path.join(HOME, ".codex/sessions");
  if (!fs.existsSync(root)) return null;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith(".jsonl") && entry.name.includes(sessionId)) {
          return full;
        }
      }
    } catch {
      // Ignore unreadable dir.
    }
  }
  return null;
}

const CODEX_HISTORY = path.join(HOME, ".codex/thread_history_1.sqlite");

function withCodexHistory(read) {
  let db;
  try {
    if (!fs.existsSync(CODEX_HISTORY)) return null;
    db = new DatabaseSync(CODEX_HISTORY, { readOnly: true });
    return read(db);
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

function latestCodexTurn(db, sessionId, includeActivity = false) {
  const row = db.prepare(`
    SELECT turn.turn_id, turn.status, turn.started_at, turn.completed_at,
           json_extract(item.item_json, '$.text') AS final_text
    FROM thread_turns AS turn
    LEFT JOIN thread_items AS item ON item.thread_id = turn.thread_id
      AND item.turn_id = turn.turn_id AND item.item_id = turn.final_agent_item_id
    WHERE turn.thread_id = ? ORDER BY turn.rollout_ordinal DESC LIMIT 1
  `).get(sessionId);
  if (!row) return null;
  const busy = row.status === "inProgress";
  const completedTurnAtMs = row.completed_at ? row.completed_at * 1000 : null;
  let currentActivity = "";
  if (busy && includeActivity) {
    const commentary = db.prepare(`
      SELECT json_extract(item_json, '$.text') AS text FROM thread_items
      WHERE thread_id = ? AND turn_id = ? AND item_type = 'agentMessage'
        AND json_extract(item_json, '$.phase') = 'commentary'
      ORDER BY rollout_ordinal DESC LIMIT 1
    `).get(sessionId, row.turn_id);
    currentActivity = String(commentary?.text || "").replace(/\s+/g, " ").trim();
  }
  return {
    busy,
    currentActivity,
    turnStatus: busy ? "busy" : "idle",
    turnStartedAtMs: row.started_at ? row.started_at * 1000 : null,
    completedTurnAtMs,
    readyAtMs: row.status === "completed" && row.final_text?.trim() ? completedTurnAtMs : null,
  };
}

export function readCodexActivity(sessionId) {
  return withCodexHistory((db) => latestCodexTurn(db, sessionId));
}

function codexUserText(content) {
  return (content || []).map((part) => {
    if (["text", "input_text"].includes(part.type)) return part.text || "";
    if (["input_image", "image", "localImage"].includes(part.type)) return "[Bilde vedlagt]";
    return "";
  }).filter(Boolean).join("\n").trim();
}

function codexImageLoaders(content, key, atMs) {
  return (content || []).filter((part) => ["input_image", "image", "localImage"].includes(part.type)).map((part, i) => fromFile(part.path, () => {
    const imageKey = `codex:${key}:${i}`;
    if (part.path) return fileImage(part.path, { key: imageKey, atMs });
    const url = part.image_url || part.url || "";
    return url.startsWith("data:") ? inlineImage(imageKey, url) : null;
  }));
}

/** Pictures Codex looked at or generated are their own history items; show them under the message before. */
function addCodexViewedImages(db, sessionId, messages, from, before) {
  const rows = db.prepare(`
    SELECT rollout_ordinal, item_id, created_at_ms,
           COALESCE(json_extract(item_json, '$.path'), json_extract(item_json, '$.savedPath')) AS file
    FROM thread_items
    WHERE thread_id = ? AND rollout_ordinal >= ? AND rollout_ordinal < ?
      AND item_type IN ('imageView', 'imageGeneration')
    ORDER BY rollout_ordinal
  `).all(sessionId, from, before);
  for (const row of rows) {
    if (!row.file) continue;
    const load = fromFile(row.file, () => fileImage(row.file, { key: `codex:${sessionId}:${row.item_id}`, atMs: row.created_at_ms }));
    const index = messages.findLastIndex((m) => m.position < row.rollout_ordinal);
    const owner = messages[index];
    if (owner?.role === "assistant") owner.images = [...(owner.images || []), load];
    else messages.splice(index + 1, 0, { role: "assistant", text: "", tools: [], images: [load], position: row.rollout_ordinal });
  }
}

function readCodexHistoryPage(sessionId, limit, before) {
  return withCodexHistory((db) => {
    const turn = latestCodexTurn(db, sessionId, !before);
    if (!turn) return null;
    const boundary = before || Number.MAX_SAFE_INTEGER;
    const rows = db.prepare(`
      SELECT rollout_ordinal, created_at_ms,
             json_extract(item_json, '$.text') AS text,
             json_extract(item_json, '$.phase') AS phase,
             json_extract(item_json, '$.content') AS content, item_type
      FROM thread_items
      WHERE thread_id = ? AND rollout_ordinal < ?
        AND item_type IN ('userMessage', 'agentMessage')
      ORDER BY rollout_ordinal DESC LIMIT ?
    `).all(sessionId, boundary, limit + 1);
    const page = rows.slice(0, limit).reverse();
    const messages = [];
    for (const row of page) {
      const user = row.item_type === "userMessage";
      const content = user ? JSON.parse(row.content || "[]") : [];
      const text = user ? codexUserText(content) : String(row.text || "").trim();
      if (!text) continue;
      if (user && /^<(?:subagent_notification|agent-message|task-notification)\b/i.test(text)) continue;
      messages.push({ role: user ? "user" : "assistant", text, tools: [], images: codexImageLoaders(content, `${sessionId}:${row.rollout_ordinal}`, row.created_at_ms), position: row.rollout_ordinal });
    }
    if (page.length) addCodexViewedImages(db, sessionId, messages, page[0].rollout_ordinal, boundary);
    return {
      ...turn,
      messages,
      historySource: "db",
      historyCursor: rows.length > limit ? `db:${page[0].rollout_ordinal}` : null,
      updatedAtMs: Math.max(page.at(-1)?.created_at_ms || 0, turn.completedTurnAtMs || 0),
    };
  });
}

function* codexRolloutLines(file, before = file.size) {
  let end = before;
  let head = Buffer.alloc(0);
  while (end > 0) {
    const start = Math.max(0, end - 128 * 1024);
    const chunk = Buffer.alloc(end - start);
    fs.readSync(file.fd, chunk, 0, chunk.length, start);
    const bytes = Buffer.concat([chunk, head]);
    let lineEnd = bytes.length;
    for (let i = bytes.length - 1; i >= 0; i -= 1) {
      if (bytes[i] !== 10) continue;
      if (i + 1 < lineEnd) yield { line: bytes.toString("utf8", i + 1, lineEnd), position: start + i + 1 };
      lineEnd = i;
    }
    head = bytes.subarray(0, lineEnd);
    end = start;
  }
  if (head.length) yield { line: head.toString("utf8"), position: 0 };
}

function readLegacyCodexPage(file, limit, before) {
  const fd = fs.openSync(file, "r");
  const messages = [];
  try {
    const size = fs.fstatSync(fd).size;
    for (const { line, position } of codexRolloutLines({ fd, size }, before || size)) {
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      const item = ev.payload;
      if (ev.type !== "response_item" || item?.type !== "message") continue;
      if (item.role !== "user" && item.role !== "assistant") continue;
      const text = item.role === "user" ? codexUserText(item.content) : (item.content || [])
        .filter((part) => ["output_text", "text"].includes(part.type))
        .map((part) => part.text).filter(Boolean).join("\n\n").trim();
      if (!text || (item.role === "user" && /^(?:# AGENTS\.md|<environment_context>|<permissions|<multi_agent)/.test(text))) continue;
      const images = item.role === "user" ? codexImageLoaders(item.content, `${path.basename(file)}:${position}`, Date.parse(ev.timestamp || "") || 0) : [];
      messages.push({ role: item.role, text, tools: [], images, position });
      if (messages.length > limit) break;
    }
  } finally {
    fs.closeSync(fd);
  }
  const page = messages.slice(0, limit).reverse();
  return { messages: page, historySource: "log", historyCursor: messages.length > limit ? `log:${page[0].position}` : null };
}

export function readCodexChat(sessionId, maxMessages = 28, cursor = "") {
  const match = /^(db|log):([1-9][0-9]{0,14})$/.exec(cursor);
  if (cursor && !match) throw new Error("Invalid history cursor.");
  const source = match?.[1];
  const before = Number(match?.[2]) || null;
  const projected = source === "log" ? null : readCodexHistoryPage(sessionId, maxMessages, before);
  if (cursor && projected) return { supported: true, ...projected };
  if (source === "db") return { supported: false, messages: [] };
  const file = findCodexTranscript(sessionId);
  if (cursor && file && before < fs.statSync(file).size) {
    return { supported: true, ...readLegacyCodexPage(file, maxMessages, before) };
  }
  if (cursor) return { supported: false, messages: [] };
  if (!file) {
    if (projected) return { supported: true, provider: "codex", ...projected };
    return { supported: false, messages: [] };
  }
  try {
    const stat = fs.statSync(file);
    const tailBytes = Math.min(stat.size, 320 * 1024);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(tailBytes);
    try {
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
    } finally {
      fs.closeSync(fd);
    }
    const rawLines = buf.toString("utf8").split("\n").filter(Boolean);
    const messages = [];
    let model = null;
    let effort = null;
    let turnStartedAtMs = null;
    let turnStatus = null;
    let modelAtMs = 0;
    let completedTurnAtMs = null;

    for (const line of rawLines) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type === "event_msg") {
        const event = ev.payload;
        const timestamp = Date.parse(ev.timestamp || "");
        if (event?.thread_settings?.model) model = event.thread_settings.model;
        if (event?.type === "task_started") {
          turnStatus = "busy";
          if (Number.isFinite(timestamp)) turnStartedAtMs = timestamp;
        } else if (event?.type === "task_complete") {
          turnStatus = "idle";
          if (Number.isFinite(timestamp)) completedTurnAtMs = timestamp;
        } else if (event?.type === "turn_aborted") {
          turnStatus = "idle";
          completedTurnAtMs = null;
        }
      }
      if (ev.type === "turn_context") {
        if (ev.payload?.model) model = ev.payload.model;
        modelAtMs = Date.parse(ev.timestamp || "") || modelAtMs;
        if (ev.payload?.effort) effort = ev.payload.effort;
      }
      if (ev.type !== "response_item") continue;
      const p = ev.payload || {};

      if (p.type === "message" && p.role === "user") {
        const text = (p.content || [])
          .filter((c) => (c.type === "input_text" || c.type === "text") && c.text)
          .map((c) => c.text)
          .join("\n")
          .trim();
        if (
          text &&
          !text.startsWith("# AGENTS.md") &&
          !text.startsWith("<environment_context>") &&
          !text.startsWith("<permissions") &&
          !text.startsWith("<multi_agent")
        ) {
          const evMs = ev.timestamp ? Date.parse(ev.timestamp) : NaN;
          if (Number.isFinite(evMs)) turnStartedAtMs = evMs;
          messages.push({ role: "user", text: text.slice(0, 12000), tools: [] });
        }
      } else if (p.type === "message" && p.role === "assistant") {
        const text = (p.content || [])
          .filter((c) => (c.type === "output_text" || c.type === "text") && c.text)
          .map((c) => c.text)
          .join("\n\n")
          .trim();
        if (!text) continue;
        const prev = messages.at(-1);
        if (prev && prev.role === "assistant" && !prev.tools.length) {
          prev.text = prev.text ? `${prev.text}\n\n${text}` : text;
        } else {
          messages.push({ role: "assistant", text, tools: [] });
        }
      } else if (p.type === "function_call" || p.type === "custom_tool_call") {
        const toolLabel = cleanToolLine(p.name || "tool", p.arguments || p.input);
        const prev = messages.at(-1);
        if (prev && prev.role === "assistant") {
          prev.tools.push(toolLabel);
        } else {
          messages.push({ role: "assistant", text: "", tools: [toolLabel] });
        }
      }
    }

    const defaults = getDefaultCodexConfig();
    const fmtModel = formatModelAndEffort("codex", model || defaults.model, effort || defaults.effort);
    const lastMsg = messages.at(-1);
    const currentTool = lastMsg && lastMsg.role === "assistant" && lastMsg.tools.length ? lastMsg.tools.at(-1) : "";
    return {
      supported: true,
      provider: "codex",
      model: fmtModel.model,
      effort: fmtModel.effort,
      modelLabel: fmtModel.label,
      modelAtMs,
      updatedAtMs: stat.mtimeMs,
      turnStartedAtMs,
      completedTurnAtMs,
      turnStatus,
      currentTool,
      busy: turnStatus === "busy",
      ...(projected || readLegacyCodexPage(file, maxMessages, null)),
      latestTools: lastMsg?.role === "assistant" ? lastMsg.tools.slice(-25) : [],
    };
  } catch {
    return { supported: false, messages: [] };
  }
}

function agyImages(ev, source = "") {
  return (Array.isArray(ev.media) ? ev.media : [])
    .filter((m) => m.uri && String(m.mime_type).startsWith("image/"))
    .map((m) => fromFile(source || m.uri, () => fileImage(m.uri, { key: `agy:${m.uri}` })));
}

export function readAgyChat(sessionId, maxMessages = 28) {
  if (!sessionId) return { supported: false, messages: [] };
  const file = path.join(HOME, ".gemini/antigravity-cli/brain", sessionId, ".system_generated/logs/transcript.jsonl");
  if (!fs.existsSync(file)) return { supported: false, messages: [] };
  try {
    const stat = fs.statSync(file);
    const tailBytes = Math.min(stat.size, 320 * 1024);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(tailBytes);
    try {
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
    } finally {
      fs.closeSync(fd);
    }
    const rawLines = buf.toString("utf8").split("\n").filter(Boolean);
    const messages = [];
    let model = null;

    let lastMsgMs = null;
    let turnStartedAtMs = null;
    let readyAtMs = null;
    let imageReads = [];

    for (const line of rawLines) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.model) model = ev.model;
      const evMs = ev.created_at ? Date.parse(ev.created_at) : NaN;

      if (ev.type === "USER_INPUT" && ev.source === "USER_EXPLICIT") {
        readyAtMs = null;
        if (Number.isFinite(evMs)) {
          lastMsgMs = evMs;
          turnStartedAtMs = evMs;
        }
        const raw = String(ev.content || "");
        const match = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
        const text = (match ? match[1] : raw).trim();
        const images = agyImages(ev);
        if (text || images.length) {
          messages.push({ role: "user", text: text.slice(0, 12000), tools: [], images });
        }
      } else if (ev.type === "GENERIC" && ev.media) {
        const turn = messages.at(-1);
        const source = imageReads.shift();
        if (turn?.role === "assistant") turn.images = [...(turn.images || []), ...agyImages(ev, source)];
      } else if (ev.type === "PLANNER_RESPONSE") {
        if (Number.isFinite(evMs)) lastMsgMs = evMs;
        const text = typeof ev.content === "string" ? ev.content.trim() : "";
        const tools = Array.isArray(ev.tool_calls)
          ? ev.tool_calls.map((tc) => (typeof tc === "string" ? tc : cleanToolLine(tc.name || "tool", tc.args || tc.arguments || tc.input)))
          : [];
        // The picture arrives in a later event that does not name the file, in the order it was asked for.
        const reads = (Array.isArray(ev.tool_calls) ? ev.tool_calls : [])
          .map((tc) => String(tc?.args?.Path || "").replace(/^"|"$/g, ""))
          .filter((p) => /\.(?:png|jpe?g|gif|webp)$/i.test(p));
        if (tools.length) imageReads = reads;
        if (tools.length) readyAtMs = null;
        else if (text && ev.status === "DONE" && Number.isFinite(evMs)) readyAtMs = evMs;
        if (!text && !tools.length) continue;
        const prev = messages.at(-1);
        if (text) {
          if (prev && prev.role === "assistant" && !prev.tools.length) {
            prev.text = prev.text ? `${prev.text}\n\n${text}` : text;
            if (tools.length) prev.tools.push(...tools);
          } else {
            messages.push({ role: "assistant", text, tools: [...tools] });
          }
        } else if (prev && prev.role === "assistant") {
          prev.tools.push(...tools);
        } else {
          messages.push({ role: "assistant", text: "", tools: [...tools] });
        }
      }
    }

    const fmtModel = formatModelAndEffort("agy", model, null);
    const agyBusy = Date.now() - (lastMsgMs || stat.mtimeMs) < 15_000;
    const lastMsg = messages.at(-1);
    const currentTool = lastMsg && lastMsg.role === "assistant" && lastMsg.tools.length ? lastMsg.tools.at(-1) : "";
    return {
      supported: true,
      provider: "agy",
      model: fmtModel.model,
      effort: fmtModel.effort,
      modelLabel: fmtModel.label,
      updatedAtMs: lastMsgMs || stat.mtimeMs,
      turnStartedAtMs,
      readyAtMs,
      currentTool,
      busy: agyBusy,
      messages: messages.slice(-maxMessages),
    };
  } catch {
    return { supported: false, messages: [] };
  }
}

export function findSessionByPrefix(provider, prefix) {
  if (!prefix) return null;
  if (provider === "claude") return findClaudeSessionByPrefix(prefix);
  if (provider === "codex") {
    const file = findCodexTranscript(prefix);
    if (!file) return null;
    const m = path.basename(file).match(/([0-9a-f-]{36})\.jsonl$/i);
    return { sessionId: m ? m[1] : prefix };
  }
  if (provider === "agy") {
    const brainDir = path.join(HOME, ".gemini/antigravity-cli/brain");
    if (!fs.existsSync(brainDir)) return null;
    const hit = fs.readdirSync(brainDir).find((d) => d.startsWith(prefix));
    return hit ? { sessionId: hit } : null;
  }
  return null;
}

export function readUnifiedChat({ provider, sessionId, cwd, filePath, maxMessages = 28 }) {
  let chat = { supported: false, messages: [] };
  if (provider === "claude") {
    chat = readClaudeChat(cwd, sessionId, filePath, maxMessages);
  } else if (provider === "codex") {
    chat = readCodexChat(sessionId, maxMessages);
  } else if (provider === "agy") {
    chat = readAgyChat(sessionId, maxMessages);
  }

  let children = [];
  if (chat.supported && sessionId) {
    const all = discoverAllMacSessions();
    const matched = all.find((t) => t.id === sessionId);
    if (matched && Array.isArray(matched.children)) {
      children = matched.children;
    }
  }
  return { ...chat, children };
}

export function readClaudePreview(cwd, sessionId, filePath, maxLines = 22) {
  if (filePath && filePath.startsWith(path.join(HOME, ".claude/projects/")) && fs.existsSync(filePath)) {
    return readTranscriptFile(filePath, maxLines);
  }
  const file = findClaudeTranscript(cwd, sessionId);
  return readTranscriptFile(file, maxLines);
}

function compareWorkOrder(a, b) {
  return (a.startedAtMs || 0) - (b.startedAtMs || 0) || a.id.localeCompare(b.id, undefined, { numeric: true });
}

function isDelegationProxy(transcriptPath) {
  try {
    const fd = fs.openSync(transcriptPath, "r");
    const buffer = Buffer.alloc(Math.min(fs.statSync(transcriptPath).size, 4 * 1024 * 1024));
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
    fs.closeSync(fd);
    return buffer.subarray(0, read).toString("utf8").includes('"name":"mcp__agent-orchestrator__delegate_');
  } catch {
    return false;
  }
}

export function delegatedSessionIds() {
  const ids = new Set();
  if (!fs.existsSync(DELEGATED_RUNS_DIR)) return ids;
  for (const file of fs.readdirSync(DELEGATED_RUNS_DIR)) {
    if (!file.endsWith(".json")) continue;
    try {
      const run = JSON.parse(fs.readFileSync(path.join(DELEGATED_RUNS_DIR, file), "utf8"));
      if (run.sessionId) ids.add(String(run.sessionId));
    } catch {
      continue;
    }
  }
  return ids;
}

function claudeSubagentFinished(fullPath) {
  try {
    const size = fs.statSync(fullPath).size;
    const length = Math.min(size, 256 * 1024);
    const fd = fs.openSync(fullPath, "r");
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, size - length);
    fs.closeSync(fd);
    const lines = buffer.toString("utf8").split("\n").filter(Boolean).reverse();
    for (const line of lines) {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type !== "assistant") continue;
      const content = Array.isArray(event.message?.content) ? event.message.content : [];
      const tools = content.filter((c) => c?.type === "tool_use");
      if (tools.some((c) => c.name === "SubagentHandback")) return true;
      return tools.length === 0 && event.message?.stop_reason === "end_turn";
    }
  } catch {
    return false;
  }
  return false;
}

function discoverClaudeSubagents(cwd, sessionId) {
  if (!sessionId) return [];
  const transcript = findClaudeTranscript(cwd, sessionId);
  if (!transcript) return [];
  const subDir = path.join(path.dirname(transcript), sessionId, "subagents");
  if (!fs.existsSync(subDir)) return [];

  const now = Date.now();
  const list = [];
  try {
    for (const file of fs.readdirSync(subDir)) {
      if (!file.endsWith(".jsonl")) continue;
      const fullPath = path.join(subDir, file);
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > 25 * 60 * 1000) continue;
      const preview = readTranscriptFile(fullPath, 4);
      const isRunning = now - stat.mtimeMs < 90 * 1000;
      if (isDelegationProxy(fullPath)) continue;
      if (claudeSubagentFinished(fullPath)) continue;
      const headPrompt = readFirstUserPrompt(fullPath);
      const cleanTitle = humanizeTitle(headPrompt || preview.firstPrompt, "Subagent");
      const fmtM = formatModelAndEffort("claude", preview.model, preview.effort);
      list.push({
        id: file.replace(/\.jsonl$/, ""),
        provider: "claude",
        kind: "subagent",
        title: cleanTitle,
        cwd: shortProject(cwd),
        rawCwd: cwd || HOME,
        filePath: fullPath,
        status: isRunning ? "active" : "done",
        startedAtMs: stat.birthtimeMs,
        model: fmtM.model || null,
        effort: fmtM.effort || null,
        modelLabel: fmtM.label || "",
        updatedAtMs: stat.mtimeMs,
        lastLine: preview.lines.at(-1) || "",
        resumable: false,
      });
    }
  } catch {
    // Ignore read errors.
  }
  return list.sort(compareWorkOrder);
}

function discoverHistoricalClaudeThreads(excludeIds, limit = 12) {
  const histPath = path.join(HOME, ".claude/history.jsonl");
  if (!fs.existsSync(histPath)) return [];
  const byId = new Map();
  try {
    const stat = fs.statSync(histPath);
    const tailBytes = Math.min(stat.size, 2 * 1024 * 1024);
    const fd = fs.openSync(histPath, "r");
    const buf = Buffer.alloc(tailBytes);
    try {
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
    } finally {
      fs.closeSync(fd);
    }
    let chunk = buf.toString("utf8");
    if (tailBytes < stat.size) {
      const nl = chunk.indexOf("\n");
      if (nl >= 0) chunk = chunk.slice(nl + 1);
    }
    for (const line of chunk.split("\n")) {
      if (!line) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (!ev.sessionId || excludeIds.has(ev.sessionId)) continue;
      const ts = Number(ev.timestamp) || 0;
      const display = String(ev.display || "").trim();
      const isGoodPrompt =
        display.length > 0 &&
        !display.startsWith("/") &&
        !display.startsWith("!") &&
        !display.startsWith("[Pasted") &&
        !/^(resume|hei|heio|hi|ok|ja|nei)$/i.test(display);
      const prev = byId.get(ev.sessionId) || {
        id: ev.sessionId,
        rawCwd: ev.project || HOME,
        firstPrompt: "",
        fallbackPrompt: "",
        lastTs: 0,
      };
      if (!prev.firstPrompt && isGoodPrompt) prev.firstPrompt = display;
      if (!prev.fallbackPrompt && display && !display.startsWith("[Pasted")) prev.fallbackPrompt = display;
      if (ts >= prev.lastTs) {
        prev.lastTs = ts;
        if (ev.project) prev.rawCwd = ev.project;
      }
      byId.set(ev.sessionId, prev);
    }
  } catch {
    return [];
  }

  const candidates = [...byId.values()].sort((a, b) => b.lastTs - a.lastTs);
  const results = [];
  for (const item of candidates) {
    if (results.length >= limit) break;
    const transcriptFile = findClaudeTranscript(item.rawCwd, item.id);
    if (!transcriptFile) continue;
    const preview = readTranscriptFile(transcriptFile, 3);
    const titleSeed =
      preview.customTitle || item.firstPrompt || preview.firstPrompt || item.fallbackPrompt || shortProject(item.rawCwd);
    const fmtM = formatModelAndEffort("claude", preview.model, preview.effort || getDefaultClaudeEffort());
    results.push({
      id: item.id,
      provider: "claude",
      kind: "main",
      title: humanizeTitle(titleSeed, "Claude session"),
      cwd: shortProject(item.rawCwd),
      rawCwd: item.rawCwd || HOME,
      filePath: transcriptFile,
      status: "idle",
      model: fmtM.model || null,
      effort: fmtM.effort || null,
      modelLabel: fmtM.label || "",
      updatedAtMs: Math.max(item.lastTs, preview.lastActivityMs || 0),
      readyAtMs: preview.readyAtMs || null,
      lastLine: preview.lines.at(-1) || "",
      resumable: true,
      children: [],
    });
  }
  return results;
}

function cleanBackgroundShellTitle(command) {
  const evalMatch = String(command || "").match(/\beval\s+'([^']+)'/);
  let cmd = evalMatch ? evalMatch[1] : String(command || "");
  cmd = cmd
    .replaceAll(HOME, "~")
    .replace(/;\s*echo\s+exit=\$\?\s*$/, "")
    .replace(/^cd\s+[^\s;&]+\s*&&\s*/, "")
    .trim();
  if (!cmd) return "Background command";
  if (cmd.length > 56) cmd = `${cmd.slice(0, 55)}…`;
  return cmd;
}


function descendsFrom(pid, rootPid, procTable) {
  if (!pid || !rootPid || !procTable) return false;
  let current = pid;
  for (let i = 0; i < 25 && current > 1; i += 1) {
    if (current === rootPid) return true;
    current = procTable.get(current)?.ppid ?? 0;
  }
  return false;
}

function discoverDelegatedRuns(rootPid, cwd, procTable) {
  if (!rootPid || !fs.existsSync(DELEGATED_RUNS_DIR)) return [];
  const now = Date.now();
  const list = [];
  for (const file of fs.readdirSync(DELEGATED_RUNS_DIR)) {
    if (!file.endsWith(".json")) continue;
    let run;
    try {
      run = JSON.parse(fs.readFileSync(path.join(DELEGATED_RUNS_DIR, file), "utf8"));
    } catch {
      continue;
    }
    const ownedByRoot = Number(run.parentPid) === Number(rootPid) || (run.status === "running" && descendsFrom(Number(run.pid), Number(rootPid), procTable));
    if (!ownedByRoot) continue;
    const finishedMs = run.finishedAt ? Date.parse(run.finishedAt) : 0;
    if (run.status !== "running" && now - finishedMs > 10 * 60 * 1000) continue;
    const label = run.agent === "codex" ? "Codex" : run.agent === "agy" ? "Gemini" : "Claude";
    const firstLine = String(run.prompt || "").split("\n").find((l) => l.trim()) || "";
    const fmtM = formatModelAndEffort(run.agent, run.model, run.effort);
    list.push({
      id: run.sessionId ? String(run.sessionId) : `run:${run.runId}`,
      provider: run.agent,
      kind: "subagent",
      title: humanizeTitle(firstLine, `${label} task`),
      cwd: shortProject(run.cwd || cwd),
      rawCwd: run.cwd || cwd || HOME,
      status: run.status === "running" ? "active" : "done",
      startedAtMs: Date.parse(run.startedAt) || 0,
      model: fmtM.model || run.model || null,
      effort: fmtM.effort || run.effort || null,
      modelLabel: `${label} · ${fmtM.label || run.model || ""}`.trim(),
      updatedAtMs: finishedMs || Date.parse(run.startedAt) || now,
      lastLine: run.status === "running" ? "" : String(run.output || run.error || "").split("\n").filter(Boolean).at(-1) || "",
      tmuxHints: [`${run.agent}-run-${String(run.runId).slice(0, 6)}`],
      resumable: false,
    });
  }
  return list;
}

function discoverBackgroundTasksForRoot(rootPid, procTable, claimedAgentPids) {
  if (!rootPid) return [];
  const childrenByPpid = new Map();
  for (const p of procTable.values()) {
    if (!childrenByPpid.has(p.ppid)) childrenByPpid.set(p.ppid, []);
    childrenByPpid.get(p.ppid).push(p);
  }

  function hasClaimedDescendant(pid) {
    const stack = [pid];
    const seen = new Set();
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      if (claimedAgentPids.has(cur)) return true;
      for (const ch of childrenByPpid.get(cur) || []) stack.push(ch.pid);
    }
    return false;
  }

  const tasks = [];
  for (const p of childrenByPpid.get(rootPid) || []) {
    const cmd = p.command || "";
    if (/codex-stdio|mcp-remote|app-server|\buv\s+run\b/i.test(cmd)) continue;
    if (hasClaimedDescendant(p.pid)) continue;

    const program = path.basename(cmd.trim().split(/\s+/)[0] || "");
    if (program === "codex" && !/app-server|mcp-servers|daemon/i.test(cmd)) {
      tasks.push({
        id: `proc:${p.pid}`,
        provider: "codex",
        kind: "task",
        title: cleanBackgroundShellTitle(cmd),
        modelLabel: "Codex · background",
        status: "active",
        updatedAtMs: Date.now(),
        resumable: false,
      });
      continue;
    }

    if (program === "agy") {
      tasks.push({
        id: `proc:${p.pid}`,
        provider: "agy",
        kind: "task",
        title: cleanBackgroundShellTitle(cmd),
        modelLabel: "Antigravity · background",
        status: "active",
        updatedAtMs: Date.now(),
        resumable: false,
      });
      continue;
    }

    if (/\beval\s+'/.test(cmd)) {
      const title = cleanBackgroundShellTitle(cmd);
      if (/progress\/server\.mjs/.test(title)) continue;
      tasks.push({
        id: `bg:${p.pid}`,
        provider: "shell",
        kind: "task",
        title,
        modelLabel: "Background command",
        status: "active",
        updatedAtMs: Date.now(),
        resumable: false,
      });
    }
  }
  return tasks;
}

function discoverClaudeThreads(procTable, { limit = 12 } = {}) {
  const dir = path.join(HOME, ".claude/sessions");
  const rawSessions = [];
  const parked = [];
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
        if (!isPidAlive(data.pid)) continue;
        const successorId = successorSessionId(data);
        if (successorId) {
          parked.push({
            pid: Number(data.pid),
            oldId: data.sessionId,
            successorId,
            startedAtMs: Number(data.startedAt) || 0,
            tmuxHint: data.tmux ? String(data.tmux).split(":")[0] : null,
          });
          continue;
        }
        const preview = readClaudePreview(data.cwd, data.sessionId, null, 3);
        const transcriptFile = findClaudeTranscript(data.cwd, data.sessionId);
        const promptTitle = transcriptFile ? readFirstUserPrompt(transcriptFile) : "";
        const savedName = data.nameSource !== "derived" ? data.name : "";
        const displayTitle = humanizeTitle(
          preview.customTitle || savedName || promptTitle,
          "New Claude session",
        );
        const fmtM = formatModelAndEffort("claude", preview.model, preview.effort || getDefaultClaudeEffort());
        rawSessions.push({
          id: data.sessionId || String(data.pid),
          pid: Number(data.pid),
          entrypoint: data.entrypoint || "cli",
          provider: "claude",
          kind: data.entrypoint === "sdk-cli" ? "worker" : "main",
          title: displayTitle,
          cwd: shortProject(data.cwd),
          rawCwd: data.cwd || HOME,
          filePath: transcriptFile || undefined,
          status: "active",
          liveState: data.status || "active",
          startedAtMs: Number(data.startedAt) || 0,
          readyAtMs: data.status === "idle" || data.status === "waiting" ? preview.readyAtMs : null,
          tmuxHint: data.tmux ? String(data.tmux).split(":")[0] : null,
          bgJob: data.kind === "bg" && data.jobId ? String(data.jobId) : null,
          model: fmtM.model || null,
          effort: fmtM.effort || null,
          modelLabel: fmtM.label || "",
          updatedAtMs: preview.lastActivityMs || data.updatedAt || data.startedAt || Date.now(),
          lastLine: preview.lines.at(-1) || "",
          resumable: Boolean(data.sessionId),
          children: [],
        });
      } catch {
        // Ignore malformed file.
      }
    }
  }

  for (const old of parked) {
    const current = rawSessions.find((s) => s.id === old.successorId);
    if (!current) continue;
    current.tmuxHint = current.tmuxHint || old.tmuxHint;
    current.startedAtMs = old.startedAtMs || current.startedAtMs;
    current.parkedPids = [...(current.parkedPids || []), old.pid];
  }

  const pidMap = new Map(rawSessions.map((s) => [s.pid, s]));
  const allPids = new Set(pidMap.keys());
  const roots = [];

  const childAgentPids = new Set();
  for (const s of rawSessions) {
    const ancestorPid = findAncestorPid(s.pid, allPids, procTable);
    if (ancestorPid && pidMap.has(ancestorPid)) {
      s.kind = "worker";
      childAgentPids.add(s.pid);
      pidMap.get(ancestorPid).children.push(s);
    } else {
      roots.push(s);
    }
  }

  const dedupedRoots = new Map();
  for (const root of roots) {
    const subagents = discoverClaudeSubagents(root.rawCwd, root.id);
    const rootPids = [root.pid, ...(root.parkedPids || [])];
    delete root.parkedPids;
    const bgTasks = rootPids.flatMap((pid) => discoverBackgroundTasksForRoot(pid, procTable, childAgentPids));
    const delegated = rootPids.flatMap((pid) => discoverDelegatedRuns(pid, root.rawCwd, procTable));
    root.children.push(...subagents, ...delegated, ...bgTasks);
    root.children.sort(compareWorkOrder);
    const existing = dedupedRoots.get(root.id);
    if (!existing) {
      root.tmuxHints = root.tmuxHint ? [root.tmuxHint] : [];
      dedupedRoots.set(root.id, root);
    } else {
      const hints = new Set([...(existing.tmuxHints || []), ...(root.tmuxHint ? [root.tmuxHint] : [])]);
      if (root.children.length > existing.children.length || root.updatedAtMs > existing.updatedAtMs) {
        root.tmuxHints = [...hints];
        dedupedRoots.set(root.id, root);
      } else {
        existing.tmuxHints = [...hints];
      }
    }
  }

  const activeList = [...dedupedRoots.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  const historical = discoverHistoricalClaudeThreads(
    new Set([...dedupedRoots.keys(), ...parked.map((old) => old.oldId)]),
    limit,
  );
  return [...activeList, ...historical];
}

function indexCodexTranscripts() {
  const map = new Map();
  const root = path.join(HOME, ".codex/sessions");
  if (!fs.existsSync(root)) return map;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith(".jsonl")) {
          const m = entry.name.match(/([0-9a-f-]{36})\.jsonl$/i);
          if (m) map.set(m[1], full);
        }
      }
    } catch {
      // Ignore unreadable dir.
    }
  }
  return map;
}

function readCodexRolloutMeta(file) {
  if (!file || !fs.existsSync(file)) return { model: null, effort: null, cwd: null };
  try {
    const stat = fs.statSync(file);
    const fd = fs.openSync(file, "r");
    let model = null;
    let effort = null;
    let cwd = null;
    try {
      const headLen = Math.min(stat.size, 8192);
      const headBuf = Buffer.alloc(headLen);
      fs.readSync(fd, headBuf, 0, headLen, 0);
      for (const line of headBuf.toString("utf8").split("\n")) {
        if (!line) continue;
        try {
          const ev = JSON.parse(line);
          if (ev.type === "session_meta" && ev.payload?.cwd) cwd = ev.payload.cwd;
          if (ev.type === "turn_context") {
            if (ev.payload?.cwd && !cwd) cwd = ev.payload.cwd;
            if (ev.payload?.model) model = ev.payload.model;
            if (ev.payload?.effort) effort = ev.payload.effort;
          }
        } catch {
          continue;
        }
      }
      if (stat.size > headLen) {
        const tailLen = Math.min(stat.size, 32768);
        const tailBuf = Buffer.alloc(tailLen);
        fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
        for (const line of tailBuf.toString("utf8").split("\n")) {
          if (!line) continue;
          try {
            const ev = JSON.parse(line);
            if (ev.type === "turn_context") {
              if (ev.payload?.model) model = ev.payload.model;
              if (ev.payload?.effort) effort = ev.payload.effort;
            }
          } catch {
            continue;
          }
        }
      }
    } finally {
      fs.closeSync(fd);
    }
    return { model, effort, cwd };
  } catch {
    return { model: null, effort: null, cwd: null };
  }
}

const CODEX_STATE_PATH = path.join(HOME, ".codex/state_5.sqlite");

function codexInteractiveProcesses(procTable) {
  return [...procTable.values()].filter((proc) => {
    const [bin, subcommand] = proc.command.split(/\s+/);
    return path.basename(bin) === "codex" && proc.tty !== "??" &&
      !/^(app-server|exec|review|mcp|queue|archive|delete)$/i.test(subcommand || "");
  });
}

function codexProcessId(proc) {
  return codexOpenSession(proc.pid) || resumeId("codex", proc.command.split(/\s+/).slice(1));
}

function readCodexPaneName(title) {
  const name = String(title || "").replace(/^[\u2800-\u28ff]\s*/u, "").split(" | ")[0].trim();
  if (!name) return null;
  let db;
  try {
    db = new DatabaseSync(CODEX_STATE_PATH, { readOnly: true });
    const matches = db.prepare("SELECT id, name, cwd FROM threads WHERE name = ? AND archived = 0 LIMIT 2").all(name);
    return matches.length === 1 ? matches[0] : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

function readCodexThreads(sessionId, limit = 12) {
  let db;
  try {
    if (!fs.existsSync(CODEX_STATE_PATH)) return [];
    db = new DatabaseSync(CODEX_STATE_PATH, { readOnly: true });
    const fields = "id, name, title, first_user_message, cwd, updated_at_ms, model, reasoning_effort, rollout_path";
    if (sessionId) {
      return db.prepare(`SELECT ${fields} FROM threads WHERE archived = 0 AND id = ?`).all(sessionId);
    }
    return db.prepare(`SELECT ${fields} FROM threads WHERE archived = 0 AND (first_user_message <> '' OR name <> '') ORDER BY updated_at_ms DESC LIMIT ?`).all(limit);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export function readThreadTitle({ provider, sessionId, cwd, messages }) {
  const firstMessage = messages.find((message) => message.role === "user")?.text;
  if (provider === "codex") {
    const [row] = readCodexThreads(sessionId);
    return humanizeTitle(row?.name || row?.title || row?.first_user_message || firstMessage, "");
  }
  if (provider === "claude") {
    const file = findClaudeTranscript(cwd, sessionId);
    const preview = readTranscriptFile(file, 1);
    return humanizeTitle(preview.customTitle || (file && readFirstUserPrompt(file)) || firstMessage, "");
  }
  return humanizeTitle(firstMessage, "");
}

function discoverCodexThreads(procTable, { limit = 8 } = {}) {
  const indexPath = path.join(HOME, ".codex/session_index.jsonl");
  const rolloutFiles = indexCodexTranscripts();
  const byId = new Map();
  if (fs.existsSync(indexPath)) {
    try {
      const lines = fs.readFileSync(indexPath, "utf8").split("\n").filter(Boolean);
      for (const line of lines) {
        try {
          const item = JSON.parse(line);
          if (!item.id || !rolloutFiles.has(item.id)) continue;
          const ts = Date.parse(item.updated_at || "") || 0;
          const prev = byId.get(item.id);
          if (!prev || ts >= prev.updatedAtMs) {
            byId.set(item.id, {
              id: item.id,
              provider: "codex",
              kind: "main",
              title: humanizeTitle(item.thread_name, "New Codex session"),
              cwd: shortProject(DEFAULT_CWD),
              rawCwd: DEFAULT_CWD,
              status: "idle",
              updatedAtMs: ts,
              lastLine: "",
              resumable: true,
              children: [],
            });
          }
        } catch {
          // Ignore malformed line.
        }
      }
    } catch {
      // Ignore read errors.
    }
  }

  const liveIds = new Set(codexInteractiveProcesses(procTable).map(codexProcessId).filter(Boolean));
  const stateRows = readCodexThreads(null, limit);
  for (const id of liveIds) {
    if (!stateRows.some((row) => row.id === id)) stateRows.push(...readCodexThreads(id));
  }
  const stateById = new Map(stateRows.map((row) => [row.id, row]));
  for (const row of stateRows) {
    const existing = byId.get(row.id);
    byId.set(row.id, {
      id: row.id,
      provider: "codex",
      kind: "main",
      title: humanizeTitle(row.name || existing?.title || row.title || row.first_user_message, "New Codex session"),
      cwd: shortProject(row.cwd),
      rawCwd: row.cwd || HOME,
      status: liveIds.has(row.id) ? "active" : "idle",
      updatedAtMs: Math.max(row.updated_at_ms || 0, existing?.updatedAtMs || 0),
      lastLine: "",
      resumable: true,
      children: [],
    });
  }

  const list = [...byId.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .filter((item, index) => item.status === "active" || index < limit);
  const defaults = getDefaultCodexConfig();
  for (const item of list) {
    const row = stateById.get(item.id);
    const file = rolloutFiles.get(item.id) || row?.rollout_path;
    const meta = readCodexRolloutMeta(file);
    if (file) item.filePath = file;
    if (meta.cwd) {
      item.rawCwd = meta.cwd;
      item.cwd = shortProject(meta.cwd);
    }
    const fmtM = formatModelAndEffort("codex", meta.model || row?.model || defaults.model, meta.effort || row?.reasoning_effort || defaults.effort);
    item.model = fmtM.model;
    item.effort = fmtM.effort;
    item.modelLabel = fmtM.label;
  }
  return list;
}

let agyCache = { at: 0, limit: 0, list: [] };
function discoverAgyThreads(procTable, force = false, { limit = 8 } = {}) {
  const activeAgyIds = new Set();
  for (const p of procTable.values()) {
    const m = p.command.match(/\bagy\b.*(?:--resume|--conversation|-r)\s+([0-9a-f-]{36})/);
    if (m) activeAgyIds.add(m[1]);
  }

  if (force || agyCache.limit < limit || Date.now() - agyCache.at >= 4000) {
    const dbPath = path.join(HOME, ".gemini/antigravity-cli/conversation_summaries.db");
    if (fs.existsSync(dbPath)) {
      let db = null;
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
        const sqlLimit = Math.max(16, limit * 2);
        const rows = db
          .prepare(
            `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris, status, parent_conversation_id, not_fully_idle
             FROM conversation_summaries
             WHERE step_count > 0
             ORDER BY last_modified_time DESC
             LIMIT ?`
          )
          .all(sqlLimit);

        const list = [];
        for (const row of rows) {
          const rawTitle = String(row.title || "").trim();
          const fallbackPreview = Number(row.step_count) >= 2 ? String(row.preview || "").trim() : "";
          const cleanTitle = rawTitle || fallbackPreview;
          if (!cleanTitle || /^(Reply with only:|\/plan Reply|\(untitled\))/i.test(cleanTitle)) continue;
          let rawCwd = DEFAULT_CWD;
          try {
            const uris = JSON.parse(row.workspace_uris || "[]");
            if (Array.isArray(uris) && uris[0] && String(uris[0]).startsWith("file://")) {
              rawCwd = decodeURIComponent(String(uris[0]).replace(/^file:\/\//, ""));
            }
          } catch {
            // Keep default cwd.
          }
          const id = row.conversation_id;
          const agyMeta = readAgyChat(id, 1);
          const dbTs = Date.parse(String(row.last_modified_time || "").replace(" ", "T")) || 0;
          const ts = Math.max(dbTs, agyMeta.updatedAtMs || 0);
          const runStatus = String(row.status || "");
          const waiting = /WAITING|NEEDS_INPUT/.test(runStatus);
          const working = !waiting && (runStatus.includes("RUNNING") || Boolean(row.not_fully_idle));
          list.push({
            id,
            provider: "agy",
            kind: row.parent_conversation_id ? "subagent" : "main",
            parentId: row.parent_conversation_id || null,
            title: humanizeTitle(cleanTitle, "Antigravity session"),
            cwd: shortProject(rawCwd),
            rawCwd,
            status: working || activeAgyIds.has(id) ? "active" : "idle",
            liveState: working ? "busy" : "idle",
            readyAtMs: working ? null : agyMeta.readyAtMs,
            model: agyMeta.model || null,
            effort: agyMeta.effort || null,
            modelLabel: agyMeta.modelLabel || "",
            updatedAtMs: ts,
            lastLine: "",
            resumable: true,
            children: [],
          });
        }

        const byId = new Map(list.map((item) => [item.id, item]));
        const roots = [];
        for (const item of list) {
          if (item.parentId && byId.has(item.parentId)) {
            byId.get(item.parentId).children.push(item);
          } else {
            roots.push(item);
          }
        }
        for (const root of list) root.children.sort(compareWorkOrder);
        agyCache = { at: Date.now(), limit, list: roots.slice(0, limit) };
      } catch {
        // Keep stale cache if DB is locked momentarily.
      } finally {
        if (db) {
          try {
            db.close();
          } catch {
            // Ignore close error.
          }
        }
      }
    }
  }

  const holdersFor = liveHolderIndex();
  return agyCache.list
    .map((item) => ({
      ...item,
      status: activeAgyIds.has(item.id) || holdersFor("agy", item.id).length > 0 || item.status === "active" ? "active" : "idle",
    }))
    .sort((a, b) => {
      if (a.status === "active" && b.status !== "active") return -1;
      if (b.status === "active" && a.status !== "active") return 1;
      return b.updatedAtMs - a.updatedAtMs;
    });
}

export function findSessionIdsByTmuxPanes(panePidMap) {
  const procTable = getProcessTable();
  const paneOwnerByPid = new Map();
  for (const [tmuxName, pids] of panePidMap.entries()) {
    for (const pid of pids) paneOwnerByPid.set(pid, tmuxName);
  }
  const allPanePids = new Set(paneOwnerByPid.keys());
  const sessionByTmux = new Map();

  const claudeDir = path.join(HOME, ".claude/sessions");
  if (fs.existsSync(claudeDir)) {
    for (const file of fs.readdirSync(claudeDir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(claudeDir, file), "utf8"));
        if (!isPidAlive(data.pid) || !data.sessionId) continue;
        const anc = findAncestorPid(data.pid, allPanePids, procTable);
        if (anc && paneOwnerByPid.has(anc)) {
          sessionByTmux.set(paneOwnerByPid.get(anc), {
            provider: "claude",
            sessionId: successorSessionId(data) || data.sessionId,
            cwd: data.cwd,
            title: data.name,
          });
        }
      } catch {
        // Ignore malformed file.
      }
    }
  }
  const codexProcesses = codexInteractiveProcesses(procTable);
  if (!codexProcesses.length) return sessionByTmux;
  let paneTitles = new Map();
  try {
    const result = execFileSync("/opt/homebrew/bin/tmux", ["list-panes", "-a", "-F", "#{pane_pid}\t#{pane_title}"], { encoding: "utf8" });
    paneTitles = new Map(result.trimEnd().split("\n").map((line) => {
      const [pid, title] = line.split("\t");
      return [Number(pid), title];
    }));
  } catch {
    // A tmux session can disappear while discovery runs.
  }
  for (const proc of codexProcesses) {
    const panePid = allPanePids.has(proc.pid) ? proc.pid : findAncestorPid(proc.pid, allPanePids, procTable);
    const name = paneOwnerByPid.get(panePid);
    if (!name) continue;
    const processId = codexProcessId(proc);
    const fromTitle = processId ? null : readCodexPaneName(paneTitles.get(panePid));
    const sessionId = processId || fromTitle?.id;
    if (sessionId) {
      sessionByTmux.set(name, { provider: "codex", sessionId, title: fromTitle?.name, cwd: fromTitle?.cwd });
    }
  }
  return sessionByTmux;
}

export function discoverAllMacSessions({ force = false, limit = null, provider = null } = {}) {
  const procTable = getProcessTable();
  const claudeLimit = limit ?? 12;
  const agyLimit = limit ?? 8;
  const codexLimit = limit ?? 8;
  const all = [];
  if (!provider || provider === "claude") all.push(...discoverClaudeThreads(procTable, { limit: claudeLimit }));
  if (!provider || provider === "agy") all.push(...discoverAgyThreads(procTable, force, { limit: agyLimit }));
  if (!provider || provider === "codex") all.push(...discoverCodexThreads(procTable, { limit: codexLimit }));
  const delegated = delegatedSessionIds();
  const visible = all.filter((thread) => thread.provider === "claude" || !delegated.has(String(thread.id)));
  return visible.sort((a, b) => {
    if (a.status === "active" && b.status !== "active") return -1;
    if (b.status === "active" && a.status !== "active") return 1;
    return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
  });
}
