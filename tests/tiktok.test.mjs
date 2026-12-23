import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import fs from "fs"; import os from "os"; import path from "path";
const T = createRequire(import.meta.url)("../lib/tiktok.cjs");
const MB = 1024 * 1024;
const creator = { creator_username: "takekashgaming", can_post: true, privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], max_video_post_duration_sec: 600, comment_disabled: false, duet_disabled: true, stitch_disabled: false };
const ok = { title: "hi #x", privacy_level: "PUBLIC_TO_EVERYONE", consent: true };

test("chunk plan follows TikTok FILE_UPLOAD rules", () => {
  assert.deepEqual(T.chunkPlan(3 * MB), { chunk_size: 3 * MB, total_chunk_count: 1, ranges: [[0, 3 * MB - 1]] });
  assert.equal(T.chunkPlan(64 * MB).total_chunk_count, 1);
  const p = T.chunkPlan(95 * MB + 7);
  assert.equal(p.chunk_size, 10 * MB); assert.equal(p.total_chunk_count, 9);
  assert.equal(p.ranges.at(-1)[1], 95 * MB + 6); assert.ok(p.ranges.at(-1)[1] - p.ranges.at(-1)[0] + 1 < 128 * MB);
  for (let i = 1; i < p.ranges.length; i++) assert.equal(p.ranges[i][0], p.ranges[i - 1][1] + 1);
});
test("guideline checks run on the server", () => {
  assert.deepEqual(T.validatePost(ok, creator, 120), []);
  assert.match(T.validatePost({ ...ok, privacy_level: "" }, creator).join(), /who can view/);
  assert.match(T.validatePost({ ...ok, consent: false }, creator).join(), /declaration/);
  assert.match(T.validatePost(ok, creator, 900).join(), /up to 600s/);
  assert.match(T.validatePost({ ...ok, allow_duet: true }, creator).join(), /Duets are turned off/);
  assert.match(T.validatePost({ ...ok, disclose: true }, creator).join(), /promotes yourself, a third party, or both/);
  assert.match(T.validatePost({ ...ok, disclose: true, brand_content: true, privacy_level: "SELF_ONLY" }, creator).join(), /cannot be set to private/);
  assert.match(T.validatePost(ok, { ...creator, can_post: false }).join(), /can't post right now/);
  const pi = T.postInfo({ ...ok, allow_comment: true, disclose: false, brand_content: true });
  assert.equal(pi.disable_comment, false); assert.equal(pi.disable_duet, true); assert.equal(pi.brand_content_toggle, false);
});
test("clip names stay inside the clip folder", () => {
  assert.equal(T.clipName("https://takekash.com/clips/window22-v.mp4"), "window22-v.mp4");
  assert.equal(T.clipName("a.mp4"), "a.mp4");
  for (const bad of ["../x.mp4", "https://evil.com/clips/a.mp4", "/etc/passwd", "a.mov", "https://takekash.com/clips/../a.mp4"]) assert.equal(T.clipName(bad), null);
  assert.ok(T.isOwner("TakeKashGaming", {})); assert.ok(!T.isOwner("someone", {}));
});
test("login asks for posting scopes and returns to the registered callback", () => {
  const u = new URL(T.authorizeUrl("ck", "tkweb.s1"));
  assert.equal(u.searchParams.get("redirect_uri"), "https://takekash.com/oauth-callback");
  assert.equal(u.searchParams.get("scope"), "user.info.basic,video.publish,video.upload");
  assert.equal(u.searchParams.get("disable_auto_auth"), "1");
});
test("mp4 duration comes from mvhd, moov at the end", () => {
  const box = (type, body) => { const b = Buffer.alloc(8 + body.length); b.writeUInt32BE(b.length); b.write(type, 4, "latin1"); body.copy(b, 8); return b; };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(154500, 16);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tk")), "a.mp4");
  fs.writeFileSync(f, Buffer.concat([box("ftyp", Buffer.alloc(16)), box("mdat", Buffer.alloc(5000)), box("moov", box("mvhd", mvhd))]));
  assert.equal(T.mp4Duration(f), 154.5);
  fs.writeFileSync(f, "junk"); assert.equal(T.mp4Duration(f), null);
});
test("direct post: init then chunked PUTs with content-range", async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tk")), "b.mp4"); fs.writeFileSync(f, Buffer.alloc(70 * MB, 1));
  const calls = [];
  const fake = async (url, o) => { calls.push({ url, o }); if (url.includes("/video/init/")) return new Response(JSON.stringify({ data: { publish_id: "p1", upload_url: "https://up.example/x" }, error: { code: "ok" } })); return new Response("", { status: 201 }); };
  assert.equal(await T.directPost(fake, "tok", f, ok), "p1");
  const init = JSON.parse(calls[0].o.body); assert.equal(init.source_info.total_chunk_count, 7); assert.equal(init.post_info.privacy_level, "PUBLIC_TO_EVERYONE");
  assert.equal(calls.length, 8); assert.equal(calls.at(-1).o.headers["content-range"], `bytes ${60 * MB}-${70 * MB - 1}/${70 * MB}`);
});

test("token store is encrypted at rest and survives a reload", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tks-")), env = { DATA_DIR: dir, TIKTOK_CLIENT_SECRET: "s3cret" };
  const key = T.tokenKey(env), blob = T.seal({ a: { tokens: { access_token: "act.ABC" }, at: Date.now() } }, key);
  assert.ok(!Buffer.from(blob, "base64").toString("latin1").includes("act.ABC"));
  assert.equal(T.open(blob, key).a.tokens.access_token, "act.ABC");
  assert.throws(() => T.open(blob, T.tokenKey({ TIKTOK_CLIENT_SECRET: "other" })));
  assert.equal(T.tokenKey({}), null);
});
test("PULL_FROM_URL only once the domain is verified", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tkp-")), file = path.join(dir, "clip-1.mp4"); fs.writeFileSync(file, Buffer.alloc(1000));
  const calls = []; const f = async (u, o) => { calls.push({ u, o }); return { ok: true, json: async () => ({ data: { publish_id: "p1", upload_url: "https://up" }, error: { code: "ok" } }) }; };
  assert.equal(await T.directPost(f, "t", file, ok, { TIKTOK_PULL_FROM_URL: "1" }), "p1");
  const src = JSON.parse(calls[0].o.body).source_info;
  assert.deepEqual(src, { source: "PULL_FROM_URL", video_url: "https://takekash.com/clips/clip-1.mp4" }); assert.equal(calls.length, 1);
  calls.length = 0; await T.directPost(f, "t", file, ok, {});
  assert.equal(JSON.parse(calls[0].o.body).source_info.source, "FILE_UPLOAD"); assert.equal(calls[1].o.method, "PUT");
});
test("posting is open to every connected creator, not owner-only", () => {
  const src = fs.readFileSync(new URL("../netlify/functions/tiktok.mjs", import.meta.url), "utf8");
  assert.ok(!/Only the TakeKash owner/.test(src));
});
