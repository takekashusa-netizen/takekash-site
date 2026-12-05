// TikTok Direct Post for takekash.com/tiktok: Login Kit (web) + Content Posting API (FILE_UPLOAD from the clip host).
// Pure helpers are exported for tests; network calls take an injectable fetch. Tokens live only in server memory.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const API = "https://open.tiktokapis.com";
const AUTH = "https://www.tiktok.com/v2/auth/authorize/";
const SCOPES = "user.info.basic,video.upload,video.publish";
const REDIRECT = "https://takekash.com/oauth-callback";   // registered in the TikTok app; that page forwards web logins here
const STATE_PREFIX = "tkweb.tiktok.";
const MB = 1024 * 1024, CHUNK = 10 * MB, SINGLE_MAX = 64 * MB;
const OWNER_DEFAULT = "takekashgaming,takekashwarzone,takekashapex,takekash2k,takekashmw4";

function authorizeUrl(clientKey, state) {
  const q = new URLSearchParams({ client_key: clientKey, scope: SCOPES, response_type: "code", redirect_uri: REDIRECT, state });
  return `${AUTH}?${q}`;
}
// TikTok FILE_UPLOAD rules: under 5 MB or up to 64 MB -> one chunk of the whole file; otherwise 5-64 MB chunks,
// count = floor(size / chunk), and the last chunk carries the remainder (it may run up to 128 MB).
function chunkPlan(size) {
  if (!(size > 0)) throw new Error("empty video");
  if (size <= SINGLE_MAX) return { chunk_size: size, total_chunk_count: 1, ranges: [[0, size - 1]] };
  const count = Math.floor(size / CHUNK), ranges = [];
  for (let i = 0; i < count; i++) ranges.push([i * CHUNK, i === count - 1 ? size - 1 : (i + 1) * CHUNK - 1]);
  return { chunk_size: CHUNK, total_chunk_count: count, ranges };
}
// Seconds from the mp4 mvhd box (moov may sit at the start or end of the file). null when unreadable.
function mp4Duration(file) {
  let fd; try {
    fd = fs.openSync(file, "r"); const size = fs.fstatSync(fd).size, h = Buffer.alloc(16);
    const box = (at) => { if (fs.readSync(fd, h, 0, 16, at) < 8) return null; let len = h.readUInt32BE(0), hdr = 8; if (len === 1) { len = Number(h.readBigUInt64BE(8)); hdr = 16; } else if (len === 0) len = size - at; return { type: h.toString("latin1", 4, 8), len, hdr }; };
    for (let at = 0; at < size;) {
      const b = box(at); if (!b || b.len < 8) return null;
      if (b.type === "moov") {
        for (let i = at + b.hdr; i < at + b.len;) {
          const c = box(i); if (!c || c.len < 8) return null;
          if (c.type === "mvhd") {
            const d = Buffer.alloc(32); fs.readSync(fd, d, 0, 32, i + c.hdr);
            const v1 = d[0] === 1, ts = v1 ? d.readUInt32BE(20) : d.readUInt32BE(12), dur = v1 ? Number(d.readBigUInt64BE(24)) : d.readUInt32BE(16);
            return ts ? dur / ts : null;
          }
          i += c.len;
        }
        return null;
      }
      at += b.len;
    }
    return null;
  } catch { return null; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}
// Which clip a request points at: a bare file name or a takekash.com/clips/ link. Never a path outside the clip folder.
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.mp4$/;
function clipName(input) {
  const s = String(input || "").trim(); let n = s;
  const m = s.match(/^https:\/\/(?:www\.)?takekash\.com\/clips\/([^/?#]+)$/i); if (m) n = decodeURIComponent(m[1]);
  return NAME_RE.test(n) ? n : null;
}
const isOwner = (username, env = process.env) => (env.TIKTOK_OWNER_USERNAMES || OWNER_DEFAULT).toLowerCase().split(",").map((s) => s.trim().replace(/^@/, "")).includes(String(username || "").toLowerCase());

// Everything the TikTok Content Sharing Guidelines require of a post, checked on the server too (not only in the page).
function validatePost(body, creator, durationSec) {
  const errors = [];
  if (!creator) errors.push("TikTok account not connected");
  else {
    if (creator.can_post === false) errors.push("This TikTok account can't post right now. Try again later.");
    if (!creator.privacy_level_options?.includes(body.privacy_level)) errors.push("Choose who can view this post");
    if (durationSec && creator.max_video_post_duration_sec && durationSec > creator.max_video_post_duration_sec) errors.push(`This video is ${Math.round(durationSec)}s; this account can post up to ${creator.max_video_post_duration_sec}s`);
    if (body.allow_comment && creator.comment_disabled) errors.push("Comments are turned off in this account's TikTok settings");
    if (body.allow_duet && creator.duet_disabled) errors.push("Duets are turned off in this account's TikTok settings");
    if (body.allow_stitch && creator.stitch_disabled) errors.push("Stitch is turned off in this account's TikTok settings");
  }
  if (body.disclose && !body.brand_organic && !body.brand_content) errors.push("You need to indicate if your content promotes yourself, a third party, or both.");
  if (body.disclose && body.brand_content && body.privacy_level === "SELF_ONLY") errors.push("Branded content visibility cannot be set to private.");
  if (body.consent !== true) errors.push("Confirm the TikTok declaration before posting");
  if (typeof body.title !== "string" || [...body.title].length > 2200) errors.push("Title must be 2,200 characters or fewer");
  return errors;
}
function postInfo(body) {
  const d = !!body.disclose;
  return { title: body.title, privacy_level: body.privacy_level, disable_comment: !body.allow_comment, disable_duet: !body.allow_duet,
    disable_stitch: !body.allow_stitch, video_cover_timestamp_ms: 1000, brand_content_toggle: d && !!body.brand_content, brand_organic_toggle: d && !!body.brand_organic };
}

// ---- network (fetch injectable for tests) ----
async function api(f, p, token, payload) {
  const r = await f(`${API}${p}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify(payload || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.error && j.error.code && j.error.code !== "ok")) { const e = new Error(j.error?.message || `TikTok error ${r.status}`); e.code = j.error?.code; e.status = r.status; throw e; }
  return j.data;
}
async function tokenRequest(f, params) {
  const r = await f(`${API}/v2/oauth/token/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || "TikTok login failed");
  return { access_token: j.access_token, refresh_token: j.refresh_token, open_id: j.open_id, scope: j.scope, expires_at: Date.now() + (j.expires_in || 0) * 1000 - 60e3 };
}
const exchangeCode = (f, env, code) => tokenRequest(f, { client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, code, grant_type: "authorization_code", redirect_uri: REDIRECT });
const refresh = (f, env, rt) => tokenRequest(f, { client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: rt });
const creatorInfo = (f, token) => api(f, "/v2/post/publish/creator_info/query/", token);
const status = (f, token, publish_id) => api(f, "/v2/post/publish/status/fetch/", token, { publish_id });
async function directPost(f, token, file, body) {
  const size = fs.statSync(file).size, plan = chunkPlan(size);
  const init = await api(f, "/v2/post/publish/video/init/", token, { post_info: postInfo(body), source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: plan.chunk_size, total_chunk_count: plan.total_chunk_count } });
  for (const [a, b] of plan.ranges) {
    const buf = Buffer.alloc(b - a + 1), fd = fs.openSync(file, "r"); try { fs.readSync(fd, buf, 0, buf.length, a); } finally { fs.closeSync(fd); }
    const r = await f(init.upload_url, { method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(buf.length), "content-range": `bytes ${a}-${b}/${size}` }, body: buf });
    if (!r.ok) throw new Error(`Upload to TikTok failed (${r.status})`);
  }
  return init.publish_id;
}

// ---- sessions: random id in an httpOnly cookie -> tokens in memory (24 h, cleared on restart or disconnect) ----
const sessions = new Map(), TTL = 24 * 3600e3;
const newId = () => crypto.randomBytes(24).toString("base64url");
function session(id) { const s = id && sessions.get(id); if (!s) return null; if (Date.now() - s.at > TTL) { sessions.delete(id); return null; } return s; }
function put(id, data) { if (sessions.size > 5000) for (const [k, v] of sessions) if (Date.now() - v.at > TTL) sessions.delete(k); sessions.set(id, { ...data, at: Date.now() }); }
const cookieId = (req) => (String(req.headers.get("cookie") || "").match(/(?:^|;\s*)tk_sid=([A-Za-z0-9_-]{20,64})/) || [])[1] || null;
const cookie = (id, maxAge = 86400) => `tk_sid=${id}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

module.exports = { REDIRECT, SCOPES, STATE_PREFIX, CHUNK, authorizeUrl, chunkPlan, mp4Duration, clipName, isOwner, validatePost, postInfo,
  exchangeCode, refresh, creatorInfo, status, directPost, sessions, newId, session, put, cookieId, cookie, clipDir: () => path.join(process.env.DATA_DIR || "/data", "clips") };
