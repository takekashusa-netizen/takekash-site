// /api/tiktok/* — Post to TikTok from takekash.com (Login Kit + Direct Post). See lib/tiktok.cjs.
import fs from "fs"; import path from "path"; import { createRequire } from "module";
const T = createRequire(import.meta.url)("../../lib/tiktok.cjs");
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const env = () => ({ ...process.env, TIKTOK_CLIENT_KEY: process.env.TIKTOK_CLIENT_KEY || "awmxxmojgt8r931f" });
const configured = () => !!process.env.TIKTOK_CLIENT_SECRET;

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
      T.put(id, { ...s, state: null, tokens, owner: T.isOwner(creator.creator_username) }); return back("");
    }
    if (p === "/api/tiktok/logout") { if (id) T.drop(id); return json({ ok: true }, 200, { "set-cookie": T.cookie("x".repeat(24), 0) }); }
    if (!s || !s.tokens) return json({ connected: false, configured: configured() }, p === "/api/tiktok/me" ? 200 : 401);
    const token = await liveToken(s);

    if (p === "/api/tiktok/me") {  // (owner flag set at login)   // fresh creator info every time the posting page renders (guideline)
      const c = await T.creatorInfo(fetch, token); s.creator = c;
      return json({ connected: true, creator: c, owner: T.isOwner(c.creator_username), clips: T.isOwner(c.creator_username) ? clips() : [] });
    }
    if (p === "/api/tiktok/clip") {
      const name = T.clipName(url.searchParams.get("u")), file = name && path.join(T.clipDir(), name);
      if (!file || !fs.existsSync(file)) return json({ error: "That clip link wasn't found. Clip links last 21 days." }, 404);
      return json({ name, url: `https://takekash.com/clips/${name}`, seconds: T.mp4Duration(file) });
    }
    if (p === "/api/tiktok/post" && req.method === "POST") {
      const body = await req.json().catch(() => ({})), name = T.clipName(body.clip), file = name && path.join(T.clipDir(), name);
      if (!file || !fs.existsSync(file)) return json({ errors: ["Pick a clip to post"] }, 400);
      const creator = await T.creatorInfo(fetch, token), errors = T.validatePost(body, creator, T.mp4Duration(file));
      if (errors.length) return json({ errors }, 400);
      if (s.busy) return json({ errors: ["A post is already uploading. Wait for it to finish."] }, 429);
      s.busy = true; try { return json({ publish_id: await T.directPost(fetch, token, file, body), source: T.pullEnabled() ? "PULL_FROM_URL" : "FILE_UPLOAD" }); } finally { s.busy = false; }
    }
    if (p === "/api/tiktok/status") {
      const d = await T.status(fetch, token, String(url.searchParams.get("id") || "").slice(0, 100));
      return json({ status: d.status, fail_reason: d.fail_reason || null, post_ids: d.publicaly_available_post_id || [] });
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error("tiktok", p, e.code || "", e.message);
    if (p === "/api/tiktok/callback") return new Response(null, { status: 302, headers: { location: "/post/?error=login", "cache-control": "no-store" } });
    return json({ errors: [e.message || "TikTok request failed"], code: e.code || null }, 502);
  }
};
export const config = { path: ["/api/tiktok/login", "/api/tiktok/callback", "/api/tiktok/logout", "/api/tiktok/me", "/api/tiktok/clip", "/api/tiktok/post", "/api/tiktok/status"] };
