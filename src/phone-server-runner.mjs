// Runs one dev server for the phone: starts it, puts a private address in front, and stops it when nobody uses it.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { DEV_SERVER, closeAddress, logFile, readServer, tailscale, writeServer } from "./phone-servers.mjs";
import { clientsOf, listeningPorts, processFamily, processTable, servesPages } from "./server-processes.mjs";

const IDLE_STOP_MS = 30 * 60_000;
const START_LIMIT_MS = 10 * 60_000;
const HELPER_WAIT_MS = 20_000;
const STOP_GRACE_MS = 20_000;
const REPLACE_LIMIT_MS = 30_000;
const RETRY_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EPIPE"]);
const MAX_RETRIES = 20;

let server = readServer(process.argv[2]);
if (!server) process.exit(1);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const save = (change) => {
  server = { ...server, ...change };
  writeServer(server);
};

let owner = "";
let command = null;
let stopping = false;
let lastUsedMs = Date.now();
let openSockets = 0;
// Few connections at a time: a page load asks for hundreds of files, and dev servers drop some of them otherwise.
const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });

const STARTING_PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3">
<title>Starting</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#a1a1aa;font:16px -apple-system,sans-serif">Starting the server …</body>`;

const isOwner = (req) => Boolean(owner) && String(req.headers["tailscale-user-login"] || "").toLowerCase() === owner;

function forwardedHeaders(req) {
  const headers = { ...req.headers };
  // Cookies are shared between ports, so the key to Agent Hub would otherwise reach every dev server.
  const cookies = String(headers.cookie || "").split(/;\s*/).filter((item) => item && !item.startsWith("hub_token="));
  if (cookies.length) headers.cookie = cookies.join("; ");
  else delete headers.cookie;
  if (!server.keepHost) {
    const publicOrigin = headers.origin === server.url;
    headers.host = `localhost:${server.localPort}`;
    if (publicOrigin) headers.origin = `http://localhost:${server.localPort}`;
  }
  return headers;
}

