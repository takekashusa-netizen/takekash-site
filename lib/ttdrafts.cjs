// TikTok drafts sent by our own server: every due TikTok post on the Social calendar is uploaded to the owner's TikTok
// inbox (Content Posting API, scope video.upload). The owner taps the notification, pastes the caption listed on
// takekash.com/post (TikTok takes no caption with a draft) and posts. TikTok allows 5 unfinished drafts in 24 hours.
const T = require("./tiktok.cjs"), social = require("./social.cjs"), Q = require("./xqueue.cjs");

const PER_DAY = 4, DAY = 864e5, MAX_AGE = 7 * DAY, PAUSE_MS = 6 * 3600e3, MAX_TRIES = 3, LOG = "tt-drafts";
// Refusals about the account or app, not about this video: wait and try again later.
const ACCOUNT = /spam_risk|rate_limit|scope_not_authorized|access_token|active_user_cap|unaudited_client/;
const clientEnv = (env) => ({ ...env, TIKTOK_CLIENT_KEY: env.TIKTOK_CLIENT_KEY || "awmxxmojgt8r931f" });
const ready = () => !!T.ownerSession("video.upload");

const waiting = (p, now, ahead = 0) => {
  const r = (p.results || {}).tiktok || {}, at = Date.parse(p.scheduledAt);
  return ["scheduled", "due"].includes(p.status) && p.platforms.includes("tiktok") && !!p.mediaUrl && at <= now.getTime() + ahead && now - at < MAX_AGE &&
    !["posted", "inbox", "blocked"].includes(r.status) && !(r.status === "failed" && r.by === "server");
};
const readLog = async (store, now) => { const l = (await store.get(LOG, { type: "json" })) || {}; return { ...l, sent: (l.sent || []).filter((t) => now - Date.parse(t) < DAY) }; };

async function token(s, f, env) {
  if (s.tokens.expires_at <= Date.now()) { const t = await T.refresh(f, clientEnv(env), s.tokens.refresh_token); s.tokens = { ...t, scope: t.scope || s.tokens.scope }; T.save(); }
  return s.tokens.access_token;
}
async function upload(f, env, session, url) {
  const video = await Q.videoFile(f, url, true);
  try { return await T.inboxUpload(f, await token(session, f, env), video.file, env); } finally { video.done(); }
}
async function mark(store, p, result, now) {
  p.results = { ...(p.results || {}), tiktok: { ...result, at: now.toISOString(), by: "server" } };
  if (result.status === "inbox" && p.platforms.every((k) => ["posted", "inbox"].includes((p.results[k] || {}).status))) p.status = "posted";
  p.updatedAt = now.toISOString(); await store.setJSON(`post:${p.id}`, p);
}

// One draft per run, at most PER_DAY in 24 hours, oldest first.
async function run(store, { f = fetch, env = process.env, now = new Date() } = {}) {
  const sum = { sent: 0, waiting: 0, failed: 0 };
  const own = (p) => (/\/shorts\/[^/]+$/.test(p.mediaUrl || "") ? 0 : 1);   // our own series takes the 4 daily drafts first; the rest keep their order
  const due = (await social.list(store)).filter((p) => waiting(p, now)).sort((a, b) => own(a) - own(b));
  if (!due.length) return sum;
  const session = T.ownerSession("video.upload"), log = await readLog(store, now);
  if (!session || Date.parse(log.pauseUntil || 0) > now.getTime()) { sum.waiting = due.length; return sum; }
  for (const p of due) {
    if (sum.sent || log.sent.length >= PER_DAY || !(await Q.mediaReady(f, p.mediaUrl))) { sum.waiting++; continue; }
    try {
      await upload(f, env, session, p.mediaUrl);
      await mark(store, p, { status: "inbox", note: "Draft is in your TikTok inbox" }, now);
      log.sent.push(now.toISOString()); delete log.pauseUntil; delete log.why; sum.sent++;
    } catch (e) {
      console.error("[tt-drafts]", e.code || "", e.message);
      if (ACCOUNT.test(e.code || "") || /login/i.test(e.message)) { log.pauseUntil = new Date(now.getTime() + PAUSE_MS).toISOString(); log.why = String(e.code || e.message).slice(0, 200); sum.waiting++; break; }
      const tries = ((p.results || {}).tiktok?.tries || 0) + 1;
      await mark(store, p, { status: tries >= MAX_TRIES ? "failed" : "retry", tries, error: String(e.message).slice(0, 300) }, now);
      if (tries >= MAX_TRIES) sum.failed++; else sum.waiting++;
      break;
    }
  }
  await store.setJSON(LOG, log);
  return sum;
}

// The button on takekash.com/post: send one clip now, with its caption kept in the list.
async function sendNow(store, session, { url, title, caption }, { f = fetch, env = process.env, now = new Date() } = {}) {
  const publish_id = await upload(f, env, session, url);
  const { post } = await social.upsert(store, { platforms: ["tiktok"], caption, title, mediaUrl: url, scheduledAt: now.toISOString(), schedule: true, quiet: true }, now);
  await mark(store, post, { status: "inbox", note: "Draft is in your TikTok inbox" }, now);
  const log = await readLog(store, now); log.sent.push(now.toISOString()); await store.setJSON(LOG, log);
  return publish_id;
}

// What the page shows: captions to paste for recent drafts, how many wait, and why if TikTok is refusing.
async function summary(store, now = new Date()) {
  const all = await social.list(store), log = await readLog(store, now);
  const drafts = all.filter((p) => (p.results || {}).tiktok?.status === "inbox" && now - Date.parse(p.results.tiktok.at) < 3 * DAY)
    .sort((a, b) => b.results.tiktok.at.localeCompare(a.results.tiktok.at)).slice(0, 12)
    .map((p) => ({ title: p.title, caption: p.caption, mediaUrl: p.mediaUrl, at: p.results.tiktok.at }));
  return { drafts, sentToday: log.sent.length, perDay: PER_DAY, waiting: all.filter((p) => waiting(p, now)).length, paused: Date.parse(log.pauseUntil || 0) > now.getTime() ? log.why : null };
}

// Video files the next drafts need, for the Mac uploader.
async function mediaNeeded(store, now = new Date()) {
  if (!ready()) return [];
  return (await social.list(store)).filter((p) => waiting(p, now, 9 * 3600e3)).slice(0, PER_DAY).map((p) => T.clipName(p.mediaUrl)).filter(Boolean);
}
module.exports = { PER_DAY, ready, run, sendNow, summary, mediaNeeded };
