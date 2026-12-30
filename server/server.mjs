// takekash site on Railway: static pages + the same API functions the site ran on Netlify.
import http from "http"; import fs from "fs"; import zlib from "zlib"; import path from "path"; import { fileURLToPath, pathToFileURL } from "url";
import { createRequire } from "module";
import { startScheduler } from "./scheduler.mjs";
import { attachVoiceRelay } from "./voice-relay.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
{ const E = require("../lib/env-clean.cjs"), fixed = E.clean(); if (fixed.length) console.log(`env: trimmed whitespace from ${fixed.join(", ")}`);
  const none = E.dropPlaceholders(); if (none.length) console.log(`env: ignored example values in ${none.join(", ")}`);
  const addr = E.realAddress(); if (addr.length) console.log(`env: ${addr.join(", ")} held a temporary host address, using takekash.com`); }
const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || "0.0.0.0";   // Mac host sets 127.0.0.1: reachable only through the Cloudflare Tunnel
const MAX_BODY = 1024 * 1024;
// Which commit this process is serving: sent as x-site-version on every response, so the repo-vs-live gap is
// visible from anywhere (deploy-watch, scripts/deploy-check.mjs) without logging in to the host.
function headSha() {
  try {
    const head = fs.readFileSync(path.join(ROOT, ".git/HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head.slice(0, 7);
    const ref = head.slice(5);
    try { return fs.readFileSync(path.join(ROOT, ".git", ref), "utf8").trim().slice(0, 7); }
    catch { const line = fs.readFileSync(path.join(ROOT, ".git/packed-refs"), "utf8").split("\n").find((l) => l.endsWith(" " + ref)); return line ? line.slice(0, 7) : "unknown"; }
  } catch { return process.env.RAILWAY_GIT_COMMIT_SHA ? process.env.RAILWAY_GIT_COMMIT_SHA.slice(0, 7) : "unknown"; }
}
const VERSION = headSha();
process.env.SITE_VERSION = VERSION;   // read by /api/agent-bot /status   // 1 MB: nothing legitimate sends more

// ---- functions ----
const routes = new Map();
const scheduled = [];   // functions with config.schedule (Netlify scheduled functions) run here instead
for (const f of fs.readdirSync(path.join(ROOT, "netlify/functions"))) {
  if (!f.endsWith(".mjs")) continue;
  const mod = await import(pathToFileURL(path.join(ROOT, "netlify/functions", f)).href);
  for (const p of [].concat(mod.config?.path || [])) routes.set(p, mod.default);
  if (mod.config?.schedule && typeof mod.default === "function") scheduled.push({ name: f.replace(/\.mjs$/, ""), schedule: mod.config.schedule, run: mod.default });
}
// classic (event-style) handlers
const lambda = (h) => async (req) => {
  const body = ["GET", "HEAD"].includes(req.method) ? "" : await req.text();
  const headers = {}; req.headers.forEach((v, k) => (headers[k] = v));
  const r = await h({ httpMethod: req.method, headers, body, isBase64Encoded: false, path: new URL(req.url).pathname, queryStringParameters: Object.fromEntries(new URL(req.url).searchParams) });
  return new Response(r.body ?? "", { status: r.statusCode || 200, headers: r.headers || {} });
};
const checkout = lambda(require(path.join(ROOT, "netlify/functions/create-checkout-session.js")).handler);
const webhook = lambda(require(path.join(ROOT, "netlify/functions/stripe-webhook.js")).handler);
for (const p of ["/api/create-checkout-session", "/.netlify/functions/create-checkout-session"]) routes.set(p, checkout);
for (const p of ["/api/stripe-webhook", "/.netlify/functions/stripe-webhook"]) routes.set(p, webhook);
// admin snapshot (owner sign-in only), same rule as the Netlify version
const access = require(path.join(ROOT, "lib/seo/access.cjs"));
routes.set("/api/admin-data", async (req) => {
  const a = req.headers.get("authorization") || "", email = a.startsWith("Bearer ") ? access.verifyToken(a.slice(7), process.env) : null;
  if (!email || !access.isOwner(email, process.env)) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "content-type": "application/json" } });
  return new Response(fs.readFileSync(path.join(ROOT, "netlify/functions/admin-data/snapshot.json")), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
});
routes.set("/healthz", async () => new Response('{"ok":true}', { headers: { "content-type": "application/json" } }));

