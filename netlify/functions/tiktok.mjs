// /api/tiktok/* — Post to TikTok from takekash.com (Login Kit + Direct Post). See lib/tiktok.cjs.
// Any creator posts their own uploaded video to their own account (lib/ttupload.cjs); TakeKash's own clips stay owner-only.
import fs from "fs"; import path from "path"; import { createRequire } from "module";
import { getStore } from "@netlify/blobs";
const req2 = createRequire(import.meta.url), T = req2("../../lib/tiktok.cjs"), TT = req2("../../lib/ttdrafts.cjs"), PB = req2("../../lib/playbook.cjs"), U = req2("../../lib/ttupload.cjs");
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const env = () => ({ ...process.env, TIKTOK_CLIENT_KEY: process.env.TIKTOK_CLIENT_KEY || "awmxxmojgt8r931f" });
const configured = () => !!process.env.TIKTOK_CLIENT_SECRET;
const CHOOSE_AGAIN = "Choose your video again: uploads are only kept for an hour.";

async function liveToken(s) {
  if (s.tokens.expires_at > Date.now()) return s.tokens.access_token;
  s.tokens = await T.refresh(fetch, env(), s.tokens.refresh_token); T.save(); return s.tokens.access_token;
}
function clips() {
  try { return fs.readdirSync(T.clipDir()).filter((n) => n.endsWith(".mp4")).map((n) => ({ name: n, mtime: fs.statSync(path.join(T.clipDir(), n)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime).slice(0, 60).map((c) => ({ name: c.name, url: `https://takekash.com/clips/${c.name}`, seconds: T.mp4Duration(path.join(T.clipDir(), c.name)) })); }
  catch { return []; }
}

export default async (req) => {
  const url = new URL(req.url), p = url.pathname.replace(/\/$/, ""), id = T.cookieId(req), s = T.session(id);
  try {
    if (p === "/api/tiktok/login") {
      if (!configured()) return json({ error: "TikTok posting is not switched on yet" }, 503);
      const sid = id || T.newId(), state = T.STATE_PREFIX + T.newId();
      T.put(sid, { ...(s || {}), state });
      return new Response(null, { status: 302, headers: { location: T.authorizeUrl(env().TIKTOK_CLIENT_KEY, state), "set-cookie": T.cookie(sid), "cache-control": "no-store" } });
    }
    if (p === "/api/tiktok/callback") {
      const back = (q) => new Response(null, { status: 302, headers: { location: `/post/${q}`, "cache-control": "no-store" } });  // TikTok lives on the one posting page
      if (!s || !s.state || url.searchParams.get("state") !== s.state) return back("?error=expired");
      if (url.searchParams.get("error")) return back("?error=denied");
      const tokens = await T.exchangeCode(fetch, env(), url.searchParams.get("code"));
      if (!String(tokens.scope || "").includes("video.publish")) return back("?error=scope");
      const creator = await T.creatorInfo(fetch, tokens.access_token);
      const label = "@" + (creator.creator_username || "");
      // A second account is saved beside the one in use; /api/tiktok/use switches between them.
      if (s.tokens?.open_id && tokens.open_id && s.tokens.open_id !== tokens.open_id) {
        T.put(id, { ...s, state: null, owner: !!s.owner || T.isOwner(creator.creator_username), ttSaved: { ...s.ttSaved, [tokens.open_id]: { tokens, label } } });
        return back("?connected=tiktok&added=1");
      }
      const ttSaved = { ...s.ttSaved }; delete ttSaved[tokens.open_id];
      T.put(id, { ...s, state: null, tokens, ttLabel: label, ttSaved, owner: (!!s.owner && Object.keys(ttSaved).length > 0) || T.isOwner(creator.creator_username) }); return back("");
    }
    if (p === "/api/tiktok/use" && req.method === "POST") {
      const next = s?.ttSaved?.[url.searchParams.get("a") || ""];
      if (!s?.tokens || !next) return json({ errors: ["That account isn't connected in this browser"] }, 404);
      const ttSaved = { ...s.ttSaved }; delete ttSaved[next.tokens.open_id];
      ttSaved[s.tokens.open_id] = { tokens: s.tokens, label: s.ttLabel || (s.creator?.creator_username ? "@" + s.creator.creator_username : "TikTok account") };
      T.put(id, { ...s, tokens: next.tokens, ttLabel: next.label, ttSaved, creator: null });
      return json({ ok: true });
    }
    if (p === "/api/tiktok/logout") {
      // Creators: revoke on TikTok too. The owner's grant is shared with unattended drafts, so only this login is dropped.
      const which = url.searchParams.get("a") || s?.tokens?.open_id, other = which && which !== s?.tokens?.open_id;
      const going = other ? s?.ttSaved?.[which]?.tokens : s?.tokens;
      if (other && !going) return json({ errors: ["That account isn't connected in this browser"] }, 404);
      if (going && !s.owner) await T.revoke(fetch, env(), going.access_token).catch(() => false);
      // Other saved accounts stay signed in: drop only this one.
      const [promoted, ...rest] = Object.entries(s?.ttSaved || {}).filter(([k]) => k !== which).map(([, a]) => a);
      if (s?.tokens && (other || promoted)) {
        const keep = (list) => Object.fromEntries(list.map((a) => [a.tokens.open_id, a]));
        const next = other ? { ...s, ttSaved: keep([promoted, ...rest].filter(Boolean)) } : { ...s, tokens: promoted.tokens, ttLabel: promoted.label, ttSaved: keep(rest), creator: null };
        // Owner rights last only while one of TakeKash's own accounts is still connected.
        next.owner = !!s.owner && [next.ttLabel, ...Object.values(next.ttSaved).map((a) => a.label)].some((l) => !l || T.isOwner(l.replace(/^@/, "")));
        T.put(id, next);
        return json({ ok: true });
      }
      if (id) { U.dropSession(id); T.drop(id); }
      return json({ ok: true }, 200, { "set-cookie": T.cookie("x".repeat(24), 0) });
    }
    if (!s || !s.tokens) return json({ connected: false, configured: configured() }, p === "/api/tiktok/me" ? 200 : 401);
    const token = await liveToken(s);

    if (p === "/api/tiktok/me") {  // (owner flag set at login)   // fresh creator info every time the posting page renders (guideline)
      const c = await T.creatorInfo(fetch, token); s.creator = c;
      return json({ connected: true, creator: c, owner: T.isOwner(c.creator_username), drafts: T.hasScope(s.tokens, "video.upload"), clips: T.isOwner(c.creator_username) ? clips() : [], maxUploadMb: U.MAX / 1048576 });
    }
    if (p === "/api/tiktok/clip") {
      if (!s.owner) return json({ error: "Owner only" }, 403);
      const name = T.clipName(url.searchParams.get("u")), file = name && path.join(T.clipDir(), name);
      if (!file || !fs.existsSync(file)) return json({ error: "That clip link wasn't found. Clip links last 21 days." }, 404);
      return json({ name, url: `https://takekash.com/clips/${name}`, seconds: T.mp4Duration(file) });
    }
    if (p === "/api/tiktok/post" && req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const up = body.upload ? U.get(id, body.upload) : null;
      if (body.upload && !up) return json({ errors: [CHOOSE_AGAIN], code: "upload_gone" }, 400);
      if (!up && !s.owner) return json({ errors: ["Choose a video from your device"] }, 403);
      const name = up ? null : T.clipName(body.clip), file = up ? up.file : name && path.join(T.clipDir(), name);
      if (!file || !fs.existsSync(file)) return json({ errors: ["Pick a clip to post"] }, 400);
      const creator = await T.creatorInfo(fetch, token), errors = T.validatePost(body, creator, T.mp4Duration(file));
      if (errors.length) return json({ errors }, 400);
      if (s.busy) return json({ errors: ["A post is already uploading. Wait for it to finish."] }, 429);
      s.busy = true;
      try {   // an uploaded video is never pulled by URL: it has no URL
        const publish_id = up ? await T.directPost(fetch, token, file, body, {}, up.type) : await T.directPost(fetch, token, file, body);
        if (up) U.drop(body.upload);
        return json({ publish_id, source: !up && T.pullEnabled() ? "PULL_FROM_URL" : "FILE_UPLOAD" });
      } finally { s.busy = false; }
    }
    if (p === "/api/tiktok/drafts") {
      if (!s.owner) return json({ errors: ["Owner only"] }, 403);
      return json({ on: TT.ready(), ...(await TT.summary(getStore("social"))) });
    }
    if (p === "/api/tiktok/draft" && req.method === "POST") {   // send one video to the creator's TikTok inbox as a draft
      if (!T.hasScope(s.tokens, "video.upload")) return json({ errors: ["Press Disconnect on TikTok, then Connect again, to turn on drafts."] }, 409);
      const body = await req.json().catch(() => ({}));
      if (body.upload) {   // the creator's own upload
        const up = U.get(id, body.upload);
        if (!up) return json({ errors: [CHOOSE_AGAIN], code: "upload_gone" }, 400);
        if (s.busy) return json({ errors: ["A post is already uploading. Wait for it to finish."] }, 429);
        s.busy = true; try { const publish_id = await T.inboxUpload(fetch, token, up.file, {}, up.type); U.drop(body.upload); return json({ publish_id }); } finally { s.busy = false; }
      }
      if (!s.owner) return json({ errors: ["Choose a video from your device"] }, 403);
      const name = T.clipName(body.clip), file = name && path.join(T.clipDir(), name);
      if (!file || !fs.existsSync(file)) return json({ errors: ["Pick a clip to send"] }, 400);
      const title = String(body.title || "").trim().slice(0, 200) || name.replace(/\.mp4$/i, "").replace(/[._-]+/g, " ");
      const caption = String(body.caption || "").trim().slice(0, 2200) || PB.compose("tiktok", { key: name, title, file: name }, await PB.load(getStore("social"))).text;
      if (s.busy) return json({ errors: ["A post is already uploading. Wait for it to finish."] }, 429);
      s.busy = true; try { return json({ publish_id: await TT.sendNow(getStore("social"), s, { url: `https://takekash.com/clips/${name}`, title, caption }), caption }); } finally { s.busy = false; }
    }
    if (p === "/api/tiktok/status") {
      const d = await T.status(fetch, token, String(url.searchParams.get("id") || "").slice(0, 100));
      return json({ status: d.status, fail_reason: d.fail_reason || null, post_ids: d.publicaly_available_post_id || [] });
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error("tiktok", p, e.code || "", e.message);
    if (p === "/api/tiktok/callback") return new Response(null, { status: 302, headers: { location: "/post/?error=login", "cache-control": "no-store" } });
    const msg = e.code === "spam_risk_too_many_pending_share" ? "TikTok already holds 5 unfinished drafts from the last 24 hours. Post or delete one in the app, then try again." : e.message || "TikTok request failed";
    return json({ errors: [msg], code: e.code || null }, 502);
  }
};
export const config = { path: ["/api/tiktok/login", "/api/tiktok/callback", "/api/tiktok/logout", "/api/tiktok/use", "/api/tiktok/me", "/api/tiktok/clip", "/api/tiktok/post", "/api/tiktok/status", "/api/tiktok/draft", "/api/tiktok/drafts"] };
