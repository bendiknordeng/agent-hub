import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { threadGit } from "./enrichment.mjs";
import { HOME, NODE_BIN, TAILSCALE_BIN, dataPath, expandHome } from "./paths.mjs";
import { listeningPorts, processFamily, processTable, servesPages, workingDirectories } from "./server-processes.mjs";

// The web app a thread works on, on a private address. Each one has its own runner process, so a restart of Agent Hub leaves it running.
const DIR = dataPath("servers");
const RUNNER = fileURLToPath(new URL("./app-runner.mjs", import.meta.url));
const CONFIG = path.join(HOME, ".config", "agent-hub", "servers.json");
const FIRST_PORT = 8445;
const LAST_PORT = 8460;
const MAC_SCAN_MS = 10_000;
// Only these count as a project's dev server. Other tools in the same folder also answer with web pages.
export const DEV_SERVER = /(?:^|[\s/])(?:vite|next|next-server|astro|nuxt|webpack|parcel|rsbuild|wrangler)(?:[\s./]|$)|\sdev(?:\s|$)/;
const run = promisify(execFile);

const stateFile = (id) => path.join(DIR, `${id}.json`);
export const logFile = (id) => path.join(DIR, `${id}.log`);
const idFor = (root) => crypto.createHash("sha256").update(root).digest("hex").slice(0, 12);

export function readServer(id) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(id), "utf8"));
  } catch {
    return null;
  }
}