// ---- static ----
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".xml": "application/xml", ".txt": "text/plain", ".webp": "image/webp", ".mp4": "video/mp4" };
const BLOCK = /^\/(netlify|lib|server|scripts|tests|edge|node_modules|\.git)(\/|$)|^\/(package(-lock)?\.json|Dockerfile|ADMIN-SETUP\.txt|README\.md|DECISIONS-LEDGER\.md|_redirects|vercel\.json)$|\/\./;
const REDIRECTS = { "/privacy": "/privacy-policy", "/terms": "/terms-of-service", "/tiktok": "/post/", "/tiktok/": "/post/" };
function staticFile(p) {
  if (BLOCK.test(p)) return null;
  const clean = path.normalize(decodeURIComponent(p)).replace(/^(\.\.[/\\])+/, "");
  const base = path.join(ROOT, clean);
  if (!base.startsWith(ROOT)) return null;
  for (const c of [base, base + ".html", path.join(base, "index.html")]) {
    try { if (fs.statSync(c).isFile()) return c; } catch {}
  }
  return null;
}
// Text responses are compressed (Brotli, else gzip) and cached in memory per file version.
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".svg"]);
const zcache = new Map();
function compressed(file, enc) {
  const st = fs.statSync(file), key = `${enc}:${file}:${st.mtimeMs}:${st.size}`;
  let buf = zcache.get(key);
  if (!buf) {
    const raw = fs.readFileSync(file);
    buf = enc === "br" ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : zlib.gzipSync(raw, { level: 9 });
    if (zcache.size > 800) zcache.clear();
    zcache.set(key, buf);
  }
  return buf;
}
function pickEncoding(header) {
  const h = String(header || "");
  return /\bbr\b/.test(h) ? "br" : /\bgzip\b/.test(h) ? "gzip" : null;
}
const SECURITY = { "x-site-version": VERSION, "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "SAMEORIGIN",
  "strict-transport-security": "max-age=31536000; includeSubDomains", "permissions-policy": "camera=(), microphone=(), geolocation=()" };

