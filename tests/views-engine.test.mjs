import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const VE = req("../lib/views-engine.cjs"), A = req("../lib/autopost.cjs"), PB = req("../lib/playbook.cjs"), S = req("../lib/social.cjs");
const mem = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, v), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };

test("topics, titles and a tight hashtag mix", () => {
  const v = VE.compose({ title: "Warzone 1v3 clutch" }, [], () => 0);
  assert.equal(v.topic, "warzone"); assert.match(v.title, /Warzone clutch/); assert.ok(v.title.length <= 100);
  const tags = v.caption.match(/#\w+/g); assert.ok(tags.length >= 5 && tags.length <= 7);
  assert.match(v.caption, /Comment CLIPS/);
  assert.equal(VE.topicOf("NBA 2K27 park"), "nba2k"); assert.equal(VE.topicOf("random"), "default");
});
test("several games in one stream: each clip gets its own game, not the stream's title", () => {
  for (const [t, k] of [["ARC Raiders squad wipe", "arcraiders"], ["arc_pvp_1220_clip03", "arcraiders"], ["Schedule 1 Playthrough pt 8: ARC Raiders raid", "arcraiders"], ["Schedule 1 Playthrough pt 8 NBA 2K27 block", "nba2k"],
    ["Schedule 1 Playthrough pt 8 MW4 Kill Confirmed", "mw4"], ["Schedule 1 Playthrough pt 8", "schedule1"], ["I made $2K in Schedule 1", "schedule1"], ["Schedule 1 Playthrough brawlhalla_0630_ko", "brawlhalla"], ["March madness arcade", "default"], ["Schedule 1 stream nba2k27_raquan_block", "nba2k"]]) { assert.equal(VE.topicOf(t), k, t); assert.equal(PB.detect({ title: t }), k === "default" ? "gaming" : k, t); }
  assert.match(VE.compose({ title: "ARC Raiders clutch" }, [], () => 0).caption, /#arcraiders/);
});
test("learning picks the hook with the best average views, still explores 20%", () => {
  const s = [...Array(3)].map(() => ({ topic: "apex", hook: 2, views: 40000 })).concat([...Array(3)].map(() => ({ topic: "apex", hook: 0, views: 2000 })));
  const agg = VE.scores(s, "hook", (x) => x.topic === "apex");
  assert.equal(VE.choose(4, agg, () => 0.9), 2);                  // exploit
  assert.notEqual(VE.choose(4, agg, () => 0.05), 2);               // explore an untried hook
});
test("hours learned from views come first", () => {
  const s = [...Array(3)].map(() => ({ topic: "warzone", hour: 23, views: 50000 }));
  assert.equal(VE.hoursFor("warzone", s)[0][0], 23);
});
test("clips spread across accounts and record meta for learning", async () => {
  const store = mem(), now = new Date("2026-12-05T09:00:00Z");
  await store.setJSON("config:accounts", ["kashclips", "wzclips.daily", "takekashgaming"]);
  const clips = [1, 2, 3, 4, 5, 6].map((i) => ({ contentId: `c${i}`, mediaUrl: `https://b.example/c${i}.mp4`, title: "Warzone win" }));
  const r = await A.schedule(store, clips, now, { rand: () => 0.5 });
  assert.equal(r.scheduled.length, 6);
  assert.deepEqual(new Set(r.scheduled.map((x) => x.account)), new Set(["kashclips", "wzclips.daily", "takekashgaming"]));
  const meta = await store.get(`meta:${r.scheduled[0].id}`); assert.equal(meta.topic, "warzone"); assert.ok(Number.isInteger(meta.hour));
  const claimed = await S.claimDue(store, { claim: false, now: new Date("2026-12-20T00:00:00Z") });
  assert.ok(claimed.every((p) => p.account));
});
test("bridge-reported views become samples and a 25K summary", async () => {
  const store = mem(), now = new Date("2026-12-05T09:00:00Z");
  const r = await A.schedule(store, [{ contentId: "x1", mediaUrl: "https://b.example/x.mp4", title: "Apex" }], now);
  const id = r.scheduled[0].id;
  await S.recordResult(store, id, "tiktok", { status: "posted" }); await S.recordResult(store, id, "youtube", { status: "posted" });
  await S.recordStats(store, id, "tiktok", 31000);
  const { samples } = await A.learning(store, []);
  const sum = VE.summary(samples); assert.equal(sum.posts, 1); assert.equal(sum.avgViews, 31000); assert.equal(sum.onTrack, true);
  await assert.rejects(() => S.recordStats(store, id, "x", 5));
});
test("industry and culture topics route without taking gaming clips", () => {
  assert.equal(VE.topicOf("Take-Two earnings call"), "industry");
  assert.equal(VE.topicOf("Rockstar Games earnings"), "industry");
  assert.equal(VE.topicOf("Rockstar GTA chaos"), "gta");              // GTA clips stay GTA
  assert.equal(VE.topicOf("Warzone assault rifle clutch"), "warzone"); // "assault" is not a legal flag here
  assert.equal(VE.topicOf("Warzone lefty clutch"), "warzone");         // gaming beats culture
  assert.equal(VE.topicOf("Rapper debate on the podcast"), "commentary");
  assert.equal(VE.topicOf("fail in the lobby"), "default");           // "ai in" must not match inside "fail in"
  const v = VE.compose({ title: "Take-Two earnings call" }, [], () => 0);
  assert.match(v.title, /Gaming business/); assert.doesNotMatch(v.caption, /#takekashgaming/);
});
test("allegation-framed clips are held for review and never scheduled", async () => {
  assert.equal(VE.compose({ title: "Rapper charged with assault" }, [], () => 0).review, true);
  assert.equal(VE.compose({ title: "Warzone clutch" }, [], () => 0).review, false);
  const store = mem(), now = new Date("2026-12-05T09:00:00Z");
  await store.setJSON("config:accounts", ["takekashgaming"]);
  const clips = [{ contentId: "L1", mediaUrl: "https://b.example/l1.mp4", title: "Rapper charged with assault" },
    { contentId: "W1", mediaUrl: "https://b.example/w1.mp4", title: "Warzone clutch" }];
  const r = await A.schedule(store, clips, now, { rand: () => 0.5 });
  assert.equal(r.held, 1); assert.equal(r.scheduled.length, 1); assert.equal(r.scheduled[0].topic, "warzone");
  assert.ok(await store.get("review:L1")); assert.equal(await store.get("content:L1"), null);
});
test("zero-view and unmeasured posts are not learning samples", () => {
  const posts = [{ id: "a", status: "posted", stats: { tiktokViews: 0 } }, { id: "b", status: "posted", stats: {} }, { id: "c", status: "posted", stats: { youtubeViews: 900 } }];
  const metas = { a: { topic: "apex", hook: 0 }, b: { topic: "apex", hook: 0 }, c: { topic: "apex", hook: 0 } };
  const s = VE.samplesFrom(posts, metas);
  assert.equal(s.length, 1); assert.equal(s[0].views, 900);
});
