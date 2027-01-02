// Posting from takekash.com/post to YouTube, Instagram (Reels), Facebook Pages, X, LinkedIn and Threads.
// TikTok keeps its own page (lib/tiktok.cjs) because its rules need its own privacy, disclosure and consent controls.
// Each network needs its own developer app; a network stays hidden until its keys are set in Railway.
const crypto = require("crypto");
const fs = require("fs");
const T = require("./tiktok.cjs");

const GRAPH = "https://graph.facebook.com/v21.0";
const LI_VERSION = "202611";   // LinkedIn retires each monthly version after about a year; 202601 ends Jan 15, 2027
const THREADS = "https://graph.threads.com";
const pkce = () => { const verifier = crypto.randomBytes(32).toString("base64url"); return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(f, url, opts = {}) {
  const r = await f(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || j.error_description || j.error?.error_user_msg || j.detail || j.title || j.message || (typeof j.error === "string" ? j.error : "") || `Request failed (${r.status})`;
    const e = new Error(msg); e.status = r.status; throw e;
  }
  return { j, r };
}
const form = (o) => new URLSearchParams(o);
const tokenOut = (j) => ({ access_token: j.access_token, refresh_token: j.refresh_token || null, expires_at: Date.now() + (j.expires_in || 0) * 1000 - 60e3 });
const bearer = (t) => ({ authorization: `Bearer ${t}` });

// Meta: swap the login code for a short token, then a 60-day token (Pages and Instagram use it).
const metaExchange = async (f, env, code) => {
  const { j } = await call(f, `${GRAPH}/oauth/access_token?${form({ client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, redirect_uri: T.REDIRECT, code })}`);
  const { j: long } = await call(f, `${GRAPH}/oauth/access_token?${form({ grant_type: "fb_exchange_token", client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, fb_exchange_token: j.access_token })}`);
  return { access_token: long.access_token, refresh_token: null, expires_at: Date.now() + (long.expires_in || 5184000) * 1000 - 60e3 };
};
const P = {
  youtube: {
    name: "YouTube", keys: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"], titleMax: 100, textMax: 5000,
    scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
    authUrl: (env, state, pk) => `https://accounts.google.com/o/oauth2/v2/auth?${form({ client_id: env.YOUTUBE_CLIENT_ID, redirect_uri: T.REDIRECT, response_type: "code", scope: P.youtube.scope, state, access_type: "offline", prompt: "consent select_account", code_challenge: pk.challenge, code_challenge_method: "S256" })}`,
    exchange: async (f, env, code, pk) => { const { j } = await call(f, "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, code, grant_type: "authorization_code", redirect_uri: T.REDIRECT, code_verifier: pk.verifier }) }); return tokenOut(j); },
    refresh: async (f, env, rt) => { const { j } = await call(f, "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: rt }) }); return { ...tokenOut(j), refresh_token: rt }; },
    account: async (f, t) => { const { j } = await call(f, "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: bearer(t) }); const c = j.items?.[0]; if (!c) throw new Error("No YouTube channel on this Google account"); return { id: c.id, label: c.snippet.title }; },
    post: async (f, a, file, b) => {
      const size = fs.statSync(file).size;
      const init = await call(f, "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", { method: "POST", headers: { ...bearer(a.access_token), "content-type": "application/json; charset=UTF-8", "x-upload-content-type": "video/mp4", "x-upload-content-length": String(size) }, body: JSON.stringify({ snippet: { title: b.title, description: b.text || "", categoryId: "20", ...(b.tags?.length ? { tags: b.tags } : {}) }, status: { privacyStatus: b.privacy, selfDeclaredMadeForKids: false } }) });
      const loc = init.r.headers.get("location"); if (!loc) throw new Error("YouTube did not return an upload address");
      const put = await f(loc, { method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(size) }, body: await fs.openAsBlob(file, { type: "video/mp4" }) });   // read from disk as it uploads, not held in memory
      const v = await put.json().catch(() => ({})); if (!put.ok) throw new Error(v.error?.message || `YouTube upload failed (${put.status})`);
      // Custom thumbnail. Needs a verified channel; a refusal never fails the post.
      if (b.thumb) await f(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${v.id}&uploadType=media`, { method: "POST", headers: { ...bearer(a.access_token), "content-type": "image/jpeg" }, body: fs.readFileSync(b.thumb) }).then((r) => { if (!r.ok) console.error("youtube thumbnail refused", r.status); }).catch((e) => console.error("youtube thumbnail", e.message));
      return { id: v.id, url: `https://www.youtube.com/watch?v=${v.id}` };
    },
  },

  instagram: {
    name: "Instagram", keys: ["META_APP_ID", "META_APP_SECRET"], titleMax: 2200, textMax: 2200,
    scope: "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement",
    authUrl: (env, state) => `https://www.facebook.com/v21.0/dialog/oauth?${form({ client_id: env.META_APP_ID, redirect_uri: T.REDIRECT, state, scope: P.instagram.scope, response_type: "code" })}`,
    exchange: metaExchange,
    account: async (f, t) => {
      const { j } = await call(f, `${GRAPH}/me/accounts?${form({ fields: "id,name,access_token,instagram_business_account{id,username}" })}`, { headers: bearer(t) });
      const all = (j.data || []).filter((p) => p.instagram_business_account).map((p) => ({ id: p.instagram_business_account.id, label: "@" + p.instagram_business_account.username, pageToken: p.access_token }));
      if (!all.length) throw new Error("No Instagram business account linked to a Facebook Page on this login");
      return { ...all[0], ...(all.length > 1 ? { others: all.slice(1) } : {}) };
    },
    post: async (f, a, file, b, clipUrl) => {
      const tok = a.pageToken || a.access_token;
      const c = await call(f, `${GRAPH}/${a.id}/media`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ media_type: "REELS", video_url: clipUrl, caption: b.text || b.title, ...(b.coverUrl ? { cover_url: b.coverUrl } : {}), access_token: tok }) });
      for (let i = 0; i < 60; i++) {
        const s = await call(f, `${GRAPH}/${c.j.id}?${form({ fields: "status_code", access_token: tok })}`);
        if (s.j.status_code === "FINISHED") break;
        if (s.j.status_code === "ERROR" || s.j.status_code === "EXPIRED") throw new Error(`Instagram could not process the video (${s.j.status_code})`);
        if (i === 59) throw new Error("Instagram is still processing the video. Check the Instagram app.");
        await sleep(3000);
      }
      const pub = await call(f, `${GRAPH}/${a.id}/media_publish`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ creation_id: c.j.id, access_token: tok }) });
      return { id: pub.j.id };
    },
  },

  facebook: {
    name: "Facebook Page", keys: ["META_APP_ID", "META_APP_SECRET"], titleMax: 255, textMax: 5000,
    scope: "pages_show_list,pages_manage_posts,pages_read_engagement",
    authUrl: (env, state) => `https://www.facebook.com/v21.0/dialog/oauth?${form({ client_id: env.META_APP_ID, redirect_uri: T.REDIRECT, state, scope: P.facebook.scope, response_type: "code" })}`,
    exchange: metaExchange,
    account: async (f, t) => {
      const { j } = await call(f, `${GRAPH}/me/accounts?${form({ fields: "id,name,access_token" })}`, { headers: bearer(t) });
      const all = (j.data || []).map((p) => ({ id: p.id, label: p.name, pageToken: p.access_token }));
      if (!all.length) throw new Error("No Facebook Page on this login");
      return { ...all[0], ...(all.length > 1 ? { others: all.slice(1) } : {}) };
    },
    post: async (f, a, file, b, clipUrl) => {
      // Meta fetches the file from its public link, so nothing big moves through this server.
      // The Page's own token: the personal login is refused with "(#100) No permission to publish the video".
      const { j } = await call(f, `https://graph-video.facebook.com/v21.0/${a.id}/videos`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ file_url: clipUrl, title: b.title, description: b.text || b.title, access_token: a.pageToken || a.access_token }) });
      if (b.thumb) {   // set after publishing, so a refused thumbnail can never cause a second upload
        const fd = new FormData(); fd.append("is_preferred", "true"); fd.append("access_token", a.pageToken || a.access_token); fd.append("source", new Blob([fs.readFileSync(b.thumb)], { type: "image/jpeg" }), "thumb.jpg");
        await f(`${GRAPH}/${j.id}/thumbnails`, { method: "POST", body: fd }).then((r) => { if (!r.ok) console.error("facebook thumbnail refused", r.status); }).catch((e) => console.error("facebook thumbnail", e.message));
      }
      return { id: j.id, url: `https://www.facebook.com/${a.id}/videos/${j.id}` };
    },
  },

  x: {
    name: "X", keys: ["X_CLIENT_ID", "X_CLIENT_SECRET"], titleMax: 280, textMax: 280,
    scope: "tweet.read tweet.write users.read media.write offline.access",
    authUrl: (env, state, pk) => `https://x.com/i/oauth2/authorize?${form({ response_type: "code", client_id: env.X_CLIENT_ID, redirect_uri: T.REDIRECT, scope: P.x.scope, state, code_challenge: pk.challenge, code_challenge_method: "S256" })}`,
    exchange: async (f, env, code, pk) => { const { j } = await call(f, "https://api.x.com/2/oauth2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64") }, body: form({ code, grant_type: "authorization_code", client_id: env.X_CLIENT_ID, redirect_uri: T.REDIRECT, code_verifier: pk.verifier }) }); return tokenOut(j); },
    refresh: async (f, env, rt) => { const { j } = await call(f, "https://api.x.com/2/oauth2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64") }, body: form({ grant_type: "refresh_token", refresh_token: rt }) }); return { ...tokenOut(j), refresh_token: j.refresh_token || rt }; },
    account: async (f, t) => { const { j } = await call(f, "https://api.x.com/2/users/me", { headers: bearer(t) }); return { id: j.data.id, label: "@" + j.data.username }; },
    post: async (f, a, file, b) => {
      const size = fs.statSync(file).size, base = "https://api.x.com/2/media/upload";
      const init = await call(f, `${base}/initialize`, { method: "POST", headers: { ...bearer(a.access_token), "content-type": "application/json" }, body: JSON.stringify({ total_bytes: size, media_type: "video/mp4", media_category: "tweet_video" }) });
      const mediaId = init.j.data.id;
      const CH = 4 * 1024 * 1024, buf = fs.readFileSync(file);
      for (let i = 0, seg = 0; i < size; i += CH, seg++) {
        const fd = new FormData(); fd.append("segment_index", String(seg)); fd.append("media", new Blob([buf.subarray(i, Math.min(size, i + CH))], { type: "video/mp4" }), "clip.mp4");
        await call(f, `${base}/${mediaId}/append`, { method: "POST", headers: bearer(a.access_token), body: fd });
      }
      const fin = await call(f, `${base}/${mediaId}/finalize`, { method: "POST", headers: bearer(a.access_token) });
      let pi = fin.j.data?.processing_info;
      for (let i = 0; pi && pi.state !== "succeeded" && i < 60; i++) {
        if (pi.state === "failed") throw new Error(pi.error?.message || "X could not process the video");
        await sleep((pi.check_after_secs || 3) * 1000);
        pi = (await call(f, `${base}?command=STATUS&media_id=${mediaId}`, { headers: bearer(a.access_token) })).j.data?.processing_info;
      }
      if (pi && pi.state !== "succeeded") throw new Error("X is still processing the video. Try again in a minute.");
      const tw = await call(f, "https://api.x.com/2/tweets", { method: "POST", headers: { ...bearer(a.access_token), "content-type": "application/json" }, body: JSON.stringify({ text: b.text || b.title, media: { media_ids: [mediaId] } }) });
      return { id: tw.j.data.id, url: `https://x.com/i/web/status/${tw.j.data.id}` };
    },
    // Text-only post, used by the unattended queue (lib/xqueue.cjs).
    postText: async (f, a, text) => {
      const tw = await call(f, "https://api.x.com/2/tweets", { method: "POST", headers: { ...bearer(a.access_token), "content-type": "application/json" }, body: JSON.stringify({ text }) });
      return { id: tw.j.data.id, url: `https://x.com/i/web/status/${tw.j.data.id}` };
    },
  },

  linkedin: {
    name: "LinkedIn", keys: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], titleMax: 200, textMax: 3000,
    scope: "openid profile w_member_social",
    authUrl: (env, state) => `https://www.linkedin.com/oauth/v2/authorization?${form({ response_type: "code", client_id: env.LINKEDIN_CLIENT_ID, redirect_uri: T.REDIRECT, state, scope: P.linkedin.scope })}`,
    exchange: async (f, env, code) => { const { j } = await call(f, "https://www.linkedin.com/oauth/v2/accessToken", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ grant_type: "authorization_code", code, redirect_uri: T.REDIRECT, client_id: env.LINKEDIN_CLIENT_ID, client_secret: env.LINKEDIN_CLIENT_SECRET }) }); return tokenOut(j); },
    account: async (f, t) => { const { j } = await call(f, "https://api.linkedin.com/v2/userinfo", { headers: bearer(t) }); return { id: j.sub, label: j.name }; },
    post: async (f, a, file, b) => {
      const size = fs.statSync(file).size, owner = `urn:li:person:${a.id}`;
      const li = { ...bearer(a.access_token), "LinkedIn-Version": LI_VERSION, "X-Restli-Protocol-Version": "2.0.0" };
      const init = await call(f, "https://api.linkedin.com/rest/videos?action=initializeUpload", { method: "POST", headers: { ...li, "content-type": "application/json" }, body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } }) });
      const v = init.j.value, buf = fs.readFileSync(file), partIds = [];
      for (const part of v.uploadInstructions) {
        const up = await f(part.uploadUrl, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: buf.subarray(part.firstByte, part.lastByte + 1) });
        if (!up.ok) throw new Error(`LinkedIn part upload failed (${up.status})`);
        partIds.push(up.headers.get("etag"));
      }
      await call(f, "https://api.linkedin.com/rest/videos?action=finalizeUpload", { method: "POST", headers: { ...li, "content-type": "application/json" }, body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || "", uploadedPartIds: partIds } }) });
      // Publish: the Posts endpoint is not on the Videos page we read, so confirm this body on the first live test.
      const post = await f("https://api.linkedin.com/rest/posts", { method: "POST", headers: { ...li, "content-type": "application/json" }, body: JSON.stringify({ author: owner, commentary: b.text || b.title, visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, content: { media: { id: v.video, title: b.title.slice(0, 200) } }, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false }) });
      if (!post.ok) { const j = await post.json().catch(() => ({})); throw new Error(j.message || `LinkedIn post failed (${post.status})`); }
      return { id: post.headers.get("x-restli-id") || v.video };
    },
    // Text-only post, used by the unattended queue (lib/xqueue.cjs). LinkedIn's "little text" format needs reserved characters escaped.
    postText: async (f, a, text) => {
      const li = { ...bearer(a.access_token), "LinkedIn-Version": LI_VERSION, "X-Restli-Protocol-Version": "2.0.0", "content-type": "application/json" };
      const { r } = await call(f, "https://api.linkedin.com/rest/posts", { method: "POST", headers: li, body: JSON.stringify({ author: `urn:li:person:${a.id}`, commentary: liEscape(text), visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false }) });
      const urn = r.headers?.get?.("x-restli-id") || "";
      return { id: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : "https://www.linkedin.com/feed/" };
    },
  },

  // Threads: its own Meta app ID (Threads use case), not META_APP_ID. Logins last 60 days and can be refreshed once they are a day old.
  threads: {
    name: "Threads", keys: ["THREADS_APP_ID", "THREADS_APP_SECRET"], titleMax: 500, textMax: 500,
    scope: "threads_basic,threads_content_publish",
    authUrl: (env, state) => `https://threads.com/oauth/authorize?${form({ client_id: env.THREADS_APP_ID, redirect_uri: T.REDIRECT, scope: P.threads.scope, response_type: "code", state })}`,
    exchange: async (f, env, code) => {
      const { j } = await call(f, `${THREADS}/oauth/access_token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ client_id: env.THREADS_APP_ID, client_secret: env.THREADS_APP_SECRET, code: String(code || "").replace(/#_$/, ""), grant_type: "authorization_code", redirect_uri: T.REDIRECT }) });
      const { j: long } = await call(f, `${THREADS}/access_token?${form({ grant_type: "th_exchange_token", client_secret: env.THREADS_APP_SECRET, access_token: j.access_token })}`);
      return { access_token: long.access_token, refresh_token: null, issued_at: Date.now(), expires_at: Date.now() + (long.expires_in || 5184000) * 1000 - 60e3 };
    },
    // Threads refreshes the long-lived token itself (no separate refresh token).
    refreshLong: async (f, token) => { const { j } = await call(f, `${THREADS}/refresh_access_token?${form({ grant_type: "th_refresh_token", access_token: token })}`); return { access_token: j.access_token, issued_at: Date.now(), expires_at: Date.now() + (j.expires_in || 5184000) * 1000 - 60e3 }; },
    account: async (f, t) => { const { j } = await call(f, `${THREADS}/v1.0/me?${form({ fields: "id,username", access_token: t })}`); return { id: j.id, label: "@" + j.username }; },
    // Step 1: make a container (Threads fetches a video from its public link). Step 2: publish it once Threads says it is FINISHED.
    container: async (f, a, text, videoUrl) => {
      const body = videoUrl ? { media_type: "VIDEO", video_url: videoUrl, text: text || "" } : { media_type: "TEXT", text };
      const { j } = await call(f, `${THREADS}/v1.0/${a.id}/threads`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ ...body, access_token: a.access_token }) });
      return j.id;
    },
    status: async (f, a, cid) => { const { j } = await call(f, `${THREADS}/v1.0/${cid}?${form({ fields: "status,error_message", access_token: a.access_token })}`); return j; },
    publish: async (f, a, cid) => {
      const { j } = await call(f, `${THREADS}/v1.0/${a.id}/threads_publish`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ creation_id: cid, access_token: a.access_token }) });
      return { id: j.id, url: `https://www.threads.com/${a.label || ""}` };
    },
    post: async (f, a, file, b, clipUrl) => {
      const cid = await P.threads.container(f, a, b.text || b.title, clipUrl);
      for (let i = 0; i < 60; i++) {
        const st = await P.threads.status(f, a, cid);
        if (st.status === "FINISHED") return P.threads.publish(f, a, cid);
        if (st.status === "ERROR" || st.status === "EXPIRED") throw new Error(st.error_message || `Threads could not process the video (${st.status})`);
        await sleep(5000);
      }
      throw new Error("Threads is still processing the video. Try again in a few minutes.");
    },
  },
};
// LinkedIn "little text": these characters must be escaped with a backslash or LinkedIn cuts the post short.
const liEscape = (t) => String(t).replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => "\\" + c);

