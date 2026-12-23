// Any creator can post their own upload to their own TikTok; nobody but the owner can touch TakeKash's clips.
import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import fs from "fs"; import os from "os"; import path from "path"; import { Readable } from "stream";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tkc-"));
process.env.DATA_DIR = tmp; process.env.TIKTOK_UPLOAD_DIR = path.join(tmp, "held");
process.env.TIKTOK_CLIENT_SECRET = "s3cret"; process.env.EDGE_SECRET = "e".repeat(32); delete process.env.TIKTOK_PULL_FROM_URL;
const require = createRequire(import.meta.url), T = require("../lib/tiktok.cjs"), U = require("../lib/ttupload.cjs");
const { default: handler } = await import("../netlify/functions/tiktok.mjs");

const box = (type, body) => { const b = Buffer.alloc(8 + body.length); b.writeUInt32BE(b.length); b.write(type, 4, "latin1"); body.copy(b, 8); return b; };
const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(12000, 16);
const VIDEO = Buffer.concat([box("ftyp", Buffer.from("isom0000isom")), box("mdat", Buffer.alloc(3000)), box("moov", box("mvhd", mvhd))]);
function login(owner) {
  const sid = T.newId();
  T.put(sid, { owner, tokens: { access_token: "act." + sid, refresh_token: "r", open_id: "open-" + sid, scope: T.SCOPES, expires_at: Date.now() + 3600e3 } });
  return sid;
}
const upload = (sid, data = VIDEO, headers = {}) => U.receive(Object.assign(Readable.from([data]), { headers: { cookie: sid ? `tk_sid=${sid}` : "", "content-length": String(data.length), host: "takekash.com", origin: "https://takekash.com", ...headers } }));
const call = async (sid, p, body) => { const r = await handler(new Request("https://takekash.com" + p, { method: body ? "POST" : "GET", headers: { cookie: `tk_sid=${sid}` }, body: body ? JSON.stringify(body) : undefined })); return [r.status, await r.json()]; };
const calls = [];
globalThis.fetch = async (url, o) => {
  calls.push({ url: String(url), o });
  if (String(url).includes("creator_info")) return Response.json({ data: { creator_username: "somecreator", privacy_level_options: ["SELF_ONLY"], max_video_post_duration_sec: 600 }, error: { code: "ok" } });
  if (String(url).includes("/init/")) return Response.json({ data: { publish_id: "pub1", upload_url: "https://up.example/x" }, error: { code: "ok" } });
  return new Response("", { status: 201 });
};
const post = { title: "mine", privacy_level: "SELF_ONLY", consent: true };

test("upload needs a TikTok login, a real video, a sane size and the same site", async () => {
  assert.equal((await upload(null))[0], 401);
  const sid = login(false);
  assert.equal((await upload(sid, Buffer.from("not a video at all")))[0], 415);
  assert.equal((await upload(sid, VIDEO, { "content-length": String(U.MAX + 1) }))[0], 413);
  assert.equal((await upload(sid, VIDEO, { origin: "https://evil.example" }))[0], 403);
  assert.deepEqual(fs.readdirSync(U.dir()), []);
  const [status, body] = await upload(sid);
  assert.equal(status, 201); assert.equal(body.seconds, 12);
  assert.ok(U.get(sid, body.upload)); assert.equal(U.get(login(false), body.upload), null, "another login cannot use it");
  U.dropSession(sid); assert.deepEqual(fs.readdirSync(U.dir()), []);
});
test("a creator posts their own upload and the copy is deleted", async () => {
  const sid = login(false), [, up] = await upload(sid); calls.length = 0;
  const [status, body] = await call(sid, "/api/tiktok/post", { ...post, upload: up.upload });
  assert.equal(status, 200, JSON.stringify(body)); assert.equal(body.publish_id, "pub1");
  assert.equal(JSON.parse(calls.find((c) => c.url.includes("/video/init/")).o.body).source_info.source, "FILE_UPLOAD");
  assert.equal(calls.at(-1).o.headers["content-type"], "video/mp4");
  assert.deepEqual(fs.readdirSync(U.dir()), []);
  assert.equal((await call(sid, "/api/tiktok/post", { ...post, upload: up.upload }))[1].code, "upload_gone");
});
test("a creator sends their own upload to drafts", async () => {
  const sid = login(false), [, up] = await upload(sid); calls.length = 0;
  const [status] = await call(sid, "/api/tiktok/draft", { upload: up.upload });
  assert.equal(status, 200); assert.ok(calls.some((c) => c.url.includes("/inbox/video/init/"))); assert.deepEqual(fs.readdirSync(U.dir()), []);
});
test("TakeKash's own clips stay with the owner", async () => {
  fs.mkdirSync(T.clipDir(), { recursive: true }); fs.writeFileSync(path.join(T.clipDir(), "owner.mp4"), VIDEO);
  const sid = login(false); calls.length = 0;
  assert.equal((await call(sid, "/api/tiktok/post", { ...post, clip: "owner.mp4" }))[0], 403);
  assert.equal((await call(sid, "/api/tiktok/draft", { clip: "owner.mp4" }))[0], 403);
  assert.equal((await call(sid, "/api/tiktok/clip?u=owner.mp4"))[0], 403);
  assert.equal((await call(sid, "/api/tiktok/drafts"))[0], 403);
  assert.deepEqual((await call(sid, "/api/tiktok/me"))[1].clips, []);
  assert.ok(!calls.some((c) => c.url.includes("/init/")));
});
test("disconnect revokes a creator's access on TikTok and removes their video", async () => {
  const sid = login(false); await upload(sid); calls.length = 0;
  await call(sid, "/api/tiktok/logout", {});
  assert.ok(calls.some((c) => c.url.includes("/v2/oauth/revoke/"))); assert.equal(T.session(sid), null); assert.deepEqual(fs.readdirSync(U.dir()), []);
  const owner = login(true); calls.length = 0; await call(owner, "/api/tiktok/logout", {});
  assert.ok(!calls.some((c) => c.url.includes("revoke")), "the owner's grant also runs the unattended drafts");
});
