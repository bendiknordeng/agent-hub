import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { dataPath, ensureDataDir } from "./paths.mjs";

// Remembers which agents are open, so `a restore` can bring them back after the Mac or the terminal app restarts.
const FILE = dataPath("open-sessions.json");
const RESTART_TOLERANCE_MS = 60_000;
const SAME_EVENT_MS = 10 * 60_000;
const KEEP_MS = 7 * 24 * 60 * 60_000;

const keyOf = (item) => `${item.provider}:${item.id}`;

function read() {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return { bootMs: Number(saved.bootMs) || 0, open: saved.open ?? [], lost: saved.lost ?? [] };
  } catch {
    return { bootMs: 0, open: [], lost: [] };
  }
}

let bootMs = null;
function macBootMs() {
  if (bootMs !== null) return bootMs;
  const out = execFileSync("/usr/sbin/sysctl", ["-n", "kern.boottime"], { encoding: "utf8", timeout: 2000 });
  bootMs = Number(out.match(/sec\s*=\s*(\d+)/)?.[1] || 0) * 1000;
  return bootMs;
}

/** One agent that disappears was closed on purpose. Several at once, or any across a restart, were lost. */
export function nextOpenSessions(saved, live, { bootMs: boot, now }) {
  const liveKeys = new Set(live.map(keyOf));
  const liveTmux = new Set(live.map((item) => item.tmuxName));
  const gone = saved.open.filter((item) => !liveKeys.has(keyOf(item)) && !liveTmux.has(item.tmuxName));
  const restarted = saved.bootMs > 0 && Math.abs(boot - saved.bootMs) > RESTART_TOLERANCE_MS;
  let lost = saved.lost;
  if (gone.length > 1 || (restarted && gone.length > 0)) {
    const goneKeys = new Set(gone.map(keyOf));
    lost = [
      ...lost.filter((item) => now - item.lostAtMs < SAME_EVENT_MS && !goneKeys.has(keyOf(item))),
      ...gone.map((item) => ({ ...item, lostAtMs: now })),
    ];
  }
  lost = lost.filter((item) => !liveKeys.has(keyOf(item)) && now - item.lostAtMs < KEEP_MS);
  return { bootMs: boot, open: live, lost };
}

export function recordOpenSessions(threads) {
  const live = threads
    .filter((t) => t.kind === "main" && t.tmuxName && t.id && !String(t.id).startsWith("tmux:"))
    .map((t) => ({ provider: t.provider, id: t.id, tmuxName: t.tmuxName, cwd: t.rawCwd || "", title: t.title || "" }))
    .sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  const saved = read();
  const next = nextOpenSessions(saved, live, { bootMs: macBootMs(), now: Date.now() });
  if (JSON.stringify(next) === JSON.stringify(saved)) return;
  ensureDataDir();
  const temp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(temp, FILE);
}

export function lostSessions() {
  return read().lost;
}