const configured = (id, env = process.env) => !!P[id] && P[id].keys.every((k) => !!env[k]);
const ids = () => Object.keys(P);
// Checks every network enforces, applied on the server before anything uploads.
function validate(id, b) {
  const p = P[id], errs = [];
  if (!p) return [`Unknown platform ${id}`];
  if ((b.title || "").length > p.titleMax) errs.push(`${p.name}: the title is over ${p.titleMax} characters`);
  if ((b.text || "").length > p.textMax) errs.push(`${p.name}: the text is over ${p.textMax} characters`);
  if (b.privacy !== "public" && id !== "youtube") errs.push(`${p.name} posts are public only`);
  return errs;
}
// "Connected" does not mean allowed to post: Meta can finish a sign-in without granting the posting permission.
const META_NEED = { instagram: ["instagram_basic", "instagram_content_publish", "pages_show_list"], facebook: ["pages_show_list", "pages_manage_posts"] };
async function missingPerms(f, pid, token) {
  if (!META_NEED[pid] || !token) return [];
  try {
    const { j } = await call(f, `${GRAPH}/me/permissions?${form({ access_token: token })}`);
    if (!Array.isArray(j.data)) return [];
    const ok = new Set(j.data.filter((d) => d.status === "granted").map((d) => d.permission));
    return META_NEED[pid].filter((n) => !ok.has(n));
  } catch { return []; }
}

