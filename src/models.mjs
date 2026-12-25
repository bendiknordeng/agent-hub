import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AGY_BIN, dataPath, ensureDataDir } from "./paths.mjs";

// The model lists come from what each CLI already knows, so a new model shows up without a code change:
// Claude Code's server-fed model cache, Codex's model cache, and `agy models`.
const HOME = os.homedir();
const CLAUDE_STATE = path.join(HOME, ".claude.json");
const CODEX_MODELS = path.join(HOME, ".codex/models_cache.json");
const CODEX_CONFIG = path.join(HOME, ".codex/config.toml");
const AGY_CACHE = dataPath("agy-models.json");

const LOCAL_TTL_MS = 60_000;
const AGY_TTL_MS = 60 * 60_000;
const AGY_RETRY_MS = 5 * 60_000;

const CLAUDE_FAMILIES = ["opus", "fable", "sonnet", "haiku"];
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];
const AGY_EFFORT_RE = /^(gemini-.+)-(low|medium|high|xhigh|max)$/i;
const AGY_FALLBACK = ["neon", "carbon", "hydrogen"].flatMap((family) =>
  ["low", "medium", "high"].map((effort) => `gemini-4-${family}-${effort}`),
);

function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function cached(ttlMs, load) {
  let value;
  let loadedAt = 0;
  return () => {
    if (!loadedAt || Date.now() - loadedAt > ttlMs) {
      value = load();
      loadedAt = Date.now();
    }
    return value;
  };
}

function parseClaudeModel(raw) {
  const m = String(raw || "").match(/claude-(opus|fable|sonnet|haiku)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/i);
  if (!m) return null;
  const family = m[1].toLowerCase();
  const major = Number(m[2]);
  const minor = Number(m[3] || 0);
  return {
    family,
    major,
    minor,
    id: m[0].toLowerCase(),
    label: `${capitalize(family)} ${m[3] ? `${major}.${minor}` : major}`,
  };
}

const newestClaudeModels = cached(LOCAL_TTL_MS, () => {
  const newest = {};
  for (const key of Object.keys(readJson(CLAUDE_STATE)?.additionalModelCostsCache || {})) {
    const model = parseClaudeModel(key);
    if (!model) continue;
    const best = newest[model.family];
    if (!best || model.major > best.major || (model.major === best.major && model.minor > best.minor)) {
      // The full key keeps the date suffix that older model IDs need.
      newest[model.family] = { ...model, id: key };
    }
  }
  return newest;
});

export function describeClaudeModel(raw) {
  const parsed = parseClaudeModel(raw);
  if (parsed) return { id: String(raw).replace(/\[.*$/, ""), label: parsed.label };
  const family = CLAUDE_FAMILIES.find((name) => String(raw).toLowerCase().includes(name));
  if (!family) return { id: raw, label: raw };
  const newest = newestClaudeModels()[family];
  if (String(raw).toLowerCase() === family && newest) return { id: newest.id, label: newest.label };
  return { id: family, label: capitalize(family) };
}

/** A saved alias such as "opus" says less than the version the transcript recorded. */
export function preferRecordedModel(savedModel, recordedModel) {
  if (!savedModel) return recordedModel;
  const alias = String(savedModel).toLowerCase();
  if (CLAUDE_FAMILIES.includes(alias) && parseClaudeModel(recordedModel)?.family === alias) return recordedModel;
  return savedModel;
}

function claudeCatalog() {
  const newest = newestClaudeModels();
  return {
    name: "Claude",
    models: CLAUDE_FAMILIES.map((family) => ({
      id: newest[family]?.id || family,
      label: newest[family]?.label || capitalize(family),
      efforts: CLAUDE_EFFORTS,
    })),
    defaultModel: newest.opus?.id || "opus",
    defaultEffort: "high",
  };
}

export function codexLabel(slug) {
  const m = String(slug || "").match(/^gpt-([\d.]+)(?:-(.+))?$/i);
  if (!m) return slug;
  return m[2] ? `GPT-${m[1]} ${m[2].split("-").map(capitalize).join(" ")}` : `GPT-${m[1]}`;
}

const listedCodexModels = cached(LOCAL_TTL_MS, () =>
  (readJson(CODEX_MODELS)?.models || [])
    .filter((m) => m.slug && m.visibility === "list")
    .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
    .map((m) => ({
      id: m.slug,
      label: codexLabel(m.slug),
      efforts: (m.supported_reasoning_levels || []).map((level) => level.effort).filter(Boolean),
    })),
);

export function getDefaultCodexConfig() {
  let raw = "";
  try {
    raw = fs.readFileSync(CODEX_CONFIG, "utf8");
  } catch {
    // No config yet: use the first model Codex lists.
  }
  const model = raw.match(/^model\s*=\s*"([^"]+)"/m)?.[1];
  const effort = raw.match(/^model_reasoning_effort\s*=\s*"([^"]+)"/m)?.[1];
  return { model: model || listedCodexModels()[0]?.id || "gpt-6.2-sol", effort: effort || "high" };
}