function forward(req, res, attempt = 0) {
  const upstream = http.request(
    { host: "localhost", port: server.localPort, agent, method: req.method, path: req.url, headers: forwardedHeaders(req) },
    (answer) => {
      res.writeHead(answer.statusCode, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    if (res.headersSent) return res.destroy();
    if (req.method === "GET" && RETRY_CODES.has(error.code) && attempt < MAX_RETRIES && !res.destroyed) {
      return setTimeout(() => forward(req, res, attempt + 1), 250);
    }
    res.writeHead(502, { "content-type": "text/plain" }).end("The dev server does not answer.");
  });
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  if (req.method === "GET" || req.method === "HEAD") upstream.end();
  else req.pipe(upstream);
}

const proxy = http.createServer((req, res) => {
  if (!isOwner(req)) return res.writeHead(403, { "content-type": "text/plain" }).end("This address is private.");
  lastUsedMs = Date.now();
  if (server.status !== "running") return res.writeHead(503, { "content-type": "text/html; charset=utf-8" }).end(STARTING_PAGE);
  forward(req, res);
});
proxy.keepAliveTimeout = 120_000;
proxy.on("upgrade", (req, socket, head) => {
  if (!isOwner(req) || server.status !== "running") return socket.destroy();
  openSockets += 1;
  socket.on("close", () => {
    openSockets -= 1;
    lastUsedMs = Date.now();
  });
  const upstream = net.connect(server.localPort, "localhost", () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (const [name, value] of Object.entries(forwardedHeaders(req))) lines.push(`${name}: ${value}`);
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  upstream.on("close", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
  socket.on("close", () => upstream.destroy());
});

function signal(pids, name) {
  for (const pid of pids) {
    try {
      process.kill(pid, name);
    } catch {
      // Already gone.
    }
  }
}

async function stopCommand() {
  if (!command?.pid) return;
  const family = processFamily(await processTable(), command.pid);
  // Only the first one: dev scripts close what they started in the right order themselves.
  signal([-command.pid], "SIGTERM");
  const deadline = Date.now() + STOP_GRACE_MS;
  while (Date.now() < deadline) {
    const table = await processTable();
    if (![...family].some((pid) => table.has(pid))) return;
    await pause(500);
  }
  const table = await processTable();
  signal([...family].filter((pid) => table.has(pid)), "SIGKILL");
}

async function finish({ error = null } = {}) {
  if (stopping) return;
  stopping = true;
  save({ status: "stopping" });
  await closeAddress(server).catch(() => {});
  await stopCommand();
  if (error) save({ status: "failed", error, runnerPid: null, commandPid: null });
  else fs.rmSync(logFile(server.id).replace(/\.log$/, ".json"), { force: true });
  process.exit(0);
}

async function replaceMacServer() {
  const pid = server.replacesPid;
  if (!pid) return;
  const parent = (await processTable()).get(pid)?.ppid;
  signal([pid], "SIGTERM");
  // The script that started it cleans up after it, and refuses a new server until it is done.
  const deadline = Date.now() + REPLACE_LIMIT_MS;
  while (Date.now() < deadline) {
    const table = await processTable();
    const parentRuns = parent > 1 && /\bdev\b/.test(table.get(parent)?.command || "") && !/claude|codex|agy|tmux/.test(table.get(parent).command);
    if (!table.has(pid) && !parentRuns) return;
    await pause(500);
  }
}

let helperSeenMs = 0;

/** A project can start helpers that also show pages, so the dev server itself goes first. */
async function findPage() {
  const table = await processTable();
  const family = processFamily(table, command.pid);
  const ports = (await listeningPorts()).filter(({ pid }) => family.has(pid));
  const isMain = ({ pid }) => (server.process ? table.get(pid).command.includes(server.process) : DEV_SERVER.test(table.get(pid).command));
  for (const { port } of ports.filter(isMain)) if (await servesPages(port)) return port;
  if (server.process) return null;
  for (const { port } of ports) {
    if (!(await servesPages(port))) continue;
    helperSeenMs ||= Date.now();
    return Date.now() - helperSeenMs > HELPER_WAIT_MS ? port : null;
  }
  return null;
}

async function isUsedOnMac() {
  const family = processFamily(await processTable(), command.pid);
  return [...(await clientsOf(server.localPort))].some((pid) => pid !== process.pid && !family.has(pid));
}

async function main() {
  const { Self, User } = JSON.parse(await tailscale("status", "--json"));
  owner = String(User?.[Self?.UserID]?.LoginName || "").toLowerCase();
  if (!owner) throw new Error("Tailscale is not signed in on the Mac.");
  await new Promise((resolve) => proxy.listen({ port: 0, host: "127.0.0.1", backlog: 1024 }, resolve));
  save({ runnerPid: process.pid, proxyPort: proxy.address().port });
  await replaceMacServer();
  await tailscale("serve", "--bg", `--https=${server.publicPort}`, `http://127.0.0.1:${server.proxyPort}`);

  const log = fs.openSync(logFile(server.id), "w", 0o600);
  command = spawn("/bin/zsh", ["-lic", server.command], {
    cwd: server.root,
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, AGENT_HUB_PUBLIC_URL: server.url },
  });
  command.on("error", (err) => void finish({ error: err.message }));
  command.on("exit", () => void finish({ error: server.status === "running" ? "The server stopped." : "The server did not start." }));
  save({ commandPid: command.pid });

  const deadline = Date.now() + START_LIMIT_MS;
  while (!stopping && server.status === "starting") {
    const localPort = await findPage();
    if (localPort) save({ status: "running", localPort, readyAtMs: Date.now() });
    else if (Date.now() > deadline) return finish({ error: "The server did not open a page within 10 minutes." });
    else await pause(1500);
  }
  lastUsedMs = Date.now();
  while (!stopping) {
    await pause(60_000);
    if (openSockets > 0 || (await isUsedOnMac())) lastUsedMs = Date.now();
    if (Date.now() - lastUsedMs > IDLE_STOP_MS) return finish();
  }
}

for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => void finish());
main().catch((err) => finish({ error: err.message }));