export function writeServer(server) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const temp = `${stateFile(server.id)}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(server, null, 2), { mode: 0o600 });
  fs.renameSync(temp, stateFile(server.id));
}

export async function tailscale(...args) {
  const { stdout } = await run(TAILSCALE_BIN, args, { timeout: 15_000, env: { ...process.env, TAILSCALE_BE_CLI: "1" } });
  return stdout;
}

async function servedPorts() {
  const { TCP = {} } = JSON.parse((await tailscale("serve", "status", "--json")) || "{}");
  return new Map(Object.entries(TCP).map(([port, target]) => [Number(port), target.TCPForward || ""]));
}

/** Takes the address off Tailscale, unless something else has taken it over since. */
export async function closeAddress(server) {
  if (!server.proxyPort) return;
  const target = (await servedPorts()).get(server.publicPort);
  if (target?.endsWith(`:${server.proxyPort}`)) await tailscale("serve", `--tcp=${server.publicPort}`, "off");
}

function isRunnerAlive(server, table) {
  const command = table.get(server.runnerPid)?.command || "";
  return command.includes("app-runner") && command.includes(server.id);
}

function lastLogLines(id, count) {
  try {
    const text = fs.readFileSync(logFile(id), "utf8").slice(-8000);
    return text
      .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-count);
  } catch {
    return [];
  }
}

let snapshot = { at: 0, servers: [] };
let scanning = null;
const pages = new Map();

async function scanMac(table, repos, managed) {
  const ports = (await listeningPorts()).filter(({ pid }) => !managed.has(pid) && DEV_SERVER.test(table.get(pid)?.command || ""));
  const folders = await workingDirectories([...new Set(ports.map(({ pid }) => pid))]);
  const found = [];
  for (const { pid, port } of ports) {
    const git = threadGit({ rawCwd: folders.get(pid) });
    if (!git || !repos.has(git.commonGitDir) || found.some((item) => item.root === git.root)) continue;
    const { root } = git;
    const key = `${pid}:${port}`;
    if (!pages.get(key)) pages.set(key, await servesPages(port));
    if (pages.get(key)) found.push({ id: idFor(root), root, status: "mac", localPort: port, pid, memoryMb: Math.round((table.get(pid)?.rssKb || 0) / 1024) });
  }
  return found;
}

async function scan(threads) {
  const table = await processTable();
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((name) => name.endsWith(".json")) : [];
  const servers = [];
  const managed = new Set();
  for (const name of files) {
    const server = readServer(name.slice(0, -5));
    if (!server) continue;
    if (server.status !== "failed" && !isRunnerAlive(server, table) && Date.now() - server.startedAtMs > 10_000) {
      await closeAddress(server);
      fs.rmSync(stateFile(server.id), { force: true });
      continue;
    }
    const family = server.commandPid ? processFamily(table, server.commandPid) : new Set();
    for (const pid of [...family, server.runnerPid]) managed.add(pid);
    const memoryKb = [...family].reduce((sum, pid) => sum + (table.get(pid)?.rssKb || 0), 0);
    servers.push({ ...server, memoryMb: Math.round(memoryKb / 1024) });
  }
  const repos = new Set(threads.map((thread) => threadGit(thread)?.commonGitDir).filter(Boolean));
  for (const server of servers) if (server.attachedPid) managed.add(server.attachedPid);
  const taken = new Set(servers.filter((server) => server.status !== "failed").map((server) => server.root));
  const onMac = (await scanMac(table, repos, managed)).filter((server) => !taken.has(server.root));
  const replaced = new Set(onMac.map((server) => server.root));
  const all = [...servers.filter((server) => !replaced.has(server.root)), ...onMac];
  return all.map((server) => {
    const git = threadGit({ rawCwd: server.root });
    return { ...server, name: git?.isLinkedWorktree ? git.worktreeName : path.basename(server.root), branch: git?.branch || "" };
  });
}

/** The last look at the Mac, with what each runner has written since. */
function latestServers() {
  return snapshot.servers.flatMap((server) => {
    if (server.status === "mac") return [server];
    const latest = readServer(server.id);
    return latest ? [{ ...server, ...latest }] : [];
  });
}

export async function listServers(threads, { fresh = false } = {}) {
  if (!fresh && Date.now() - snapshot.at < MAC_SCAN_MS) return latestServers();
  scanning ??= scan(threads)
    .then((servers) => {
      snapshot = { at: Date.now(), servers };
      return servers;
    })
    .finally(() => {
      scanning = null;
    });
  return scanning;
}

export function publicView(server) {
  const { id, status, url, error, localPort } = server;
  const logLines = { starting: 1, failed: 8 }[status] || 0;
  return { id, status, url, error, localPort, log: logLines ? lastLogLines(id, logLines) : [] };
}

/** Marks the threads whose app is up. Looks again in the background instead of keeping the thread list waiting. */
export function markApps(threads) {
  listServers(threads).catch((err) => console.error(`[${new Date().toISOString()}] could not list servers: ${err.message}`));
  const up = new Map(latestServers().filter((server) => ["running", "mac"].includes(server.status)).map((server) => [server.root, server.id]));
  for (const thread of threads) if (thread.status === "active") thread.appId = up.get(threadGit(thread)?.root) || null;
}

function projectCommand(git) {
  const mainCheckout = path.dirname(git.commonGitDir);
  if (fs.existsSync(CONFIG)) {
    const { projects = [] } = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    const project = projects.find((item) => path.resolve(expandHome(item.path)) === mainCheckout);
    if (project) return { command: expandHome(project.command), setup: project.setup || null, process: project.process || null };
  }
  try {
    const { scripts = {} } = JSON.parse(fs.readFileSync(path.join(git.root, "package.json"), "utf8"));
    if (!scripts.dev) return null;
  } catch {
    return null;
  }
  const managers = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"]];
  const manager = managers.find(([file]) => fs.existsSync(path.join(git.root, file)))?.[1] || "npm";
  return { command: `${manager} run dev` };
}

export async function findApp(thread, threads) {
  const git = threadGit(thread);
  if (!git) return { available: false, app: null };
  const server = (await listServers(threads)).find((item) => item.root === git.root);
  return { available: Boolean(server || projectCommand(git)), app: server ? publicView(server) : null };
}

export async function appThread(id, threads) {
  const server = (await listServers(threads)).find((item) => item.id === id);
  return server ? { rawCwd: server.root } : null;
}

async function freePublicPort() {
  const used = await servedPorts();
  for (const name of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    const server = name.endsWith(".json") ? readServer(name.slice(0, -5)) : null;
    if (server && server.status !== "failed") used.set(server.publicPort, "");
  }
  for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) if (!used.has(port)) return port;
  throw new Error("All private addresses are in use. Unused apps close by themselves after 30 minutes.");
}

let starting = Promise.resolve();

/** Puts the app on a private address, and starts its dev server unless one is running already. */
export function openApp(thread, threads) {
  const next = starting.then(async () => {
    const git = threadGit(thread);
    const project = git && projectCommand(git);
    const current = git && (await listServers(threads, { fresh: true })).find((item) => item.root === git.root);
    if (!project && !current) throw new Error("This folder has no web app to open.");
    if (current && ["starting", "running"].includes(current.status)) return current;
    const { Self } = JSON.parse(await tailscale("status", "--json"));
    const host = Self?.DNSName?.replace(/\.$/, "");
    if (!host) throw new Error("Tailscale is not signed in on the Mac.");
    const id = idFor(git.root);
    const publicPort = await freePublicPort();
    const server = {
      id,
      root: git.root,
      ...project,
      project: git.commonGitDir,
      status: "starting",
      publicPort,
      url: `https://${host}:${publicPort}`,
      hubUrl: `https://${host}`,
      startedAtMs: Date.now(),
      ...(current?.status === "mac" ? { attachedPid: current.pid, localPort: current.localPort } : {}),
    };
    fs.rmSync(logFile(id), { force: true });
    writeServer(server);
    const child = spawn(NODE_BIN, [RUNNER, id], { cwd: git.root, detached: true, stdio: "ignore" });
    child.unref();
    snapshot.at = 0;
    return server;
  });
  starting = next.catch(() => {});
  return next;
}
