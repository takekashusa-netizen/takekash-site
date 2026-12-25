// Bucket-backed clip storage (any S3-compatible bucket, e.g. the Railway bucket). Keeps the clip volume from filling up:
// uploads stream straight into the bucket, downloads stream back out, and clips already on the volume are moved over once.
// OFF unless CLIP_STORE=bucket. Uses CLIP_S3_* settings, else the MOVE_* bucket settings the site already has.
// Safe by design: if the bucket cannot be reached at boot the site keeps serving from the volume exactly as before, a clip is
// deleted from the volume only after the bucket copy is confirmed the same size, and GET falls back to the volume on a miss.
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), https = require("https");
const { pipeline } = require("stream/promises");
const S3 = require("./s3.cjs");

const PREFIX = "clips/";
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.mp4$/;
const MB = 1048576;

function config(env = process.env) {
  if (String(env.CLIP_STORE || "").toLowerCase() !== "bucket") return null;
  const c = {
    endpoint: env.CLIP_S3_ENDPOINT || env.MOVE_ENDPOINT, bucket: env.CLIP_S3_BUCKET || env.MOVE_BUCKET,
    region: env.CLIP_S3_REGION || env.MOVE_REGION || "auto",
    accessKeyId: env.CLIP_S3_KEY_ID || env.MOVE_KEY_ID, secretAccessKey: env.CLIP_S3_SECRET || env.MOVE_SECRET,
    budget: (+env.CLIP_STORE_BUDGET_MB || 4096) * MB, ttl: (+env.CLIP_STORE_TTL_DAYS || 21) * 864e5,
    ok: undefined,   // undefined = not checked yet, true = bucket works, false = unreachable (serve from the volume)
  };
  return c.endpoint && c.bucket && c.accessKeyId && c.secretAccessKey ? c : null;
}

// One signed request to the bucket. Resolves with the response (status and headers; the body is still unread).
function call(cfg, method, key, { query, headers = {}, body, length, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(S3.presign(cfg, method, key, { expires: 900, query }));
    const h = { ...headers };
    if (length != null) h["content-length"] = length;
    const rq = (url.protocol === "http:" ? http : https).request(url, { method, headers: h, timeout }, resolve);
    rq.on("timeout", () => rq.destroy(new Error("bucket timeout")));
    rq.on("error", reject);
    if (body && typeof body.pipe === "function") {
      body.on("error", (e) => rq.destroy(e));
      body.on("close", () => { if (!body.readableEnded) rq.destroy(new Error("upload source closed early")); });
      body.pipe(rq);
    } else rq.end(body);
  });
}
const drain = (r) => new Promise((done) => { r.on("data", () => {}); r.on("end", done); r.on("error", done); r.on("close", done); r.resume(); });
const text = (r) => new Promise((ok, no) => { const a = []; r.on("data", (c) => a.push(c)); r.on("end", () => ok(Buffer.concat(a).toString("utf8"))); r.on("error", no); });
const unxml = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

async function list(cfg) {
  const out = []; let token;
  for (let page = 0; page < 30; page++) {
    const query = { "list-type": "2", prefix: PREFIX, ...(token ? { "continuation-token": token } : {}) };
    const r = await call(cfg, "GET", "", { query }), xml = await text(r);
    if (r.statusCode !== 200) throw new Error(`bucket list HTTP ${r.statusCode}`);
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = unxml((m[1].match(/<Key>([^<]*)<\/Key>/) || [])[1]), name = key.startsWith(PREFIX) ? key.slice(PREFIX.length) : "";
      if (!NAME_RE.test(name)) continue;
      out.push({ name, size: +(m[1].match(/<Size>(\d+)<\/Size>/) || [])[1] || 0, mtime: Date.parse((m[1].match(/<LastModified>([^<]*)<\/LastModified>/) || [])[1]) || 0 });
    }
    token = unxml((xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/) || [])[1]);
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml) || !token) break;
  }
  return out;
}
async function head(cfg, name) {
  const r = await call(cfg, "HEAD", PREFIX + name); await drain(r);
  if (r.statusCode === 404 || r.statusCode === 403) return null;
  if (r.statusCode !== 200) throw new Error(`bucket head HTTP ${r.statusCode}`);
  return { size: +r.headers["content-length"] || 0, mtime: Date.parse(r.headers["last-modified"]) || 0 };
}
async function del(cfg, name) {
  const r = await call(cfg, "DELETE", PREFIX + name); await drain(r);
  if (![200, 202, 204, 404].includes(r.statusCode)) throw new Error(`bucket delete HTTP ${r.statusCode}`);
}
function localList(dir) {
  try { return fs.readdirSync(dir).filter((n) => NAME_RE.test(n)).map((n) => { const st = fs.statSync(path.join(dir, n)); return { name: n, size: st.size, mtime: st.mtimeMs }; }); }
  catch { return []; }
}