// ---- clip host: the Mac pushes finished clips here (PUT, token), schedulers fetch them (GET, public) ----
const CLIP_DIR = path.join(process.env.DATA_DIR || "/data", "clips");
const CLIP_RE = /^\/clips\/([A-Za-z0-9][A-Za-z0-9._-]{0,119}\.mp4)$/;
const CLIP_MAX = 200 * 1024 * 1024, CLIP_BUDGET = 420 * 1024 * 1024, CLIP_TTL = 21 * 864e5;
const clipStore = require("../lib/clipstore.cjs"), clipStatus = require("../lib/clipstatus.cjs"), CS = clipStore.config();   // CLIP_STORE=bucket: clips live in the bucket, not on the volume
function clipAuth(req) {
  const want = process.env.CLIP_UPLOAD_TOKEN || "", got = String(req.headers.authorization || "").replace(/^Bearer /, "");
  if (want.length < 24 || got.length !== want.length) return false;
  return require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
function clipList() {
  try { return fs.readdirSync(CLIP_DIR).filter((n) => n.endsWith(".mp4")).map((n) => { const st = fs.statSync(path.join(CLIP_DIR, n)); return { name: n, size: st.size, mtime: st.mtimeMs }; }); }
  catch { return []; }
}
// Safeguards so clips can never fill the volume: drop failed partial uploads, anything older than 21 days,
// then oldest-first until the clip folder is under budget AND the volume keeps a free-space reserve for the site.
const CLIP_RESERVE = (+process.env.CLIP_RESERVE_MB || 60) * 1024 * 1024;
function freeBytes() { try { const st = fs.statfsSync(process.env.DATA_DIR || "/data"); return st.bavail * st.bsize; } catch { return Infinity; } }
function pruneClips() {
  try { for (const n of fs.readdirSync(CLIP_DIR)) if (n.endsWith(".part")) fs.rmSync(path.join(CLIP_DIR, n), { force: true }); } catch {}
  const now = Date.now(); let files = clipList();
  for (const f of files) if (now - f.mtime > CLIP_TTL) fs.rmSync(path.join(CLIP_DIR, f.name), { force: true });
  files = clipList().sort((a, b) => a.mtime - b.mtime); let total = files.reduce((t, f) => t + f.size, 0);
  const strict = !CS || CS.ok === false;   // bucket mode: the volume only keeps a small floor free; if the bucket is down, the normal limits apply
  while ((total > (strict ? CLIP_BUDGET : Infinity) || freeBytes() < (strict ? CLIP_RESERVE : 20 * 1048576)) && files.length) { const f = files.shift(); fs.rmSync(path.join(CLIP_DIR, f.name), { force: true }); total -= f.size; }
}
// Run before anything else writes at boot, so a full volume can never keep the site in a crash loop.
try { pruneClips(); console.log(`clips: ${clipList().length} kept, ${Math.round(freeBytes() / 1048576)} MB free`); } catch (e) { console.error("clip prune failed", e); }
if (CS) clipStore.start(CS, { dir: CLIP_DIR }).catch((e) => console.error("clip bucket start failed", e));
function macBeat() { try { fs.writeFileSync(path.join(process.env.DATA_DIR || "/data", "mac-heartbeat.json"), JSON.stringify({ at: new Date().toISOString() })); } catch {} }   // the Mac uploader's hourly call = proof it is awake
const creatorUpload = require("../lib/ttupload.cjs");   // a TikTok creator's own video, streamed to the temp folder
async function handleClip(req, res, url) {
  const host = `https://${req.headers.host || "takekash.com"}`;
  if (url.pathname === "/clips/status") return clipStatus.respond(req, res, url, { store: clipStore, cfg: CS, volume: { dir: CLIP_DIR, list: clipList, free: freeBytes }, host, SECURITY, version: VERSION });
  if (CS) res.setHeader("x-clip-source", CS.ok === true ? "bucket" : "volume");   // the volume code below overrides this when it serves the file
  if (CS && await clipStore.handle(CS, req, res, url, { host, clipAuth, SECURITY, CLIP_RE, CLIP_MAX, localDir: CLIP_DIR, macBeat })) return;
  if (url.pathname === "/clips/" || url.pathname === "/clips") {
    if (req.method !== "GET" || !clipAuth(req)) { res.writeHead(401, SECURITY); return res.end(); }
    macBeat();
    const list = clipList().sort((a, b) => b.mtime - a.mtime).map((f) => ({ ...f, url: `${host}/clips/${f.name}` }));
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", ...SECURITY }); return res.end(JSON.stringify(list));
  }
  const name = url.pathname.match(CLIP_RE)[1], file = path.join(CLIP_DIR, name);
  if (req.method === "PUT") {
    if (!process.env.CLIP_UPLOAD_TOKEN) { res.writeHead(503, SECURITY); return res.end(); }
    if (!clipAuth(req)) { res.writeHead(401, SECURITY); return res.end(); }
    const want = +req.headers["content-length"] || 0;
    if (want > CLIP_MAX) { res.writeHead(413, SECURITY); return res.end(); }
    fs.mkdirSync(CLIP_DIR, { recursive: true }); pruneClips();
    if (want + CLIP_RESERVE > freeBytes()) { res.writeHead(507, { "content-type": "application/json", ...SECURITY }); return res.end('{"error":"clip storage full"}'); }
    const tmp = `${file}.${process.pid}.part`; let size = 0;
    const limiter = new (require("stream").Transform)({ transform(c, _e, cb) { size += c.length; cb(size > CLIP_MAX ? new Error("too big") : null, c); } });
    try {
      await require("stream/promises").pipeline(req, limiter, fs.createWriteStream(tmp));   // pipeline handles disk errors, no crash
      fs.renameSync(tmp, file); pruneClips();
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      res.writeHead(size > CLIP_MAX ? 413 : e.code === "ENOSPC" ? 507 : 400, SECURITY); return res.end();
    }
    res.writeHead(201, { "content-type": "application/json", ...SECURITY }); return res.end(JSON.stringify({ url: `${host}/clips/${name}`, size }));
  }
  if (req.method === "DELETE") {
    if (!clipAuth(req)) { res.writeHead(401, SECURITY); return res.end(); }
    fs.rmSync(file, { force: true }); res.writeHead(204, SECURITY); return res.end();
  }
  if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405, SECURITY); return res.end(); }
  let st; try { st = fs.statSync(file); } catch { res.writeHead(404, SECURITY); return res.end(); }
  const head = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "public, max-age=86400", "x-clip-source": "volume", ...SECURITY };
  const m = String(req.headers.range || "").match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) { res.writeHead(416, { "content-range": `bytes */${st.size}`, ...SECURITY }); return res.end(); }
    res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
    return req.method === "HEAD" ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, "content-length": st.size });
  return req.method === "HEAD" ? res.end() : fs.createReadStream(file).pipe(res);
}

