// Several accounts per network: adding one never moves posting, switching and disconnecting keep the others signed in.
import fs from "fs"; import os from "os"; import path from "path"; import assert from "node:assert/strict";
import { BlobsServer } from "../node_modules/@netlify/blobs/dist/server.js";
import { setEnvironmentContext, getStore } from "../node_modules/@netlify/blobs/dist/main.js";
const store = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "ma-")), token: "t", port: 0 }); const { port } = await store.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "mad-")), EDGE_SECRET: "multi-account-secret-multi-account", YOUTUBE_CLIENT_ID: "y", YOUTUBE_CLIENT_SECRET: "ys", META_APP_ID: "m", META_APP_SECRET: "ms", TIKTOK_CLIENT_SECRET: "tts" });

// Fake providers: the authorization code says which account is signing in.
const realFetch = globalThis.fetch, revoked = [];
const j = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
let igPages = [];
globalThis.fetch = async (url, o = {}) => {
  const u = String(url), body = new URLSearchParams(typeof o.body === "string" || o.body instanceof URLSearchParams ? o.body : "");
  if (u.startsWith("http://localhost")) return realFetch(url, o);
  const auth = String(o.headers?.authorization || o.headers?.Authorization || "").replace("Bearer ", "");
  if (u.includes("open.tiktokapis.com/v2/oauth/token")) { const n = body.get("code"); return j({ access_token: `tt-${n}`, refresh_token: `ttr-${n}`, open_id: `open-${n}`, scope: "user.info.basic,video.publish,video.upload", expires_in: 86400 }); }
  if (u.includes("open.tiktokapis.com/v2/oauth/revoke")) { revoked.push(body.get("token")); return j({}); }
  if (u.includes("creator_info")) return j({ data: { creator_username: auth.replace("tt-", ""), privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } });
  if (u.includes("oauth2.googleapis.com/token")) return j({ access_token: `yt-${body.get("code")}`, refresh_token: `ytr-${body.get("code")}`, expires_in: 3600 });
  if (u.includes("youtube/v3/channels")) { const n = auth.replace("yt-", ""); return j({ items: [{ id: `UC-${n}`, snippet: { title: n } }] }); }
  if (u.includes("/oauth/access_token")) return j({ access_token: "meta-token", expires_in: 5184000 });
  if (u.includes("/me/accounts")) return j({ data: igPages.map((n) => ({ id: `pg-${n}`, name: n, access_token: `page-${n}`, instagram_business_account: { id: `ig-${n}`, username: n } })) });
  if (u.includes("/me/permissions")) return j({ data: [] });
  throw new Error("unexpected call " + u);
};

const T = (await import("../lib/tiktok.cjs")).default, Q = (await import("../lib/xqueue.cjs")).default, P = (await import("../lib/platforms.cjs")).default;
const social = (await import("../netlify/functions/social.mjs")).default, tiktok = (await import("../netlify/functions/tiktok.mjs")).default;
let cookie = "";
const call = async (fn, url, method = "GET") => {
  const r = await fn(new Request(`https://takekash.com${url}`, { method, headers: cookie ? { cookie } : {} }));
  const c = r.headers.get("set-cookie"); if (c) cookie = /Max-Age=0/.test(c) ? "" : c.split(";")[0];
  return { status: r.status, location: r.headers.get("location"), body: await r.json().catch(() => null) };
};
const tiktokSignIn = async (name) => { const a = await call(tiktok, "/api/tiktok/login"); return call(tiktok, `/api/tiktok/callback?code=${name}&state=${new URL(a.location).searchParams.get("state")}`); };
const signIn = async (pid, code) => { const a = await call(social, `/api/social/login?p=${pid}`); return (await call(social, `/api/social/callback?code=${code}&state=${new URL(a.location).searchParams.get("state")}`)).location; };
const status = async () => (await call(social, "/api/social/status")).body;
const plat = async (pid) => (await status()).platforms.find((p) => p.id === pid);
const queued = async (pid) => (await Q.loadAuth(getStore("social"), process.env, pid))?.id;

await tiktokSignIn("takekashgaming");
assert.equal((await status()).owner, true);

