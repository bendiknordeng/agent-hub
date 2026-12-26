// The private address itself. Tailscale passes whole connections through, and the encryption ends here: its web proxy
// opens one connection per file instead, and macOS drops them when a dev server's page asks for hundreds at once.
import http2 from "node:http2";
import net from "node:net";
import { tailscale } from "./apps.mjs";

const CERT_REFRESH_MS = 12 * 3600_000;
const OWNER_CHECK_MS = 60_000;
// Node ends the whole connection at its usual limits, which a page with thousands of files goes past when it reloads.
// They guard public sites, and only the owner gets in here.
const LIMITS = { maxSessionMemory: 512, streamResetBurst: 100_000, streamResetRate: 100_000, settings: { maxConcurrentStreams: 200 } };
const MAX_PROXY_LINE = 107;
const NOT_IN_HTTP2 = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade"]);

async function readCertificate(host) {
  const pem = await tailscale("cert", "--cert-file", "-", "--key-file", "-", host);
  const blocks = pem.match(/-----BEGIN [^-]+-----[\s\S]+?-----END [^-]+-----/g) || [];
  return { cert: blocks.filter((block) => block.includes("CERTIFICATE")).join("\n"), key: blocks.find((block) => block.includes("PRIVATE KEY")) };
}

const checked = new Map();

function isOwner(address, owner) {
  const known = checked.get(address);
  if (known && Date.now() - known.ms < OWNER_CHECK_MS) return known.answer;
  const answer = tailscale("whois", "--json", address)
    .then((json) => JSON.parse(json).UserProfile?.LoginName?.toLowerCase() === owner)
    .catch(() => false);
  checked.set(address, { ms: Date.now(), answer });
  return answer;
}

/** Reads the line Tailscale puts first, which says who is calling. */
function readCaller(socket) {
  return new Promise((resolve) => {
    let held = Buffer.alloc(0);
    const stop = (address) => {
      socket.off("readable", read);
      socket.off("close", closed);
      resolve(address);
    };
    const closed = () => stop(null);
    const read = () => {
      const chunk = socket.read();
      if (!chunk) return;
      held = Buffer.concat([held, chunk]);
      const end = held.indexOf("\r\n");
      if (end < 0 && held.length <= MAX_PROXY_LINE) return;
      const caller = /^PROXY TCP[46] (\S+) /.exec(held.subarray(0, Math.max(end, 0)).toString("latin1"));
      const rest = held.subarray(end + 2);
      stop(caller?.[1] || null);
      if (caller && rest.length) socket.unshift(rest);
    };
    socket.on("readable", read);
    socket.on("close", closed);
  });
}

/** Opens the address for one Tailscale login, and answers with the local port behind it. */
export async function openDoor({ host, publicPort, owner, onRequest, onUpgrade }) {
  const web = http2.createSecureServer({ ...(await readCertificate(host)), ...LIMITS, allowHTTP1: true }, onRequest);
  web.on("upgrade", onUpgrade);
  web.on("sessionError", () => {});
  web.on("tlsClientError", () => {});
  setInterval(() => {
    readCertificate(host).then((context) => web.setSecureContext(context)).catch(() => {});
  }, CERT_REFRESH_MS).unref();

  const door = net.createServer(async (socket) => {
    socket.on("error", () => socket.destroy());
    const caller = await readCaller(socket);
    if (!caller || !(await isOwner(caller, owner))) return socket.destroy();
    web.emit("connection", socket);
  });
  await new Promise((resolve, reject) => {
    door.once("error", reject);
    door.listen({ port: 0, host: "127.0.0.1" }, resolve);
  });
  const { port } = door.address();
  await tailscale("serve", "--bg", "--proxy-protocol=1", `--tcp=${publicPort}`, `tcp://127.0.0.1:${port}`);
  return port;
}

/** Writes the status and headers in a form both HTTP/1.1 and HTTP/2 accept. */
export function writeHeaders(res, status, headers) {
  const merged = {};
  for (const [name, value] of headers) {
    const key = name.toLowerCase();
    if (NOT_IN_HTTP2.has(key)) continue;
    merged[key] = key in merged ? [merged[key], value].flat() : value;
  }
  res.writeHead(status, merged);
}
