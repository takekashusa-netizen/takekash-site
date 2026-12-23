// A creator's own video, held only long enough to send it to their TikTok (the form on /post).
// It sits in the container's temp folder (never the data volume, never under /clips/), no URL serves it,
// only the login that uploaded it can use it, and it is deleted after sending, on disconnect, or after an hour.
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { pipeline } = require("stream/promises"), { Transform } = require("stream");
const T = require("./tiktok.cjs");

const MB = 1024 * 1024;
const MAX = 95 * MB;          // stays under the 100 MB request limit a proxy in front of the site may apply
const BUDGET = 500 * MB;      // all held videos together
const TTL = 3600e3, PER_DAY = 20, AT_ONCE = 3;
const dir = () => process.env.TIKTOK_UPLOAD_DIR || path.join(os.tmpdir(), "takekash-creator-uploads");
const held = new Map(), used = new Map(), running = new Map();   // id -> video; account -> upload times; id being received -> bytes

function drop(id) { const e = held.get(id); if (e) { held.delete(id); fs.rmSync(e.file, { force: true }); } }
function dropSession(sid) { for (const [id, e] of held) if (e.sid === sid) drop(id); }
function get(sid, id, now = Date.now()) { const e = held.get(String(id || "")); if (!e || e.sid !== sid) return null; if (now - e.at > TTL || !fs.existsSync(e.file)) { drop(id); return null; } return e; }
function sweep(now = Date.now()) {
  for (const [id, e] of held) if (now - e.at > TTL) drop(id);
  // files left by an earlier process (restart or crash) are nobody's: remove them
  try { for (const n of fs.readdirSync(dir())) { const id = n.replace(/\..*$/, ""); if (!held.has(id) && !running.has(id)) fs.rmSync(path.join(dir(), n), { force: true }); } } catch {}
}
const total = () => [...held.values()].reduce((t, e) => t + e.size, 0) + [...running.values()].reduce((t, n) => t + n, 0);
// MP4 and MOV start with a box header; anything else is refused. QuickTime brand "qt  " (or no ftyp at all) is MOV.
function videoType(file) {
  const b = Buffer.alloc(12); let fd; try { fd = fs.openSync(file, "r"); if (fs.readSync(fd, b, 0, 12, 0) < 12) return null; } catch { return null; } finally { if (fd != null) fs.closeSync(fd); }
  const box = b.toString("latin1", 4, 8);
  if (box === "ftyp") return b.toString("latin1", 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  return ["moov", "mdat", "wide", "free", "skip"].includes(box) ? "video/quicktime" : null;
}

// PUT /api/tiktok/upload with the raw video as the body. Returns [status, json].
async function receive(req, now = Date.now()) {
  const sid = T.cookieId({ headers: { get: () => req.headers.cookie } }), s = sid && T.session(sid);
  if (!s || !s.tokens) return [401, { errors: ["Log in with TikTok first"] }];
  const origin = String(req.headers.origin || "");
  if (origin && origin.replace(/^https?:\/\//, "") !== String(req.headers.host || "")) return [403, { errors: ["Upload from takekash.com/post"] }];
  const want = +req.headers["content-length"] || 0;
  if (!want) return [411, { errors: ["Choose a video file"] }];
  if (want > MAX) return [413, { errors: [`Videos can be up to ${MAX / MB} MB`] }];
  const who = s.tokens.open_id || sid, times = (used.get(who) || []).filter((t) => now - t < 864e5);
  if (times.length >= PER_DAY) return [429, { errors: ["Upload limit for today reached. Try again tomorrow."] }];
  sweep(now); dropSession(sid);   // one held video per login
  if (running.size >= AT_ONCE || total() + want > BUDGET) return [503, { errors: ["The uploader is busy. Try again in a minute."] }];
  fs.mkdirSync(dir(), { recursive: true });
  const id = crypto.randomBytes(18).toString("base64url"), file = path.join(dir(), `${id}.video`);
  let size = 0; running.set(id, want);
  const limit = new Transform({ transform(c, _e, cb) { size += c.length; cb(size > MAX ? new Error("too big") : null, c); } });
  try {
    await pipeline(req, limit, fs.createWriteStream(file, { mode: 0o600 }));
    const type = videoType(file);
    if (!type) { fs.rmSync(file, { force: true }); return [415, { errors: ["That file isn't an MP4 or MOV video"] }]; }
    used.set(who, [...times, now]);
    held.set(id, { sid, file, type, size, at: now });
    setTimeout(() => drop(id), TTL).unref();
    return [201, { upload: id, seconds: T.mp4Duration(file) }];
  } catch (e) {
    fs.rmSync(file, { force: true });
    return size > MAX ? [413, { errors: [`Videos can be up to ${MAX / MB} MB`] }] : [400, { errors: ["The upload didn't finish. Try again."] }];
  } finally { running.delete(id); }
}

module.exports = { MAX, TTL, PER_DAY, receive, get, drop, dropSession, sweep, videoType, dir };
