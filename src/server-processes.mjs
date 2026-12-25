import { execFile } from "node:child_process";
import http from "node:http";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Like execFile, but lsof exits with 1 when it finds nothing, and then what it printed is still the answer. */
async function output(bin, args) {
  try {
    return (await run(bin, args, { timeout: 8000, maxBuffer: 8 * 1024 * 1024 })).stdout;
  } catch (err) {
    if (typeof err.code === "number") return err.stdout || "";
    throw err;
  }
}

export async function processTable() {
  const table = new Map();
  for (const line of (await output("/bin/ps", ["-axo", "pid=,ppid=,pgid=,rss=,command="])).split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
    if (match) table.set(Number(match[1]), { ppid: Number(match[2]), pgid: Number(match[3]), rssKb: Number(match[4]), command: match[5] });
  }
  return table;
}

/** The process, everything it started, and everything still in its process group. */
export function processFamily(table, rootPid) {
  const family = new Set(table.has(rootPid) ? [rootPid] : []);
  for (const [pid, item] of table) if (item.pgid === rootPid) family.add(pid);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, item] of table) {
      if (!family.has(pid) && family.has(item.ppid)) {
        family.add(pid);
        grew = true;
      }
    }
  }
  return family;
}

function parseSockets(text) {
  const sockets = [];
  let pid = 0;
  for (const line of text.split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "n") sockets.push({ pid, name: line.slice(1) });
  }
  return sockets;
}

export async function listeningPorts() {
  const found = new Map();
  for (const { pid, name } of parseSockets(await output("/usr/sbin/lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]))) {
    const port = Number(name.slice(name.lastIndexOf(":") + 1));
    if (port) found.set(`${pid}:${port}`, { pid, port });
  }
  return [...found.values()];
}

/** Processes that have a connection open to a local port. */
export async function clientsOf(port) {
  const sockets = parseSockets(await output("/usr/sbin/lsof", ["-nP", `-iTCP:${port}`, "-sTCP:ESTABLISHED", "-Fpn"]));
  return new Set(sockets.filter(({ name }) => name.endsWith(`:${port}`)).map(({ pid }) => pid));
}

export async function workingDirectories(pids) {
  if (!pids.length) return new Map();
  const text = await output("/usr/sbin/lsof", ["-a", "-p", pids.join(","), "-d", "cwd", "-Fpn"]);
  return new Map(parseSockets(text).map(({ pid, name }) => [pid, name]));
}

/** True when the port answers a browser with a page or a redirect. */
export function servesPages(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: "localhost", port, path: "/", headers: { accept: "text/html" }, timeout: 15_000 }, (res) => {
      res.resume();
      resolve((res.statusCode >= 300 && res.statusCode < 400) || /html/.test(res.headers["content-type"] || ""));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}
