// TikTok Direct Post for takekash.com/tiktok: Login Kit (web) + Content Posting API.
// Source: PULL_FROM_URL from takekash.com/clips once the domain is verified in the TikTok portal (TIKTOK_PULL_FROM_URL=1),
// FILE_UPLOAD until then. Pure helpers are exported for tests; network calls take an injectable fetch.
// Tokens: server-side only, AES-256-GCM encrypted at rest in DATA_DIR (key from TIKTOK_TOKEN_KEY or derived from the client secret).
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const API = "https://open.tiktokapis.com";
const AUTH = "https://www.tiktok.com/v2/auth/authorize/";
const SCOPES = "user.info.basic,video.publish,video.upload";  // Direct Post (the form on /post) and inbox drafts (lib/ttdrafts.cjs)
const REDIRECT = "https://takekash.com/oauth-callback";   // registered in the TikTok app; that page forwards web logins here
const STATE_PREFIX = "tkweb.tiktok.";
const MB = 1024 * 1024, CHUNK = 10 * MB, SINGLE_MAX = 64 * MB;
const OWNER_DEFAULT = "takekashgaming,takekashwarzone,takekashapex,takekash2k,takekashmw4";

function authorizeUrl(clientKey, state) {
  const q = new URLSearchParams({ client_key: clientKey, scope: SCOPES, response_type: "code", redirect_uri: REDIRECT, state, disable_auto_auth: "1" });   // always show TikTok's permission screen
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
// Disconnect really removes TakeKash's access on TikTok's side, not only our copy of the token.
async function revoke(f, env, token) {
  const r = await f(`${API}/v2/oauth/revoke/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, token }) });
  return r.ok;
}
const creatorInfo = (f, token) => api(f, "/v2/post/publish/creator_info/query/", token);
const status = (f, token, publish_id) => api(f, "/v2/post/publish/status/fetch/", token, { publish_id });
const pullEnabled = (env = process.env) => env.TIKTOK_PULL_FROM_URL === "1";
const clipUrl = (name) => `https://takekash.com/clips/${encodeURIComponent(name)}`;
async function directPost(f, token, file, body, env = process.env, type = "video/mp4") {
  if (pullEnabled(env)) {   // TikTok fetches the clip from our verified domain: no upload through this server
    const init = await api(f, "/v2/post/publish/video/init/", token, { post_info: postInfo(body), source_info: { source: "PULL_FROM_URL", video_url: clipUrl(path.basename(file)) } });
    return init.publish_id;
  }
  const size = fs.statSync(file).size, plan = chunkPlan(size);
  const init = await api(f, "/v2/post/publish/video/init/", token, { post_info: postInfo(body), source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: plan.chunk_size, total_chunk_count: plan.total_chunk_count } });
  await putChunks(f, init.upload_url, file, plan, size, type);
  return init.publish_id;
}
async function putChunks(f, uploadUrl, file, plan, size, type = "video/mp4") {
  for (const [a, b] of plan.ranges) {
    const buf = Buffer.alloc(b - a + 1), fd = fs.openSync(file, "r"); try { fs.readSync(fd, buf, 0, buf.length, a); } finally { fs.closeSync(fd); }
    const r = await f(uploadUrl, { method: "PUT", headers: { "content-type": type, "content-length": String(buf.length), "content-range": `bytes ${a}-${b}/${size}` }, body: buf });
    if (!r.ok) throw new Error(`Upload to TikTok failed (${r.status})`);
  }
}
// Upload as a draft: TikTok puts it in the creator's inbox, where they finish and post it. TikTok takes no caption here.
async function inboxUpload(f, token, file, env = process.env, type = "video/mp4") {
  if (pullEnabled(env) && path.basename(path.dirname(file)) !== "shorts") return (await api(f, "/v2/post/publish/inbox/video/init/", token, { source_info: { source: "PULL_FROM_URL", video_url: clipUrl(path.basename(file)) } })).publish_id;
  const size = fs.statSync(file).size, plan = chunkPlan(size);
  const init = await api(f, "/v2/post/publish/inbox/video/init/", token, { source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: plan.chunk_size, total_chunk_count: plan.total_chunk_count } });
  await putChunks(f, init.upload_url, file, plan, size, type);
  return init.publish_id;
}
const hasScope = (tokens, name) => String(tokens?.scope || "").split(",").map((x) => x.trim()).includes(name);

// ---- sessions: random id in an httpOnly cookie -> tokens server-side (30 days from last use, cleared on disconnect) ----
// Connected accounts must outlive a day so scheduled posting keeps working; each use slides the window forward.
// Persisted AES-256-GCM encrypted so a restart doesn't log creators out; nothing readable sits on disk.
const sessions = new Map(), TTL = 30 * 24 * 3600e3;
const newId = () => crypto.randomBytes(24).toString("base64url");
const storeFile = (env = process.env) => path.join(env.DATA_DIR || "/data", "tiktok-sessions.enc");
function tokenKey(env = process.env) {
  if (env.TIKTOK_TOKEN_KEY) return crypto.createHash("sha256").update(env.TIKTOK_TOKEN_KEY).digest();
  // Never key the store on an app secret that gets rotated (sandbox <-> production): that makes the saved store
  // unreadable and logs every account out. EDGE_SECRET is the site's own long-lived secret.
  if (env.EDGE_SECRET) return Buffer.from(crypto.hkdfSync("sha256", env.EDGE_SECRET, "takekash", "social-session-store-v2", 32));
  if (env.TIKTOK_CLIENT_SECRET) return Buffer.from(crypto.hkdfSync("sha256", env.TIKTOK_CLIENT_SECRET, "takekash", "tiktok-session-store-v1", 32));
  return null;
}
function seal(obj, key) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}
function open(b64, key) {
  const buf = Buffer.from(b64, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8"));
}
// A session is worth saving if it holds TikTok tokens or any connected account (YouTube, Instagram, ...).
const keeps = (v) => !!(v && (v.tokens || (v.accounts && Object.keys(v.accounts).length)));
let loaded = false;
function load(env = process.env) {
  if (loaded) return; loaded = true; const key = tokenKey(env); if (!key) return;
  try { for (const [k, v] of Object.entries(open(fs.readFileSync(storeFile(env), "utf8"), key))) if (Date.now() - v.at <= TTL) sessions.set(k, v); }
  catch (e) { if (e.code !== "ENOENT") console.error("tiktok session store unreadable, starting empty:", e.message); }
}
function save(env = process.env) {
  const key = tokenKey(env); if (!key) return;
  const keep = {}; for (const [k, v] of sessions) if (keeps(v) && Date.now() - v.at <= TTL) { const { busy, ...rest } = v; keep[k] = rest; }
  try { const f = storeFile(env), tmp = f + ".tmp"; fs.writeFileSync(tmp, seal(keep, key), { mode: 0o600 }); fs.renameSync(tmp, f); }
  catch (e) { console.error("tiktok session store write failed (sessions stay in memory):", e.message); }
}
function session(id) { load(); const s = id && sessions.get(id); if (!s) return null; if (Date.now() - s.at > TTL) { drop(id); return null; } if (keeps(s)) { const day = 864e5; if (Date.now() - s.at > day) { s.at = Date.now(); save(); } } return s; }
function put(id, data) { load(); if (sessions.size > 5000) for (const [k, v] of sessions) if (Date.now() - v.at > TTL) sessions.delete(k); sessions.set(id, { ...data, at: Date.now() }); if (keeps(data)) save(); }
function drop(id) { load(); if (sessions.delete(id)) save(); }
// The owner's own saved TikTok login that was granted `scope` (newest first), for work done while no page is open.
function ownerSession(scope) {
  load(); let best = null;
  // With several accounts on one browser, unattended work only ever goes to one of TakeKash's own.
  const own = (s) => !s.ttLabel || isOwner(s.ttLabel.replace(/^@/, ""));
  for (const s of sessions.values()) if (s.owner && own(s) && s.tokens && hasScope(s.tokens, scope) && Date.now() - s.at <= TTL && (!best || s.at > best.at)) best = s;
  if (best && Date.now() - best.at > 864e5) { best.at = Date.now(); save(); }   // in use, so it must not expire
  return best;
}
const cookieId = (req) => (String(req.headers.get("cookie") || "").match(/(?:^|;\s*)tk_sid=([A-Za-z0-9_-]{20,64})/) || [])[1] || null;
const cookie = (id, maxAge = 30 * 86400) => `tk_sid=${id}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

module.exports = { REDIRECT, SCOPES, STATE_PREFIX, CHUNK, authorizeUrl, chunkPlan, mp4Duration, clipName, isOwner, validatePost, postInfo,
  exchangeCode, refresh, revoke, creatorInfo, status, directPost, inboxUpload, hasScope, ownerSession, pullEnabled, clipUrl, sessions, newId, session, put, drop, save, seal, open, tokenKey, cookieId, cookie, clipDir: () => path.join(process.env.DATA_DIR || "/data", "clips") };