// Meta refuses with "does not exist / missing permissions" even when every permission reads as granted. Ask Meta about
// this exact login: what it granted, which accounts each grant covers, and whether the Instagram account answers.
// Posts nothing and never returns a token.
async function metaCheck(f, env, pid, auth) {
  const out = { connected: !!auth, account: auth?.label || null, granted: [], missing: [], unticked: [], probe: null };
  if (!auth || !META_NEED[pid]) return out;
  try {
    const { j } = await call(f, `${GRAPH}/debug_token?${form({ input_token: auth.access_token, access_token: `${env.META_APP_ID}|${env.META_APP_SECRET}` })}`);
    const d = j.data || {};
    out.valid = !!d.is_valid; out.granted = d.scopes || [];
    out.missing = META_NEED[pid].filter((n) => !out.granted.includes(n));
    out.unticked = (d.granular_scopes || []).filter((g) => pid === "instagram" && /^instagram_/.test(g.scope) && Array.isArray(g.target_ids) && !g.target_ids.includes(String(auth.id))).map((g) => g.scope);
  } catch (e) { out.debugError = e.message; }
  try {
    const path = pid === "instagram" ? `${auth.id}/content_publishing_limit` : `${auth.id}?fields=id`;
    await call(f, `${GRAPH}/${path}${path.includes("?") ? "&" : "?"}${form({ access_token: auth.pageToken || auth.access_token })}`);
    out.probe = "ok";
  } catch (e) { out.probe = e.message; }
  if (pid === "instagram" && out.probe !== "ok") {   // which of the ways in does Meta accept? read-only lookups
    out.tries = {};
    const read = async (name, path, token) => {
      try { const { j } = await call(f, `${GRAPH}/${path}${path.includes("?") ? "&" : "?"}${form({ access_token: token })}`); delete j.access_token; delete j.paging; out.tries[name] = JSON.stringify(j).slice(0, 300); }
      catch (e) { out.tries[name] = e.message.slice(0, 90); }
    };
    await read("profileAsPage", `${auth.id}?fields=username`, auth.pageToken || auth.access_token);
    await read("profileAsUser", `${auth.id}?fields=username`, auth.access_token);
    await read("limitAsUser", `${auth.id}/content_publishing_limit`, auth.access_token);
    await read("pages", "me/accounts?fields=id,name,instagram_business_account{id,username},connected_instagram_account{id,username}", auth.access_token);
    try { const d = JSON.parse(out.tries.pages).data; if (Array.isArray(d) && d.length) { out.pageName = d[0].name; out.pageLinked = d.some((g) => g.instagram_business_account || g.connected_instagram_account); } } catch {}
    try { const { j } = await call(f, `${GRAPH}/debug_token?${form({ input_token: auth.access_token, access_token: `${env.META_APP_ID}|${env.META_APP_SECRET}` })}`); out.targets = Object.fromEntries((j.data?.granular_scopes || []).map((g) => [g.scope, g.target_ids || "all"])); } catch {}
  }
  return out;
}
// One sentence naming the fix, or "" when Meta shows nothing wrong.
function metaWhy(pid, c) {
  if (c.missing?.length) return `Meta has not granted: ${c.missing.join(", ")}.`;
  if (c.unticked?.length) return `The ${c.account} Instagram account is not ticked for this login: Connect again, press "Edit settings" in Facebook's window and tick that account and its Page.`;
  if (pid === "instagram" && c.probe !== "ok" && c.pageLinked === false) return `No Instagram account is linked to the ${c.pageName || "Facebook"} Page any more. In the Facebook Page's settings open Linked accounts, connect ${c.account || "the Instagram account"} (it must be a Business or Creator account), then press Disconnect and Connect on takekash.com/post.`;
  if (pid === "instagram" && c.probe && c.probe !== "ok" && !c.granted?.some((g) => g === "ads_read" || g === "ads_management")) return "Meta also wants the ads_read permission when a Page is managed in a Business Portfolio.";
  return "";
}

module.exports = { metaCheck, metaWhy, missingPerms, P, ids, configured, validate, pkce, liEscape, refreshIfNeeded: async (f, env, id, acct) => {
  if (acct.expires_at > Date.now()) return acct;
  if (!P[id].refresh || !acct.refresh_token) throw new Error(`${P[id].name} login expired. Connect it again.`);
  return { ...acct, ...(await P[id].refresh(f, env, acct.refresh_token)) };
} };
