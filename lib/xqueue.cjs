// TakeKash post queue: posts scheduled posts to X, Threads, LinkedIn, Facebook and Instagram on time with no per-post approval and no monthly cap.
// Replaces the outside scheduler's 10-posts-a-month limit. Store "social": xq:<id> = one post, xauth = the sealed X login.
// Safety rules (each one exists because a past failure was silent):
//  - A broken account (missing permission, expired login, no API credits) puts that network on HOLD: its posts wait,
//    one email says what to fix, one post tries again every 6 hours, and the backlog goes out in its original order.
//  - Every failure is recorded with its real reason AND emailed to the owner once, so nothing fails without a message.
//  - A post is claimed ("posting") before it is sent and never re-sent if the outcome is unknown, so no double posts.
//  - X rotates refresh tokens on every refresh, so the new login is saved BEFORE it is used.
//  - A post that is more than 36 hours late is marked "missed" and not sent (no stale promos).
const crypto = require("crypto");
const T = require("./tiktok.cjs");
const X = require("./platforms.cjs");
const { centralAt } = require("./autopost.cjs");

let SETTLE_MS = 3000;
const DAY_MS = 864e5, REFRESH_MS = 7 * DAY_MS;
const MAX = 280, STALE_MS = 36 * 3600e3, CLAIM_MS = 10 * 60e3, PER_RUN = 2, MAX_TRIES = 6;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);
// X counts every link as 23 characters, whatever its length.
const weight = (t) => String(t).replace(/https?:\/\/\S+/g, "x".repeat(23)).length;

