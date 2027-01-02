// /api/social/* — post a TakeKash clip to YouTube, Instagram, Facebook Pages, X, LinkedIn and Threads (lib/platforms.cjs).
// Tokens live in server memory with the owner's session (lib/tiktok.cjs). Only the owner's login can post.
// Each network can hold several accounts (lib/accounts.cjs); one is in use at a time.
import fs from "fs"; import path from "path"; import { createRequire } from "module";
const req = createRequire(import.meta.url);
const T = req("../../lib/tiktok.cjs"), X = req("../../lib/platforms.cjs"), Q = req("../../lib/xqueue.cjs"), A = req("../../lib/accounts.cjs");
import { getStore } from "@netlify/blobs";
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const env = () => ({ ...process.env, TIKTOK_CLIENT_KEY: process.env.TIKTOK_CLIENT_KEY || "awmxxmojgt8r931f" });
const back = (q) => new Response(null, { status: 302, headers: { location: `/post/${q}`, "cache-control": "no-store" } });
const clipOf = (name) => path.join(T.clipDir(), name);

function clipList() {
  try { return fs.readdirSync(T.clipDir()).filter((n) => n.endsWith(".mp4")).map((n) => ({ name: n, mtime: fs.statSync(clipOf(n)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime).slice(0, 60).map((c) => ({ name: c.name, url: `https://takekash.com/clips/${c.name}`, seconds: T.mp4Duration(clipOf(c.name)) })); }
  catch { return []; }
}
async function freshToken(id, s, pid) {
  const a = s.accounts[pid];
  const next = await X.refreshIfNeeded(fetch, env(), pid, a);
  if (next !== a) { s.accounts[pid] = next; T.put(id, s); }
  return next;
}

export default async (request) => {
  const url = new URL(request.url), p = url.pathname.replace(/\/$/, ""), id = T.cookieId(request), s0 = T.session(id) || {};
  const s = { accounts: {}, saved: {}, pending: {}, ...s0 };
  try {
    if (p === "/api/social/login") {
      const pid = url.searchParams.get("p") || "";
      if (pid === "tiktok") return new Response(null, { status: 302, headers: { location: "/api/tiktok/login" } });
      if (!X.P[pid]) return json({ error: "Unknown platform" }, 404);
      if (!X.configured(pid, env())) return json({ error: `${X.P[pid].name} posting is not switched on yet` }, 503);
      const sid = id || T.newId(), pk = X.pkce(), state = `tkweb.${pid}.${T.newId()}`;
      const pending = Object.fromEntries(Object.entries(s.pending).filter(([, v]) => Date.now() - v.at < 15 * 60e3));
      pending[state] = { verifier: pk.verifier, at: Date.now() };
      T.put(sid, { ...s, pending });
      return new Response(null, { status: 302, headers: { location: X.P[pid].authUrl(env(), state, pk), "set-cookie": T.cookie(sid), "cache-control": "no-store" } });
    }

    if (p === "/api/social/callback") {
      const state = url.searchParams.get("state") || "", pid = state.split(".")[1];
      const pend = s.pending[state];
      const pending = { ...s.pending }; delete pending[state];
      if (!pend || !X.P[pid]) return back("?error=expired");
      if (url.searchParams.get("error")) return back("?error=denied");
      const tokens = await X.P[pid].exchange(fetch, env(), url.searchParams.get("code"), { verifier: pend.verifier, challenge: undefined });
      const { others = [], ...who } = await X.P[pid].account(fetch, tokens.access_token);   // Meta can return several at once
      let next = { ...s, pending }, used = false;
      for (const w of [who, ...others]) { const r = A.add(next, pid, { ...tokens, ...w }); next = r.s; used ||= r.used; }
      T.put(id, next);
      let queueKept = null;
      if (used && Q.PLAT[pid] && s.owner) {   // the unattended queue uses this copy; a different account already there stays until the owner switches
        const st = getStore("social"), acct = next.accounts[pid];
        const queued = await Q.loadAuth(st, env(), pid);
        if (queued && queued.id !== acct.id) queueKept = queued.label || null;
        else await Q.saveAuth(st, env(), acct, pid).then(() => Q.release(st, pid)).catch((e) => console.error(pid, "queue login not saved:", e.message));
      }
      const missing = await X.missingPerms(fetch, pid, tokens.access_token);
      return back(`?connected=${pid}${used ? "" : "&added=1"}${queueKept ? "&kept=1" : ""}${missing.length ? `&missing=${missing.join(",")}` : ""}`);
    }

    if (p === "/api/social/use" && request.method === "POST") {   // switch which saved account this network posts with
      const pid = url.searchParams.get("p") || "", want = url.searchParams.get("a") || "";
      if (!X.P[pid] || !id) return json({ errors: ["Unknown account"] }, 404);
      const st = getStore("social"), queued = s.owner && Q.PLAT[pid] ? await Q.loadAuth(st, env(), pid) : null;
      // The queue may have renewed a login since this browser saved it (X replaces the refresh token each time).
      const newest = (a) => (a && queued && queued.id === a.id && (queued.expires_at || 0) > (a.expires_at || 0) ? { ...a, ...queued } : a);
      const synced = { ...s, accounts: { ...s.accounts, ...(s.accounts[pid] ? { [pid]: newest(s.accounts[pid]) } : {}) }, saved: { ...s.saved, [pid]: Object.fromEntries(Object.entries(s.saved[pid] || {}).map(([k, a]) => [k, newest(a)])) } };
      const next = A.use(synced, pid, want);
      if (!next) return json({ errors: ["That account isn't connected in this browser"] }, 404);
      T.put(id, next);
      if (s.owner && Q.PLAT[pid]) {
        try { await Q.saveAuth(st, env(), await freshToken(id, next, pid), pid); await Q.release(st, pid); }
        catch (e) { console.error(pid, "queue login not saved:", e.message); return json({ errors: [`Switched here, but auto-posts did not: ${e.message}`] }, 502); }
      }
      return json({ ok: true });
    }

    if (p === "/api/social/disconnect") {
      const pid = url.searchParams.get("p") || "";
      const r = A.remove(s, pid, url.searchParams.get("a") || "");
      if (id) T.put(id, r.s);
      if (r.removed && r.promoted && s.owner && Q.PLAT[pid]) {   // auto-posts follow to the account that took its place
        const st = getStore("social");
        if ((await Q.loadAuth(st, env(), pid))?.id === r.removed.id) await Q.saveAuth(st, env(), r.promoted, pid).catch((e) => console.error(pid, "queue login not saved:", e.message));
      }
      return json({ ok: true });
    }

    if (p === "/api/social/status") {
      // Every login the owner's browser holds is also kept for unattended posting, without pressing anything.
      if (s.owner) for (const pid of Object.keys(Q.PLAT)) {
        if (!s.accounts[pid]) continue;
        try { const st = getStore("social"); if (!(await Q.authStatus(st, env(), pid)).connected) { await Q.saveAuth(st, env(), await freshToken(id, s, pid), pid); await Q.release(st, pid); } }
        catch (e) { console.error(pid, "queue login not saved:", e.message); }
      }
      const platforms = await Promise.all(X.ids().map(async (pid) => {
        const queued = s.owner && Q.PLAT[pid] ? await Q.loadAuth(getStore("social"), env(), pid).catch(() => null) : null;
        return { id: pid, name: X.P[pid].name, configured: X.configured(pid, env()), connected: !!s.accounts[pid], label: s.accounts[pid]?.label || null,
          accounts: A.list(s, pid).map((a) => ({ ...a, auto: !!queued && String(queued.id) === a.id })), autoLabel: queued?.label || null };
      }));
      const tiktokAccounts = s.tokens?.open_id ? [{ id: s.tokens.open_id, label: s.ttLabel || (s.creator?.creator_username ? "@" + s.creator.creator_username : "TikTok account"), active: true },
        ...Object.values(s.ttSaved || {}).map((a) => ({ id: a.tokens.open_id, label: a.label, active: false }))].sort((a, b) => a.label.localeCompare(b.label)) : [];
      return json({ owner: !!s.owner, platforms, tiktokAccounts, clips: s.owner ? clipList() : [] });
    }

    if (p === "/api/social/queue-link" && request.method === "POST") {   // owner only: copy this browser's connected X/Threads/LinkedIn/Facebook/Instagram logins into the unattended queue
      if (!s.owner) return json({ errors: ["Owner only"] }, 403);
      const done = [], skipped = [];
      for (const pid of Object.keys(Q.PLAT)) {
        if (!s.accounts[pid]) { skipped.push(pid); continue; }
        try { await Q.saveAuth(getStore("social"), env(), await freshToken(id, s, pid), pid); await Q.release(getStore("social"), pid); done.push(pid); } catch (e) { skipped.push(`${pid}: ${e.message}`); }
      }
      return json({ ok: true, linked: done, skipped });
    }

    if (p === "/api/social/xqueue") {
      if (!s.owner) return json({ errors: ["Owner only"] }, 403);
      const st = getStore("social");
      return json({ auth: await Q.authStatus(st, env()), auths: Object.fromEntries(await Promise.all(Object.keys(Q.PLAT).map(async (k) => [k, await Q.authStatus(st, env(), k)]))), status: await st.get("xq-status", { type: "json" }), holds: await Q.loadHolds(st), posts: (await Q.list(st)).map(({ id, platform, label, at, status, error, url, tries }) => ({ id, platform, label, at, status, error, url, tries })) });
    }

    if (p === "/api/social/meta-check") {   // owner only: why is Meta refusing the queue's login? posts nothing
      if (!s.owner) return json({ errors: ["Owner only"] }, 403);
      const st = getStore("social"), out = {};
      for (const pid of ["instagram", "facebook"]) { const c = await X.metaCheck(fetch, env(), pid, await Q.loadAuth(st, env(), pid)); out[pid] = { ...c, why: X.metaWhy(pid, c) }; }
      return json(out);
    }

    if (p === "/api/social/post" && request.method === "POST") {
      if (!s.owner) return json({ errors: ["Only the TakeKash owner account can post clips"] }, 403);
      const b = await request.json().catch(() => ({}));
      const name = T.clipName(b.clip), file = name && clipOf(name);
      if (!file || !fs.existsSync(file)) return json({ errors: ["Pick a clip to post"] }, 400);
      const wanted = (Array.isArray(b.platforms) ? b.platforms : []).filter((x) => X.P[x]);
      if (!wanted.length) return json({ errors: ["Pick at least one platform"] }, 400);
      if (wanted.includes("tiktok")) return json({ errors: ["TikTok posts go through takekash.com/tiktok, which has TikTok's privacy and consent controls"] }, 400);
      const title = String(b.title || "").trim(), text = String(b.text || title);
      const errs = wanted.flatMap((pid) => {
        const e = X.validate(pid, { title, text, privacy: b.privacy || "public" });
        if (!s.accounts[pid]) e.push(`${X.P[pid].name} isn't connected`);
        return e;
      });
      if (!title) errs.push("Add a title");
      if (errs.length) return json({ errors: errs }, 400);
      if (s.busy) return json({ errors: ["A post is already uploading. Wait for it to finish."] }, 429);
      s.busy = true; T.put(id, s);
      const results = [];
      try {
        const clipUrl = `https://takekash.com/clips/${name}`;
        for (const pid of wanted) {
          try {
            const acct = await freshToken(id, s, pid);
            const out = await X.P[pid].post(fetch, acct, file, { title, text, privacy: b.privacy || "public" }, clipUrl);
            results.push({ platform: pid, ok: true, ...out });
          } catch (e) { console.error("social", pid, e.message); results.push({ platform: pid, ok: false, error: e.message }); }
        }
      } finally { s.busy = false; T.put(id, s); }
      return json({ results });
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error("social", p, e.message);
    if (p === "/api/social/callback") return back("?error=login");
    return json({ errors: [e.message || "Request failed"] }, 502);
  }
};
export const config = { path: ["/api/social/login", "/api/social/callback", "/api/social/disconnect", "/api/social/use", "/api/social/status", "/api/social/xqueue", "/api/social/queue-link", "/api/social/post", "/api/social/meta-check"] };
