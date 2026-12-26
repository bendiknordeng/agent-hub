// Puts one web app on a private address, starts its dev server when needed, and closes it again when nobody uses it.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { dataPath } from "./paths.mjs";
import { DEV_SERVER, closeAddress, logFile, readServer, tailscale, writeServer } from "./apps.mjs";
import { openDoor, writeHeaders } from "./app-door.mjs";
import { addPageScript, isStylesheet, servePageScript, useHubEdges, wantsPageScript } from "./app-page.mjs";
import { answerHeaders, backToHub, forwardHeaders, isSignInAway, markStylesheet, returnsFromSignIn, signInPage } from "./app-proxy.mjs";
import { clientsOf, listeningPorts, processFamily, processTable, servesPages } from "./server-processes.mjs";

const IDLE_STOP_MS = 30 * 60_000;
const START_LIMIT_MS = 10 * 60_000;
const HELPER_WAIT_MS = 20_000;
const STOP_GRACE_MS = 20_000;
const CHECK_MS = 5000;
const RETRY_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EPIPE"]);
const MAX_RETRIES = 20;

let server = readServer(process.argv[2]);
if (!server) process.exit(1);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const save = (change) => {
  server = { ...server, ...change };
  writeServer(server);
};

let command = null;
let stopping = false;
let lastUsedMs = Date.now();
let openSockets = 0;
// Few connections at a time: a page load asks for hundreds of files, and dev servers drop some of them otherwise.
const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });

const STARTING_PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3">
<title>Starting</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#a1a1aa;font:16px -apple-system,sans-serif">Starting the server …</body>`;

function forward(req, res, attempt = 0) {
  const upstream = http.request(
    { host: "localhost", port: server.localPort, agent, method: req.method, path: req.url, headers: forwardHeaders(req, server) },
    (answer) => {
      const headers = answerHeaders(answer.rawHeaders, server);
      if (isSignInAway(req, answer, server)) {
        answer.resume();
        return signInPage(res, headers, server);
      }
      if (returnsFromSignIn(req, answer)) {
        answer.resume();
        return backToHub(res, headers, server);
      }
      if (wantsPageScript(req, answer)) {
        writeHeaders(res, answer.statusCode, headers.filter(([name]) => name.toLowerCase() !== "content-length"));
        answer.pipe(addPageScript()).pipe(res);
        return;
      }
      if (isStylesheet(req) && !answer.headers["content-encoding"]) {
        const marked = markStylesheet(headers);
        if (answer.statusCode !== 200) writeHeaders(res, answer.statusCode, marked);
        else writeHeaders(res, 200, marked.filter(([name]) => name.toLowerCase() !== "content-length"));
        answer.pipe(answer.statusCode === 200 ? useHubEdges() : new PassThrough()).pipe(res);
        return;
      }
      writeHeaders(res, answer.statusCode, headers);
      answer.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    if (res.headersSent) return res.stream ? res.stream.close() : res.destroy();
    if (req.method === "GET" && RETRY_CODES.has(error.code) && attempt < MAX_RETRIES && !res.destroyed) {
      return setTimeout(() => forward(req, res, attempt + 1), 250);
    }
    res.writeHead(502, { "content-type": "text/plain" }).end("The dev server does not answer.");
  });
  let finished = false;
  res.on("finish", () => (finished = true));
  res.on("close", () => {
    if (!finished) upstream.destroy();
  });
  if (req.method === "GET" || req.method === "HEAD") upstream.end();
  else req.pipe(upstream);
}

function answerRequest(req, res) {
  lastUsedMs = Date.now();
  if (servePageScript(req, res, server)) return;
  if (server.status !== "running") return res.writeHead(503, { "content-type": "text/html; charset=utf-8" }).end(STARTING_PAGE);
  forward(req, res);
}

function connectSocket(req, socket, head) {
  if (server.status !== "running") return socket.destroy();
  openSockets += 1;
  socket.on("close", () => {
    openSockets -= 1;
    lastUsedMs = Date.now();
  });
  const upstream = net.connect(server.localPort, "localhost", () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (const [name, value] of Object.entries(forwardHeaders(req, server))) lines.push(`${name}: ${value}`);
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  upstream.on("close", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
  socket.on("close", () => upstream.destroy());
}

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

/** Runs a project's setup command once per address, for example to allow sign-in from it. */
async function setUpAddress() {
  if (!server.setup) return;
  const file = dataPath("app-setup.json");
  const key = `${server.project} ${server.url} ${server.setup}`;
  const done = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  if (done.includes(key)) return;
  await promisify(execFile)("/bin/zsh", ["-lic", server.setup], {
    cwd: server.root,
    timeout: 300_000,
    env: { ...process.env, AGENT_HUB_PUBLIC_URL: server.url },
  });
  fs.writeFileSync(file, JSON.stringify([...done, key], null, 2), { mode: 0o600 });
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
  const family = processFamily(await processTable(), command?.pid ?? server.attachedPid);
  return [...(await clientsOf(server.localPort))].some((pid) => pid !== process.pid && !family.has(pid));
}

async function main() {
  const { Self, User } = JSON.parse(await tailscale("status", "--json"));
  const owner = String(User?.[Self?.UserID]?.LoginName || "").toLowerCase();
  if (!owner) throw new Error("Tailscale is not signed in on the Mac.");
  save({ runnerPid: process.pid });
  await setUpAddress();
  const { hostname: host } = new URL(server.url);
  save({ proxyPort: await openDoor({ host, publicPort: server.publicPort, owner, onRequest: answerRequest, onUpgrade: connectSocket }) });

  if (!server.attachedPid) await startCommand();
  if (stopping) return;
  save({ status: "running" });
  lastUsedMs = Date.now();
  while (!stopping) {
    await pause(CHECK_MS);
    if (server.attachedPid && !(await processTable()).has(server.attachedPid)) return finish();
    if (Date.now() - lastUsedMs < IDLE_STOP_MS) continue;
    if (openSockets > 0 || (await isUsedOnMac())) lastUsedMs = Date.now();
    else return finish();
  }
}

async function startCommand() {
  const log = fs.openSync(logFile(server.id), "w", 0o600);
  command = spawn("/bin/zsh", ["-lic", server.command], {
    cwd: server.root,
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, AGENT_HUB_PUBLIC_URL: server.url },
  });
  command.on("error", (err) => void finish({ error: err.message }));
  command.on("exit", () => void finish({ error: server.status === "running" ? "The app stopped." : "The app did not start." }));
  save({ commandPid: command.pid });

  const deadline = Date.now() + START_LIMIT_MS;
  while (!stopping) {
    const localPort = await findPage();
    if (localPort) return save({ localPort });
    if (Date.now() > deadline) return finish({ error: "The app did not open a page within 10 minutes." });
    await pause(1500);
  }
}

for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => void finish());
main().catch((err) => finish({ error: err.message }));
