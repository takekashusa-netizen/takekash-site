import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ttdrafts-")); process.env.EDGE_SECRET = "test-secret-for-ttdrafts";
const req = createRequire(import.meta.url);
const T = req("../lib/tiktok.cjs"), TT = req("../lib/ttdrafts.cjs"), social = req("../lib/social.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => void m.set(k, JSON.stringify(v)), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const NOW = new Date("2026-12-22T21:00:00Z"), url = "https://takekash.com/clips/a.mp4";
fs.mkdirSync(T.clipDir(), { recursive: true }); fs.writeFileSync(path.join(T.clipDir(), "a.mp4"), "video-bytes");
const add = (s, n, at = "2026-12-22T20:00:00Z") => social.upsert(s, { platforms: ["tiktok"], caption: `cap ${n}`, title: `t${n}`, mediaUrl: url, scheduledAt: at, schedule: true, quiet: true }, NOW);
const connect = (scope) => T.put("s".repeat(32), { owner: true, tokens: { access_token: "a", refresh_token: "r", scope, expires_at: Date.now() + 1e7 } });
const tiktok = (calls, error) => async (u, o = {}) => {
  calls.push([u, o]); if (o.method === "HEAD" || o.method === "PUT") return { ok: true, status: 200 };
  return error ? { ok: false, status: 403, json: async () => ({ error: { code: error, message: "no" } }) }
    : { ok: true, status: 200, json: async () => ({ data: { publish_id: "v_inbox_1", upload_url: "https://upload.example/x" }, error: { code: "ok" } }) };
};

test("without draft permission nothing is sent and the Mac bridge keeps its turn", async () => {
  const s = mem(); await add(s, 1); connect("user.info.basic,video.publish");
  assert.equal(TT.ready(), false);
  assert.deepEqual(await TT.run(s, { f: tiktok([]), env: {}, now: NOW }), { sent: 0, waiting: 1, failed: 0 });
  assert.deepEqual(await TT.mediaNeeded(s, NOW), []);
});

test("due posts go to the TikTok inbox once, one a run, four a day", async () => {
  const s = mem(); connect("user.info.basic,video.publish,video.upload");
  for (let i = 1; i <= 6; i++) await add(s, i);
  assert.deepEqual(await TT.mediaNeeded(s, NOW), ["a.mp4", "a.mp4", "a.mp4", "a.mp4"]);
  const calls = [];
  for (let i = 0; i < 6; i++) await TT.run(s, { f: tiktok(calls), env: {}, now: new Date(NOW.getTime() + i * 300e3) });
  const inits = calls.filter(([u]) => u.endsWith("/v2/post/publish/inbox/video/init/"));
  assert.equal(inits.length, TT.PER_DAY);
  assert.equal(JSON.parse(inits[0][1].body).source_info.source, "FILE_UPLOAD");
  const done = (await social.list(s)).filter((p) => p.results.tiktok?.status === "inbox");
  assert.equal(done.length, 4); assert.ok(done.every((p) => p.status === "posted"));
  const sum = await TT.summary(s, new Date(NOW.getTime() + 3600e3));
  assert.deepEqual([sum.drafts.length, sum.sentToday, sum.waiting], [4, 4, 2]); assert.match(sum.drafts[0].caption, /^cap /);
  assert.equal((await TT.run(s, { f: tiktok([]), env: {}, now: new Date(NOW.getTime() + 25 * 3600e3) })).sent, 1);
});

test("a refusal about the account pauses drafts without failing the post", async () => {
  const s = mem(); connect("video.publish,video.upload"); await add(s, 1);
  await TT.run(s, { f: tiktok([], "spam_risk_too_many_pending_share"), env: {}, now: NOW });
  assert.equal((await social.list(s))[0].results.tiktok, undefined);
  const calls = [];
  await TT.run(s, { f: tiktok(calls), env: {}, now: new Date(NOW.getTime() + 3600e3) }); assert.equal(calls.length, 0);
  assert.equal((await TT.run(s, { f: tiktok([]), env: {}, now: new Date(NOW.getTime() + 7 * 3600e3) })).sent, 1);
});

test("a video TikTok rejects is retried, then left as failed", async () => {
  const s = mem(); connect("video.upload"); await add(s, 1);
  for (let i = 0; i < 4; i++) await TT.run(s, { f: tiktok([], "invalid_param"), env: {}, now: NOW });
  const r = (await social.list(s))[0].results.tiktok; assert.deepEqual([r.status, r.tries], ["failed", 3]);
});

test("the Mac bridge is not handed TikTok once the server sends drafts", async () => {
  const s = mem(); await social.upsert(s, { platforms: ["tiktok", "youtube"], caption: "c", title: "t", mediaUrl: url, scheduledAt: "2026-12-22T20:00:00Z", schedule: true }, NOW);
  const got = await social.claimDue(s, { now: NOW, claim: false, skip: ["tiktok"] });
  assert.deepEqual(got[0].platforms, ["youtube"]);
});

test("our own series (shorts/) gets the TikTok draft slots before the older backlog", async () => {
  const s = mem(); connect("video.publish,video.upload");
  await add(s, 1, "2026-12-22T08:00:00Z");
  await social.upsert(s, { platforms: ["tiktok"], caption: "own", title: "Van", mediaUrl: "https://takekash.com/shorts/schedule-1-van-blew-up.mp4", scheduledAt: "2026-12-22T20:00:00Z", schedule: true, quiet: true }, NOW);
  assert.equal((await TT.run(s, { f: tiktok([]), env: {}, now: NOW })).sent, 1);
  assert.deepEqual((await social.list(s)).filter((p) => p.results.tiktok?.status === "inbox").map((p) => p.title), ["Van"]);
});