const PLAT = { x: "X", threads: "Threads", linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram" };
// Threads counts 500 characters, with an emoji counted by its UTF-8 byte length.
const threadsWeight = (t) => [...String(t)].reduce((n, c) => n + (c.codePointAt(0) > 0xffff ? Buffer.byteLength(c) : 1), 0);
const LIMIT = { threads: 500, linkedin: 3000, instagram: 2200, facebook: 5000 };
const plat = (it) => (PLAT[it.platform] ? it.platform : "x");
function check(item) {
  const e = [], pl = plat(item);
  if (pl === "x") { if (!item.text) e.push("empty text"); if (weight(item.text) > MAX) e.push(`${weight(item.text)}/${MAX} characters`); }
  else if (pl === "linkedin") { if (!item.text) e.push("empty text"); if (item.text.length > LIMIT.linkedin) e.push(`${item.text.length}/${LIMIT.linkedin} characters`); if (item.mediaUrl) e.push("LinkedIn queue posts are text only"); }
  else if (pl === "threads") {
    if (!item.text && !item.mediaUrl) e.push("empty post");
    if (threadsWeight(item.text || "") > LIMIT.threads) e.push(`${threadsWeight(item.text)}/${LIMIT.threads} characters`);
    if (item.mediaUrl && !/^https:\/\//.test(item.mediaUrl)) e.push("video link must be https");
  }
  else {
    if (!item.text && !item.mediaUrl) e.push("empty post");
    if (pl === "instagram" && !/^https:\/\//.test(item.mediaUrl || "")) e.push("Instagram needs a video link (https)");
    if (item.mediaUrl && !/^https:\/\//.test(item.mediaUrl)) e.push("video link must be https");
    if ((item.text || "").length > LIMIT[pl]) e.push("caption too long");
  }
  if (!item.at || Number.isNaN(Date.parse(item.at))) e.push("bad time");
  return e;
}

// Merge the repo's seed file into the store. New ids are added; an id already in the store is never touched.
async function seed(store, items) {
  let added = 0;
  for (const raw of items || []) {
    const id = clean(raw.id, 60).replace(/[^A-Za-z0-9._-]/g, ""); if (!id) continue;
    if (await store.get(`xq:${id}`, { type: "json" })) continue;
    const item = { id, platform: PLAT[raw.platform] ? raw.platform : "x", text: clean(raw.text, 3000), mediaUrl: clean(raw.mediaUrl, 500), at: new Date(raw.at).toISOString(), label: clean(raw.label, 80), status: "scheduled", tries: 0, createdAt: new Date().toISOString() };
    const problems = check(item);
    if (problems.length) item.status = "invalid", item.error = problems.join("; ");
    await store.setJSON(`xq:${id}`, item); added++;
  }
  return added;
}
async function list(store) {
  const out = [];
  for (const { key } of (await store.list({ prefix: "xq:" })).blobs) { const v = await store.get(key, { type: "json" }); if (v) out.push(v); }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

// ---- the sealed X login (survives restarts and deploys; same key as the other connected accounts) ----
const authKey = (env) => T.tokenKey(env);
const slot = (pl) => (pl === "x" ? "xauth" : `auth-${pl}`);   // x keeps its original key
async function loadAuth(store, env, pl = "x") {
  const k = authKey(env), raw = await store.get(slot(pl), { type: "json" }); if (!k || !raw?.sealed) return null;
  try { return T.open(raw.sealed, k); } catch { return null; }
}
async function saveAuth(store, env, acct, pl = "x") {
  const k = authKey(env); if (!k) throw new Error("No encryption key set (EDGE_SECRET or TIKTOK_TOKEN_KEY)");
  await store.setJSON(slot(pl), { sealed: T.seal(acct, k), label: acct.label || null, savedAt: new Date().toISOString() });
}
async function authStatus(store, env, pl = "x") {
  const a = await loadAuth(store, env, pl);
  return { connected: !!a, label: a?.label || null, hasRefresh: !!a?.refresh_token };
}

// Fresh token, with rotation saved first.
async function freshAuth(store, env, f, pl = "x") {
  const nm = PLAT[pl];
  const a = await loadAuth(store, env, pl); if (!a) throw Object.assign(new Error(`${nm} is not connected for the queue. Open takekash.com/post and connect ${nm} once.`), { fatal: true });
  // Threads: refresh while the login still works (it must be a day old and not expired), well before the 60 days run out.
  if (pl === "threads" && a.expires_at > Date.now() && a.expires_at - Date.now() < REFRESH_MS && Date.now() - (a.issued_at || 0) > DAY_MS) {
    try { const next = { ...a, ...(await X.P.threads.refreshLong(f, a.access_token)) }; await saveAuth(store, env, next, pl); return next; }
    catch (e) { console.error("threads refresh failed, using the current login:", e.message); }
  }
  // A Page token made from a 60-day login does not expire, so Meta posting keeps working past that date.
  if (a.expires_at > Date.now() || ((pl === "facebook" || pl === "instagram") && a.pageToken)) return a;
  if (pl !== "x") throw Object.assign(new Error(`${nm} login expired (${pl === "linkedin" ? "LinkedIn" : "Meta"} logins last about 60 days). Connect ${nm} again at takekash.com/post.`), { fatal: true });
  if (!a.refresh_token) throw Object.assign(new Error("X login expired and has no refresh token. Connect X again at takekash.com/post."), { fatal: true });
  let next;
  try { next = { ...a, ...(await X.P.x.refresh(f, env, a.refresh_token)) }; }
  catch (e) { throw Object.assign(new Error(`X refused the saved login (${e.message}). Connect X again at takekash.com/post.`), { fatal: true }); }
  await saveAuth(store, env, next);
  return next;
}

// A video post waits (instead of failing) until its video link answers, so a clip that is still uploading never causes an error.
async function mediaReady(f, url) {
  try { const r = await f(url, { method: "HEAD" }); return r.ok; } catch { return false; }
}
// Threads publishes in two steps. The container id is saved on the post, so a retry publishes the same container
// (Threads refuses to publish one twice) and a video still processing just waits for the next check.
async function sendThreads(f, auth, it, save) {
  const T3 = X.P.threads;
  if (!it.containerId) { it.containerId = await T3.container(f, auth, it.text, it.mediaUrl || null); await save(); }
  for (let i = 0; i < (it.mediaUrl ? 1 : 4); i++) {
    const st = await T3.status(f, auth, it.containerId);
    if (st.status === "FINISHED") return T3.publish(f, auth, it.containerId);
    if (st.status === "ERROR" || st.status === "EXPIRED") { delete it.containerId; await save(); throw Object.assign(new Error(st.error_message || `Threads could not process the post (${st.status})`), { status: 400 }); }
    if (!it.mediaUrl) await new Promise((r) => setTimeout(r, SETTLE_MS));
  }
  throw Object.assign(new Error("Threads is still processing the post; it goes out on the next check."), { status: undefined, wait: true });
}
async function send(pl, f, auth, it, save = async () => {}) {
  if (pl === "x") return X.P.x.postText(f, auth, it.text);
  if (pl === "threads") return sendThreads(f, auth, it, save);
  if (pl === "linkedin") return X.P.linkedin.postText(f, auth, it.text);
  if (pl === "instagram") { const o = await X.P.instagram.post(f, auth, null, { text: it.text, title: it.label || it.text }, it.mediaUrl); return { id: o.id, url: "https://www.instagram.com/" }; }
  if (it.mediaUrl) return X.P.facebook.post(f, auth, null, { text: it.text, title: (it.label || it.text || "Video").slice(0, 100) }, it.mediaUrl);
  const r = await f(`https://graph.facebook.com/v21.0/${auth.id}/feed`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ message: it.text, access_token: auth.pageToken || auth.access_token }).toString() });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error?.message || `Facebook refused the post (${r.status})`), { status: r.status });
  return { id: j.id, url: `https://www.facebook.com/${j.id}` };
}
// ---- account holds ----
const HOLD_RETRY_MS = 6 * 3600e3;
const ACCOUNT_RE = /credits?( are)? depleted|payment required|missing permissions?|no permission|permissions? error|insufficient (permission|scope)|\(#(10|200)\)|access token|session has expired|token.*(expired|invalid)|invalid_grant|not connected|login expired|refused the saved login/i;
const accountProblem = (e) => !/duplicate/i.test(e.message || "") && (!!e.fatal || e.status === 401 || e.status === 402 || ACCOUNT_RE.test(e.message || ""));
function fixFor(pl, reason) {
  if (pl === "x" && /credit|payment/i.test(reason)) return "X charges per post through its API and the credits are used up. Add credits at console.x.com, or leave X posts waiting.";
  return `Open https://takekash.com/post, press Disconnect on ${PLAT[pl]}, then Connect again and leave every permission switched on.`;
}
const loadHolds = async (store) => (await store.get("xq-holds", { type: "json" })) || {};

// The owner just connected this network again: try it on the next 5-minute check instead of in 6 hours.
async function release(store, pl) {
  const holds = await loadHolds(store);
  if (holds[pl]) { holds[pl].retryAt = new Date(0).toISOString(); await store.setJSON("xq-holds", holds); }
}
// Daily posting times (Central) used when a backlog is re-spread; Facebook trails Instagram by 15 minutes.
const BACKLOG_SLOTS = [[9, 0], [12, 0], [15, 0], [18, 0], [20, 30]];
function slotsAfter(after, n, pl) {
  const out = [], lag = pl === "facebook" ? 15 : 0;
  for (let d = 0; out.length < n && d < 400; d++) {
    const day = new Date(after + d * DAY_MS - DAY_MS);
    for (const [h, m] of BACKLOG_SLOTS) { const t = centralAt(day, h, m + lag).getTime(); if (t > after && out.length < n && !out.includes(t)) out.push(t); }
  }
  return out;
}
// When a hold lifts, the waiting posts take the next posting times IN THEIR ORIGINAL ORDER (part 1 still before part 2).
async function respread(store, pl, now) {
  const mine = (await list(store)).filter((i) => plat(i) === pl && i.status === "scheduled");
  const overdue = mine.filter((i) => Date.parse(i.at) <= now.getTime());
  if (!overdue.length) return 0;
  const future = mine.filter((i) => Date.parse(i.at) > now.getTime());
  const kept = future.map((i) => Date.parse(i.at));
  const extra = slotsAfter(Math.max(now.getTime() + 30 * 60e3, ...kept), overdue.length, pl);
  const times = [...kept, ...extra].sort((a, b) => a - b);
  const ordered = [...overdue, ...future];   // list() is already sorted by time
  for (let i = 0; i < ordered.length; i++) { const it = ordered[i]; it.at = new Date(times[i]).toISOString(); delete it.error; await store.setJSON(`xq:${it.id}`, it); }
  return overdue.length;
}

// notify(subject, text) emails the owner. Returns a summary of what happened.
async function runDue(store, { f = fetch, env = process.env, now = new Date(), notify = async () => {} } = {}) {
  const sum = { posted: 0, failed: 0, missed: 0, waiting: 0, held: 0, checked: 0 };
  const items = await list(store), holds = await loadHolds(store);
  const saveHolds = () => store.setJSON("xq-holds", holds);
  // A post claimed long ago with no result: outcome unknown, so never re-send it. Tell the owner once.
  for (const it of items) if (it.status === "posting" && now - Date.parse(it.claimedAt) > CLAIM_MS) {
    it.status = "unknown"; it.error = "The server stopped while sending. Check the profile; it may have gone out."; await store.setJSON(`xq:${it.id}`, it);
    await notify(`${PLAT[plat(it)]} post needs a look: ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}`).catch(() => {});
  }
  // Posts that failed only because the account was broken were never published: put them back in line, once.
  let revived = false;
  for (const it of items) if (it.status === "failed" && !it.revived && ACCOUNT_RE.test(it.error || "")) {
    const pl = plat(it);
    holds[pl] ||= { reason: it.error, since: now.toISOString(), retryAt: now.toISOString(), fix: fixFor(pl, it.error) };
    it.status = "scheduled"; it.revived = true; it.tries = 0; await store.setJSON(`xq:${it.id}`, it); revived = true;
  }
  if (revived) await saveHolds();
  const due = items.filter((i) => i.status === "scheduled" && Date.parse(i.at) <= now.getTime());
  sum.checked = due.length;
  let sent = 0; const tried = new Set(), lifted = new Set();
  for (const it of due) {
    const pl = plat(it), hold = holds[pl];
    if (hold && (tried.has(pl) || now.getTime() < Date.parse(hold.retryAt))) { sum.held++; continue; }
    if (lifted.has(pl)) { sum.waiting++; continue; }   // its time was just re-spread; the next check picks it up
    if (!hold && now - Date.parse(it.at) > STALE_MS) { it.status = "missed"; it.error = "More than 36 hours late, so it was not sent."; await store.setJSON(`xq:${it.id}`, it); sum.missed++; await notify(`${PLAT[pl]} post skipped (too late): ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}`).catch(() => {}); continue; }
    if (sent >= PER_RUN) { sum.waiting++; continue; }
    if (it.mediaUrl && !(await mediaReady(f, it.mediaUrl))) { sum.waiting++; continue; }
    const problems = check(it); if (problems.length) { it.status = "invalid"; it.error = problems.join("; "); await store.setJSON(`xq:${it.id}`, it); sum.failed++; continue; }
    it.status = "posting"; it.claimedAt = now.toISOString(); it.tries = (it.tries || 0) + 1; await store.setJSON(`xq:${it.id}`, it);
    tried.add(pl);
    let auth;
    try {
      auth = await freshAuth(store, env, f, pl);
      const out = await send(pl, f, auth, it, () => store.setJSON(`xq:${it.id}`, it));
      it.status = "posted"; it.postedAt = new Date().toISOString(); it.url = out.url; delete it.error; await store.setJSON(`xq:${it.id}`, it); sum.posted++; sent++;
      if (hold) { delete holds[pl]; await saveHolds(); lifted.add(pl); await respread(store, pl, now); }
    } catch (e) {
      if (e.wait) it.tries = Math.max(0, it.tries - 1);   // still processing is not a failed try
      it.error = clean(e.message, 300);
      if (accountProblem(e)) {   // the account's fault, not the post's: keep the post and stop this network
        it.status = "scheduled"; it.tries = 0; await store.setJSON(`xq:${it.id}`, it);
        const missing = await X.missingPerms(f, pl, auth?.access_token);
        holds[pl] = { reason: it.error, since: hold?.since || now.toISOString(), retryAt: new Date(now.getTime() + HOLD_RETRY_MS).toISOString(), fix: (missing.length ? `Meta has not granted: ${missing.join(", ")}. ` : "") + fixFor(pl, it.error) };
        await saveHolds(); sum.held++;
        if (!hold) await notify(`${PLAT[pl]} posting is on hold`, `${it.error}\n\nWhat to do: ${holds[pl].fix}\n\nNothing is lost: every ${PLAT[pl]} post waits, one is retried every 6 hours, and the backlog goes out in order once it works. This is the only email about it.`).catch(() => {});
        continue;
      }
      const retry = (e.status === 429 || e.status >= 500 || e.status === undefined) && it.tries < MAX_TRIES;
      if (retry) { it.status = "scheduled"; it.retryAt = now.toISOString(); sum.waiting++; }   // tries again on the next run
      else { it.status = "failed"; sum.failed++; }
      await store.setJSON(`xq:${it.id}`, it);
      if (!retry) await notify(`${PLAT[pl]} post failed: ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}\n\nEverything else in the queue keeps its time.`).catch(() => {});
    }
  }
  await store.setJSON("xq-status", { lastRun: now.toISOString(), ...sum });
  return sum;
}
// Video files the queue needs in the next `hours` hours, for the Mac uploader (covers re-spread posts).
// A held network only needs its oldest one (the retry), so a long hold never fills the clip host with its backlog.
async function mediaNeeded(store, now = new Date(), hours = 14, max = 12) {
  const out = [], holds = await loadHolds(store), heldDone = new Set();
  for (const i of await list(store)) {
    const m = String(i.mediaUrl || "").match(/\/clips\/([A-Za-z0-9][A-Za-z0-9._-]{0,119}\.mp4)$/);
    if (!m) continue;
    // Just sent: Meta may still be fetching the file, so the uploader must not remove it yet.
    if (i.status === "posting" || (i.status === "posted" && now - Date.parse(i.postedAt) < 2 * 3600e3)) { if (!out.includes(m[1])) out.push(m[1]); continue; }
    if (i.status !== "scheduled" || Date.parse(i.at) > now.getTime() + hours * 3600e3) continue;
    const pl = plat(i);
    if (holds[pl]) { if (heldDone.has(pl)) continue; heldDone.add(pl); }
    if (!out.includes(m[1])) out.push(m[1]);
    if (out.length >= max) break;
  }
  return out;
}

// ---- owner controls (Admin Hub): add, reschedule, cancel. Only posts that have not gone out can change. ----
const EDITABLE = new Set(["scheduled", "invalid", "failed", "missed", "cancelled"]);
async function add(store, raw) {
  const id = "m" + Date.now().toString(36) + crypto.randomBytes(2).toString("hex");
  const item = { id, platform: PLAT[raw.platform] ? raw.platform : "x", text: clean(raw.text, 3000), mediaUrl: clean(raw.mediaUrl, 500), at: Number.isNaN(Date.parse(raw.at)) ? "" : new Date(raw.at).toISOString(), label: clean(raw.label, 80), status: "scheduled", tries: 0, createdAt: new Date().toISOString() };
  const problems = check(item); if (problems.length) throw new Error(problems.join("; "));
  await store.setJSON(`xq:${id}`, item); return item;
}
async function edit(store, id, patch) {
  const it = await store.get(`xq:${clean(id, 80)}`, { type: "json" }); if (!it) throw new Error("No such post");
  if (!EDITABLE.has(it.status)) throw new Error(`Cannot change a post that is ${it.status}`);
  if (patch.cancel) { it.status = "cancelled"; delete it.error; }
  else {
    if (patch.text != null) it.text = clean(patch.text, 3000);
    if (patch.at != null) it.at = Number.isNaN(Date.parse(patch.at)) ? "" : new Date(patch.at).toISOString();
    const problems = check(it); if (problems.length) throw new Error(problems.join("; "));
    it.status = "scheduled"; it.tries = 0; delete it.error;   // fixing a failed or missed post puts it back in line
  }
  await store.setJSON(`xq:${it.id}`, it); return it;
}

module.exports = { loadHolds, release, respread, mediaNeeded, accountProblem, HOLD_RETRY_MS, PLAT, MAX, LIMIT, weight, threadsWeight, _settle: (ms) => { SETTLE_MS = ms; }, check, seed, list, add, edit, loadAuth, saveAuth, authStatus, runDue };
