// GET /clips/status: one readable JSON page that says where clips are stored and how much room is left.
// Public on purpose (a fetch tool or a browser can read it) and safe: counts, sizes and dates only, no names of other clips, no keys.
// Add ?name=<clip>.mp4 to also get that one clip's state: where it is, size, type, last change, when it expires.
"use strict";
const fs = require("fs"), path = require("path");
const MB = 1048576, mb = (b) => Math.round((b / MB) * 10) / 10, iso = (t) => (t ? new Date(t).toISOString() : null);
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.mp4$/;
let cache = { at: 0, v: null };   // the bucket listing is reused for 30 seconds so a busy page can't hammer the bucket

async function bucketSummary(store, cfg) {
  if (cache.v && Date.now() - cache.at < 30000) return cache.v;
  let v;
  try {
    const files = await store.list(cfg), total = files.reduce((t, f) => t + f.size, 0), times = files.map((f) => f.mtime).filter(Boolean);
    v = { reachable: true, clips: files.length, used_mb: mb(total), budget_mb: mb(cfg.budget), room_left_mb: mb(Math.max(0, cfg.budget - total)), keep_days: cfg.ttl / 864e5,
      oldest_clip: iso(Math.min(...times)), newest_clip: iso(Math.max(...times)) };
  } catch (e) { v = { reachable: false, error: String(e && e.message).slice(0, 120) }; }
  cache = { at: Date.now(), v };
  return v;
}

async function clipInfo(name, { store, cfg, volume, host }) {
  const base = { name, url: `${host}/clips/${name}`, content_type: "video/mp4", range_requests: true };
  if (cfg && cfg.ok === true) {
    try { const h = await store.head(cfg, name); if (h) return { ...base, exists: true, stored_in: "bucket", size_bytes: h.size, size_mb: mb(h.size), last_changed: iso(h.mtime), expires: iso(h.mtime + cfg.ttl) }; }
    catch (e) { base.bucket_check_error = String(e && e.message).slice(0, 120); }
  }
  try { const st = fs.statSync(path.join(volume.dir, name)); return { ...base, exists: true, stored_in: "volume", size_bytes: st.size, size_mb: mb(st.size), last_changed: iso(st.mtimeMs) }; }
  catch { return { ...base, exists: false }; }
}

async function build({ store, cfg, volume, host, version, name }) {
  const files = volume.list(), bytes = files.reduce((t, f) => t + f.size, 0);
  const storage = !cfg ? "volume" : cfg.ok === true ? "bucket" : cfg.ok === false ? "volume (bucket unreachable, retrying)" : "volume (bucket not checked yet)";
  const out = { ok: true, checked_at: new Date().toISOString(), site_version: version, storage_in_use: storage,
    bucket: cfg ? await bucketSummary(store, cfg) : "not switched on",
    volume: { clips_on_volume: files.length, clip_mb_on_volume: mb(bytes), free_mb: Math.round(volume.free() / MB) },
    upload_limit_mb_per_clip: 200 };
  if (name) out.clip = await clipInfo(name, { store, cfg, volume, host });
  return out;
}

async function respond(req, res, url, ctx) {
  const { SECURITY } = ctx;
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, SECURITY); return res.end(); }
  const q = url.searchParams.get("name"), name = q && NAME_RE.test(q) ? q : null;
  let body;
  try { body = JSON.stringify(await build({ ...ctx, name }), null, 2); }
  catch (e) { body = JSON.stringify({ ok: false, error: String(e && e.message).slice(0, 160) }, null, 2); }
  if (q && !name) body = JSON.stringify({ ...JSON.parse(body), note: "name must look like clip_name.mp4" }, null, 2);
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SECURITY });
  return req.method === "HEAD" ? res.end() : res.end(body + "\n");
}

module.exports = { respond, build };