// GET / HEAD: stream the clip from the bucket (Range supported). Resolves true when answered, false when the bucket does not have it.
async function serve(cfg, req, res, name, SECURITY) {
  const headers = req.headers.range ? { range: req.headers.range } : {};
  const r = await call(cfg, req.method === "HEAD" ? "HEAD" : "GET", PREFIX + name, { headers });
  if (r.statusCode === 404 || r.statusCode === 403) { await drain(r); return false; }
  if (![200, 206, 416].includes(r.statusCode)) { await drain(r); res.writeHead(502, SECURITY); res.end(); return true; }
  const h = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "public, max-age=86400", ...SECURITY };
  for (const k of ["content-length", "content-range", "last-modified", "etag"]) if (r.headers[k]) h[k] = r.headers[k];
  res.writeHead(r.statusCode, h);
  if (req.method === "HEAD") { r.resume(); res.end(); return true; }
  await pipeline(r, res).catch(() => {});   // a viewer who leaves mid-video is normal
  return true;
}

// PUT: the request body streams straight into the bucket. Nothing is written on the volume.
async function put(cfg, req, res, name, ctx) {
  const { host, SECURITY, CLIP_MAX } = ctx, want = +req.headers["content-length"] || 0;
  if (!want) { res.writeHead(411, { connection: "close", ...SECURITY }); return res.end(); }
  if (want > CLIP_MAX) { res.writeHead(413, { connection: "close", ...SECURITY }); return res.end(); }
  let r;
  try { r = await call(cfg, "PUT", PREFIX + name, { headers: { "content-type": "video/mp4" }, body: req, length: want, timeout: 120000 }); await drain(r); }
  catch (e) { if (!res.headersSent) { res.writeHead(502, SECURITY); res.end(); } return; }
  if (r.statusCode !== 200) { res.writeHead(502, SECURITY); return res.end(); }
  res.writeHead(201, { "content-type": "application/json", ...SECURITY });
  res.end(JSON.stringify({ url: `${host}/clips/${name}`, size: want }));
  prune(cfg).catch(() => {});
}

// Oldest clips past the time limit go, then oldest-first until the bucket is under its size budget. At most once per 10 minutes.
let lastPrune = 0;
async function prune(cfg, log = () => {}, force = false) {
  const now = Date.now();
  if (!force && now - lastPrune < 600000) return 0;
  lastPrune = now;
  const files = (await list(cfg)).sort((a, b) => a.mtime - b.mtime); let total = files.reduce((t, f) => t + f.size, 0), n = 0;
  for (const f of files) {
    if (now - f.mtime > cfg.ttl || total > cfg.budget) { await del(cfg, f.name); total -= f.size; n++; }
  }
  if (n) log(`clips: bucket pruned ${n} old clip(s)`);
  return n;
}