const httpServer = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    // one canonical host: www.takekash.com -> takekash.com
    if (/^www\./i.test(req.headers.host || "")) { res.writeHead(301, { location: `https://${req.headers.host.replace(/^www\./i, "")}${url.pathname}${url.search}`, ...SECURITY }); return res.end(); }
    if (url.pathname === "/clips" || url.pathname.startsWith("/clips/")) { if (url.pathname === "/clips" || url.pathname === "/clips/" || url.pathname === "/clips/status" || CLIP_RE.test(url.pathname)) return await handleClip(req, res, url); res.writeHead(404, SECURITY); return res.end(); }
    if (REDIRECTS[url.pathname]) { res.writeHead(301, { location: REDIRECTS[url.pathname] + url.search, ...SECURITY }); return res.end(); }  // keep ?query (e.g. ?error=login) through the redirect
    if (url.pathname === "/api/tiktok/upload") {
      if (req.method !== "PUT") { res.writeHead(405, SECURITY); return res.end(); }
      const [status, body] = await creatorUpload.receive(req);
      if (status >= 400) req.resume();   // drain what the browser is still sending so it can read the answer
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...SECURITY }); return res.end(JSON.stringify(body));
    }
    const fn = routes.get(url.pathname);
    if (fn) {
      const chunks = []; let size = 0;
      const cap = url.pathname === "/api/ebook-upload" ? 31 * 1024 * 1024 : MAX_BODY;
      for await (const c of req) { size += c.length; if (size > cap) { res.writeHead(413, SECURITY); return res.end(); } chunks.push(c); }
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(",") : v);
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      const r = await fn(new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }), { ip });
      const out = {}; r.headers.forEach((v, k) => (out[k] = v));
      res.writeHead(r.status, { ...SECURITY, ...out }); return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405, SECURITY); return res.end(); }
    const file = staticFile(url.pathname);
    if (!file) { const nf = staticFile("/404") || null; res.writeHead(404, { "content-type": "text/html; charset=utf-8", ...SECURITY }); return res.end(nf ? fs.readFileSync(nf) : "Not found"); }
    const head = { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": file.endsWith(".html") ? "no-cache" : "public, max-age=3600", ...SECURITY };
    const enc = COMPRESSIBLE.has(path.extname(file)) ? pickEncoding(req.headers["accept-encoding"]) : null;
    if (enc) {
      const body = compressed(file, enc);
      res.writeHead(200, { ...head, "content-encoding": enc, "content-length": body.length, vary: "Accept-Encoding" });
      return res.end(req.method === "HEAD" ? undefined : body);
    }
    if (file.endsWith(".mp4")) {   // iPhone Safari only plays video from a server that answers byte ranges
      const size = fs.statSync(file).size, m = String(req.headers.range || "").match(/^bytes=(\d*)-(\d*)$/); head["accept-ranges"] = "bytes";
      if (m && (m[1] || m[2])) {
        const start = m[1] ? +m[1] : Math.max(0, size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
        if (start > end || start >= size) { res.writeHead(416, { "content-range": `bytes */${size}`, ...SECURITY }); return res.end(); }
        res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
        return req.method === "HEAD" ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
      }
      head["content-length"] = size;
    }
    res.writeHead(200, head);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error("request failed", e);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json", ...SECURITY });
    res.end('{"error":"server error"}');
  }
});
// Ringer's web voice line: the owner's Mac dials in and callers on /talk are piped to it (server/voice-relay.mjs)
try { const { getStore } = await import("@netlify/blobs"); await attachVoiceRelay(httpServer, getStore, { origins: (process.env.VOICE_ORIGINS || "https://takekash.com").split(",") }); } catch (e) { console.error("voice relay failed to start", e); }
httpServer.listen(PORT, HOST, () => {
  console.log(`site listening on ${HOST}:${PORT} (${routes.size} api routes)`);
  if (process.env.SCHEDULER !== "off") startScheduler(scheduled);
});
// Railway stops the old container with SIGTERM on every deploy. Without a handler Node dies by the signal (no exit code),
// which Railway reports as "Deployment crashed" (emails on 2026-12-08). Close cleanly and exit 0; force after 8 s.
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => {
  console.log(`site: ${sig} received, closing`);
  httpServer.close(() => process.exit(0));
  httpServer.closeAllConnections?.();
  setTimeout(() => process.exit(0), 8000).unref();
});