assert.match(new URL(P.P.youtube.authUrl(process.env, "s", P.pkce())).searchParams.get("prompt"), /select_account/);
assert.equal(await signIn("youtube", "one"), "/post/?connected=youtube");
assert.equal(await signIn("youtube", "two"), "/post/?connected=youtube&added=1");
let yt = await plat("youtube");
assert.deepEqual(yt.accounts.map((a) => [a.label, a.active, a.auto]), [["one", true, true], ["two", false, false]]);
assert.equal(await queued("youtube"), "UC-one");
console.log("a second account is added beside the first; posting and auto-posts do not move");

assert.equal((await call(social, "/api/social/use?p=youtube&a=UC-two", "POST")).status, 200);
yt = await plat("youtube");
assert.deepEqual(yt.accounts.map((a) => [a.label, a.active, a.auto]), [["one", false, false], ["two", true, true]]);
assert.equal(await queued("youtube"), "UC-two");
assert.equal((await call(social, "/api/social/use?p=youtube&a=UC-nobody", "POST")).status, 404);
console.log("switching moves posting and auto-posts to the chosen account");

await call(social, "/api/social/disconnect?p=youtube&a=UC-two", "POST");
yt = await plat("youtube");
assert.deepEqual(yt.accounts.map((a) => [a.label, a.active]), [["one", true]]);
assert.equal(await queued("youtube"), "UC-one");
console.log("disconnecting one keeps the other signed in");

await call(social, "/api/social/disconnect?p=youtube&a=UC-one", "POST");
assert.equal(await signIn("youtube", "three"), "/post/?connected=youtube&kept=1");
assert.equal(await queued("youtube"), "UC-one");
assert.equal((await plat("youtube")).autoLabel, "one");
console.log("connecting a different account never silently takes over auto-posts");

igPages = ["pricetrapdaily", "takekashgaming"];
await signIn("instagram", "x");
const ig = await plat("instagram");
assert.deepEqual(ig.accounts.map((a) => [a.label, a.active]), [["@pricetrapdaily", true], ["@takekashgaming", false]]);
console.log("one Meta login saves every Instagram it allows");

assert.equal((await tiktokSignIn("takekashwarzone")).location, "/post/?connected=tiktok&added=1");
let st = await status();
assert.deepEqual(st.tiktokAccounts.map((a) => [a.label, a.active]), [["@takekashgaming", true], ["@takekashwarzone", false]]);
assert.equal(T.ownerSession("video.upload").tokens.open_id, "open-takekashgaming");
await call(tiktok, "/api/tiktok/use?a=open-takekashwarzone", "POST");
assert.equal((await call(tiktok, "/api/tiktok/me")).body.creator.creator_username, "takekashwarzone");
assert.equal((await plat("instagram")).accounts.length, 2);
console.log("TikTok holds two accounts and switches between them");

await tiktokSignIn("somefriend");
await call(tiktok, "/api/tiktok/use?a=open-somefriend", "POST");
assert.equal(T.ownerSession("video.upload"), null);
console.log("unattended drafts never go to an account that is not TakeKash's");

await call(tiktok, "/api/tiktok/logout", "POST");
st = await status();
assert.deepEqual(st.tiktokAccounts.map((a) => [a.label, a.active]), [["@takekashgaming", true], ["@takekashwarzone", false]]);
assert.equal(st.owner, true); assert.deepEqual(revoked, []);
await call(tiktok, "/api/tiktok/logout?a=open-takekashwarzone", "POST");
assert.equal((await status()).tiktokAccounts.length, 1);
await call(tiktok, "/api/tiktok/logout", "POST");
assert.equal((await status()).owner, false); assert.equal(cookie, "");
console.log("TikTok disconnect removes one account; removing the last signs the browser out");

// A visitor (not TakeKash) adding and removing accounts never gains owner rights, and their grant is revoked.
await tiktokSignIn("creatorA"); await tiktokSignIn("creatorB");
assert.equal((await status()).owner, false);
await call(tiktok, "/api/tiktok/logout?a=open-creatorB", "POST");
assert.deepEqual(revoked, ["tt-creatorB"]);
assert.equal((await status()).tiktokAccounts.length, 1);
console.log("visitors keep creator-only access");

await store.stop(); console.log("multi-account tests passed");