// Move clips already on the volume into the bucket, oldest first, deleting each only after the bucket copy is confirmed.
async function migrate(cfg, dir, log = () => {}) {
  const names = localList(dir).sort((a, b) => a.mtime - b.mtime); let moved = 0, bytes = 0;
  for (const f of names) {
    const file = path.join(dir, f.name);
    try {
      const have = await head(cfg, f.name);
      if (!have || have.size !== f.size) {
        const r = await call(cfg, "PUT", PREFIX + f.name, { headers: { "content-type": "video/mp4" }, body: fs.createReadStream(file), length: f.size, timeout: 120000 });
        await drain(r);
        if (r.statusCode !== 200) throw new Error(`HTTP ${r.statusCode}`);
        const again = await head(cfg, f.name);
        if (!again || again.size !== f.size) throw new Error("size differs after upload");
      }
      if (fs.statSync(file).mtimeMs === f.mtime) { fs.rmSync(file, { force: true }); moved++; bytes += f.size; }   // skip if it was replaced meanwhile
    } catch (e) { log(`clips: could not move ${f.name}: ${e.message}`); }
  }
  if (names.length) log(`clips: moved ${moved} of ${names.length} clip(s) (${(bytes / MB).toFixed(0)} MB) from the volume to the bucket`);
  return { moved, bytes };
}

// Boot: check the bucket works, then move old clips over and tidy. A failed check leaves everything on the volume and retries later.
async function start(cfg, { dir, log = console.log, retryMs = 600000 } = {}) {
  try {
    const r = await call(cfg, "GET", "", { query: { "list-type": "2", prefix: PREFIX, "max-keys": "1" }, timeout: 10000 }); await drain(r);
    if (r.statusCode !== 200) throw new Error(`HTTP ${r.statusCode}`);
  } catch (e) {
    cfg.ok = false; log(`clips: bucket mode OFF (${e.message}); clips stay on the volume, will retry`);
    if (retryMs) setTimeout(() => start(cfg, { dir, log, retryMs }).catch(() => {}), retryMs).unref();
    return false;
  }
  cfg.ok = true; log("clips: bucket mode ON");
  try { await migrate(cfg, dir, log); await prune(cfg, log, true); } catch (e) { log(`clips: bucket housekeeping failed: ${e.message}`); }
  return true;
}

// Called first by the /clips route. Resolves true when it answered, false to let the volume code handle the request.
async function handle(cfg, req, res, url, ctx) {
  if (!cfg || cfg.ok !== true) return false;
  const { host, clipAuth, SECURITY, CLIP_RE, localDir, macBeat } = ctx;
  try {
    if (url.pathname === "/clips" || url.pathname === "/clips/") {
      if (req.method !== "GET" || !clipAuth(req)) { res.writeHead(401, SECURITY); res.end(); return true; }
      macBeat();
      const all = new Map(localList(localDir).map((f) => [f.name, f]));
      try { for (const f of await list(cfg)) all.set(f.name, f); } catch {}
      const out = [...all.values()].sort((a, b) => b.mtime - a.mtime).map((f) => ({ ...f, url: `${host}/clips/${f.name}` }));
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", ...SECURITY }); res.end(JSON.stringify(out)); return true;
    }
    const m = url.pathname.match(CLIP_RE); if (!m) return false;
    const name = m[1];
    if (req.method === "PUT") {
      if (!process.env.CLIP_UPLOAD_TOKEN) { res.writeHead(503, SECURITY); res.end(); return true; }
      if (!clipAuth(req)) { res.writeHead(401, SECURITY); res.end(); return true; }
      await put(cfg, req, res, name, ctx); return true;
    }
    if (req.method === "DELETE") {
      if (!clipAuth(req)) { res.writeHead(401, SECURITY); res.end(); return true; }
      await del(cfg, name); fs.rmSync(path.join(localDir, name), { force: true });
      res.writeHead(204, SECURITY); res.end(); return true;
    }
    if (req.method === "GET" || req.method === "HEAD") { try { return await serve(cfg, req, res, name, SECURITY); } catch { if (res.headersSent) { res.destroy(); return true; } return false; } }
    return false;
  } catch (e) {
    if (!res.headersSent) { res.writeHead(502, SECURITY); res.end(); } else res.destroy();
    return true;
  }
}

module.exports = { config, start, handle, migrate, prune, list, head, del, serve, put, localList, NAME_RE, PREFIX };