function codexCatalog() {
  const defaults = getDefaultCodexConfig();
  const models = [...listedCodexModels()];
  if (!models.some((m) => m.id === defaults.model)) {
    models.unshift({ id: defaults.model, label: codexLabel(defaults.model), efforts: ["low", "medium", "high", "xhigh"] });
  }
  return { name: "Codex", models, defaultModel: defaults.model, defaultEffort: defaults.effort };
}

/** Splits "gemini-4-neon-high" into the model and the effort that Antigravity bakes into the name. */
export function describeAgyModel(raw) {
  const m = String(raw || "").match(AGY_EFFORT_RE);
  const id = m ? m[1].toLowerCase() : String(raw || "");
  const effort = m ? m[2].toLowerCase() : "";
  const orchestrator = id.match(/^gemini-pro-orchestrator(?:-(.+))?$/i);
  if (orchestrator) {
    return { id, effort, label: orchestrator[1] ? `Orchestrator (${capitalize(orchestrator[1])})` : "Orchestrator" };
  }
  return { id, effort, label: id.split("-").map(capitalize).join(" ") };
}

export function agyModelArg(model, effort) {
  const known = agyModels().find((m) => m.id === model);
  const takesEffort = known
    ? known.efforts.includes(effort)
    : /^gemini-/i.test(model) && !/orchestrator/i.test(model) && !AGY_EFFORT_RE.test(model);
  return effort && takesEffort ? `${model}-${effort}` : model;
}

let agyIds = null;
let agyFetchedAt = 0;
let agyTriedAt = 0;
let agyRefresh = null;

function loadAgyIds() {
  if (!agyIds) {
    const saved = readJson(AGY_CACHE);
    agyIds = saved?.ids?.length ? saved.ids : AGY_FALLBACK;
    agyFetchedAt = saved?.ids?.length ? saved.fetchedAt || 0 : 0;
  }
  return agyIds;
}

function agyModels() {
  const byId = new Map();
  for (const raw of loadAgyIds()) {
    const { id, effort, label } = describeAgyModel(raw);
    if (!byId.has(id)) byId.set(id, { id, label, efforts: [] });
    if (effort) byId.get(id).efforts.push(effort);
  }
  const models = [...byId.values()];
  for (const m of models) m.efforts.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
  return models;
}

/** `agy models` goes over the network, so it runs in the background and the last answer is kept on disk. */
export function refreshAgyModels() {
  loadAgyIds();
  const now = Date.now();
  if (agyRefresh || now - agyFetchedAt < AGY_TTL_MS || now - agyTriedAt < AGY_RETRY_MS) return agyRefresh;
  agyTriedAt = now;
  agyRefresh = new Promise((resolve) => {
    execFile(AGY_BIN, ["models"], { encoding: "utf8", timeout: 30_000 }, (err, stdout) => {
      const ids = String(stdout || "")
        .split("\n")
        .map((line) => line.trim().split(/\s+/)[0])
        .filter((id) => /^gemini-[a-z0-9._-]+$/i.test(id));
      if (!err && ids.length) {
        agyIds = ids;
        agyFetchedAt = Date.now();
        try {
          ensureDataDir();
          fs.writeFileSync(AGY_CACHE, JSON.stringify({ fetchedAt: agyFetchedAt, ids }));
        } catch (writeErr) {
          console.error(`[${new Date().toISOString()}] could not save Antigravity models: ${writeErr.message}`);
        }
      } else {
        console.error(`[${new Date().toISOString()}] could not list Antigravity models: ${err?.message || "empty list"}`);
      }
      agyRefresh = null;
      resolve();
    });
  });
  return agyRefresh;
}

function agyCatalog() {
  const models = agyModels();
  return { name: "Antigravity", models, defaultModel: models[0].id, defaultEffort: "high" };
}

export function getModelCatalog() {
  void refreshAgyModels();
  return { claude: claudeCatalog(), codex: codexCatalog(), agy: agyCatalog() };
}
