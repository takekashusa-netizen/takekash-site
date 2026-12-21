// TakeKash post queue: posts scheduled posts to X, Threads, LinkedIn, Facebook and Instagram on time with no per-post approval and no monthly cap.
// Replaces the outside scheduler's 10-posts-a-month limit. Store "social": xq:<id> = one post, xauth = the sealed X login.
// Safety rules (each one exists because a past failure was silent):
//  - Every failure is recorded with its real reason AND emailed to the owner, so nothing fails without a message.
//    A login problem (expired, or Meta refusing the account) is emailed at most once a day per network.
//  - A post is claimed ("posting") before it is sent and never re-sent if the outcome is unknown, so no double posts.
//  - X rotates refresh tokens on every refresh, so the new login is saved BEFORE it is used.
//  - A post that is more than 36 hours late is marked "missed" and not sent (no stale promos).
const crypto = require("crypto");
const T = require("./tiktok.cjs");
const X = require("./platforms.cjs");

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
  if (a.expires_at > Date.now()) return a;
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
// Meta refusals that mean "this login cannot post here" (wrong token type, permission removed, account unlinked).
const META_DENIED = /missing permissions|does not exist, cannot be loaded|No permission to publish|\(#(10|100|190|200)\)|permission(s)? (error|denied)|not authorized/i;
// Facebook Page videos must be posted with the Page's own token (a personal token gets "(#100) No permission to
// publish the video"), and Instagram accounts reached through a Page accept that Page token too. The saved login
// keeps both, so try the Page token first and the personal token only if Meta refuses the Page token.
async function withMetaToken(auth, run) {
  const tokens = [auth.pageToken, auth.access_token].filter((t, i, a) => t && a.indexOf(t) === i);
  let first;
  for (const t of tokens) {
    try { return await run({ ...auth, access_token: t }); }
    catch (e) { if (!META_DENIED.test(e.message || "")) throw e; first = first || e; }
  }
  throw first;
}
async function send(pl, f, auth, it, save = async () => {}) {
  if (pl === "x") return X.P.x.postText(f, auth, it.text);
  if (pl === "threads") return sendThreads(f, auth, it, save);
  if (pl === "linkedin") return X.P.linkedin.postText(f, auth, it.text);
  if (pl === "instagram") { const o = await withMetaToken(auth, (a) => X.P.instagram.post(f, a, null, { text: it.text, title: it.label || it.text }, it.mediaUrl)); return { id: o.id, url: "https://www.instagram.com/" }; }
  if (it.mediaUrl) return withMetaToken(auth, (a) => X.P.facebook.post(f, a, null, { text: it.text, title: (it.label || it.text || "Video").slice(0, 100) }, it.mediaUrl));
  const r = await f(`https://graph.facebook.com/v21.0/${auth.id}/feed`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ message: it.text, access_token: auth.pageToken || auth.access_token }).toString() });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error?.message || `Facebook refused the post (${r.status})`), { status: r.status });
  return { id: j.id, url: `https://www.facebook.com/${j.id}` };
}
// notify(subject, text) emails the owner. Returns a summary of what happened.
async function runDue(store, { f = fetch, env = process.env, now = new Date(), notify = async () => {} } = {}) {
  const sum = { posted: 0, failed: 0, missed: 0, waiting: 0, checked: 0 };
  const items = await list(store);
  // A post claimed long ago with no result: outcome unknown, so never re-send it. Tell the owner once.
  for (const it of items) if (it.status === "posting" && now - Date.parse(it.claimedAt) > CLAIM_MS) {
    it.status = "unknown"; it.error = "The server stopped while sending. Check the profile; it may have gone out."; await store.setJSON(`xq:${it.id}`, it);
    await notify(`${PLAT[plat(it)]} post needs a look: ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}`).catch(() => {});
  }
  const due = items.filter((i) => i.status === "scheduled" && Date.parse(i.at) <= now.getTime());
  sum.checked = due.length;
  let sent = 0, failAuth = null;
  for (const it of due) {
    if (now - Date.parse(it.at) > STALE_MS) { it.status = "missed"; it.error = "More than 36 hours late, so it was not sent."; await store.setJSON(`xq:${it.id}`, it); sum.missed++; await notify(`${PLAT[plat(it)]} post skipped (too late): ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}`).catch(() => {}); continue; }
    if (sent >= PER_RUN || failAuth) { sum.waiting++; continue; }
    if (it.mediaUrl && !(await mediaReady(f, it.mediaUrl))) { sum.waiting++; continue; }
    const problems = check(it); if (problems.length) { it.status = "invalid"; it.error = problems.join("; "); await store.setJSON(`xq:${it.id}`, it); sum.failed++; continue; }
    it.status = "posting"; it.claimedAt = now.toISOString(); it.tries = (it.tries || 0) + 1; await store.setJSON(`xq:${it.id}`, it);
    try {
      const pl = plat(it), auth = await freshAuth(store, env, f, pl);
      const out = await send(pl, f, auth, it, () => store.setJSON(`xq:${it.id}`, it));
      it.status = "posted"; it.postedAt = new Date().toISOString(); it.url = out.url; delete it.error; await store.setJSON(`xq:${it.id}`, it); sum.posted++; sent++;
    } catch (e) {
      if (!e.fatal && plat(it) !== "x" && /access token|session has expired|token.*(expired|invalid)/i.test(e.message)) e.fatal = true;
      if (!e.fatal && (plat(it) === "instagram" || plat(it) === "facebook") && META_DENIED.test(e.message || "")) e.fatal = true;
      if (e.wait) it.tries = Math.max(0, it.tries - 1);   // still processing is not a failed try
      const retry = !e.fatal && (e.status === 429 || e.status >= 500 || e.status === undefined) && it.tries < MAX_TRIES;
      it.error = clean(e.message, 300);
      if (retry) { it.status = "scheduled"; it.retryAt = now.toISOString(); sum.waiting++; }   // tries again on the next run
      else { it.status = "failed"; sum.failed++; }
      await store.setJSON(`xq:${it.id}`, it);
      if (e.fatal) failAuth = e;
      // A login problem is emailed once a day per network, not once per post (Dec 19-21 sent one email per clip).
      let mail = !retry;
      if (mail && e.fatal) {
        const k = `xq-authmail:${plat(it)}`, last = await store.get(k, { type: "json" }).catch(() => null);
        if (last && now - Date.parse(last.at) < DAY_MS) mail = false; else await store.setJSON(k, { at: now.toISOString() });
      }
      if (mail) await notify(`${PLAT[plat(it)]} post failed: ${it.label || it.id}`, `${it.error}\n\nPost: ${it.text}\n\nEverything else in the queue keeps its time. ${e.fatal ? "Reconnect at https://takekash.com/post and the waiting posts will go out on the next 5-minute check (anything over 36 hours late is skipped)." : ""}`).catch(() => {});
    }
  }
  await store.setJSON("xq-status", { lastRun: now.toISOString(), ...sum });
  return sum;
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

module.exports = { PLAT, MAX, LIMIT, weight, threadsWeight, _settle: (ms) => { SETTLE_MS = ms; }, check, seed, list, add, edit, loadAuth, saveAuth, authStatus, runDue };
