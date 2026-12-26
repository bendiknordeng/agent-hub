// What the private address changes on the way through, so an app made for localhost works inside Agent Hub.
import { writeHeaders } from "./app-door.mjs";
import { isStylesheet } from "./app-page.mjs";

const RETURN_COOKIE = "hub_app_return";
const ETAG_MARK = '-hub"';
const OWN_COOKIES = ["hub_token", RETURN_COOKIE];
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

const cookiesOf = (req) => String(req.headers.cookie || "").split(/;\s*/).filter(Boolean);

export function forwardHeaders(req, server) {
  // Names with a colon belong to HTTP/2 itself.
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !name.startsWith(":")));
  // Cookies are shared between ports, so the key to Agent Hub would otherwise reach every dev server.
  const cookies = cookiesOf(req).filter((item) => !OWN_COOKIES.includes(item.split("=")[0]));
  if (cookies.length) headers.cookie = cookies.join("; ");
  else delete headers.cookie;
  headers.host = `localhost:${server.localPort}`;
  // Uncompressed, so pages and stylesheets can be changed on the way.
  const stylesheet = isStylesheet(req);
  if (stylesheet || ["iframe", "document"].includes(headers["sec-fetch-dest"])) headers["accept-encoding"] = "identity";
  // Only a copy that went through here may be reused.
  if (stylesheet && headers["if-none-match"]) {
    if (headers["if-none-match"].endsWith(ETAG_MARK)) headers["if-none-match"] = headers["if-none-match"].replace(ETAG_MARK, '"');
    else delete headers["if-none-match"];
  }
  if (stylesheet) delete headers["if-modified-since"];
  if (headers.origin === server.url) headers.origin = `http://localhost:${server.localPort}`;
  if (headers.referer?.startsWith(server.url)) headers.referer = headers.referer.replace(server.url, `http://localhost:${server.localPort}`);
  return headers;
}

/** Points redirects at the private address, also when localhost is only a parameter, as in a sign-in link. */
function publicLocation(location, server) {
  let result = location;
  for (const host of LOCAL_HOSTS) {
    const local = `http://${host}:${server.localPort}`;
    result = result.replaceAll(local, server.url).replaceAll(encodeURIComponent(local), encodeURIComponent(server.url));
  }
  return result;
}

export function answerHeaders(rawHeaders, server) {
  const headers = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    let value = rawHeaders[i + 1];
    const key = name.toLowerCase();
    if (key === "x-frame-options") continue;
    if (key === "location") value = publicLocation(value, server);
    if (key === "content-security-policy") value = value.split(";").filter((part) => !/^\s*frame-ancestors\s/i.test(part)).join(";");
    if (value) headers.push([name, value]);
  }
  // Only Agent Hub may show the app inside itself.
  headers.push(["Content-Security-Policy", `frame-ancestors ${server.hubUrl}`]);
  return headers;
}

export const markStylesheet = (headers) =>
  headers.map(([name, value]) => (name.toLowerCase() === "etag" ? [name, value.replace(/"$/, ETAG_MARK)] : [name, value]));

const isRedirect = (answer) => answer.statusCode >= 300 && answer.statusCode < 400 && Boolean(answer.headers.location);

/** Sign-in pages refuse to be shown inside another page, so they need the whole screen. */
export function isSignInAway(req, answer, server) {
  if (req.headers["sec-fetch-dest"] !== "iframe" || !isRedirect(answer)) return false;
  const target = new URL(publicLocation(answer.headers.location, server), server.url);
  return target.origin !== server.url;
}

const keptCookies = (headers) => headers.filter(([name]) => name.toLowerCase() === "set-cookie");
const escapeAttribute = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function signInPage(res, headers, server) {
  const target = headers.find(([name]) => name.toLowerCase() === "location")[1];
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#000;font:600 17px -apple-system,sans-serif">
<a target="_top" href="${escapeAttribute(target)}" style="padding:16px 28px;border-radius:14px;background:#0a84ff;color:#fff;text-decoration:none">Sign in</a>
<script>parent.postMessage({ agentHub: "look", cover: false, color: "rgb(0, 0, 0)" }, ${JSON.stringify(server.hubUrl)})</script></body>`;
  writeHeaders(res, 200, [
    ...keptCookies(headers),
    ["Set-Cookie", `${RETURN_COOKIE}=1; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Lax`],
    ["Content-Type", "text/html; charset=utf-8"],
    ["Cache-Control", "no-store"],
  ]);
  res.end(html);
}

/** True for the first whole page after a sign-in that started inside Agent Hub. */
export function returnsFromSignIn(req, answer) {
  return (
    req.headers["sec-fetch-dest"] === "document" &&
    answer.statusCode === 200 &&
    /html/.test(answer.headers["content-type"] || "") &&
    !/[?&][a-z_]*error/.test(req.url) &&
    cookiesOf(req).includes(`${RETURN_COOKIE}=1`)
  );
}

export function backToHub(res, headers, server) {
  writeHeaders(res, 302, [
    ...keptCookies(headers),
    ["Set-Cookie", `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`],
    ["Location", `${server.hubUrl}/?app=${server.id}`],
    ["Cache-Control", "no-store"],
  ]);
  res.end();
}
