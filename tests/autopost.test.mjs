import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const A = createRequire(import.meta.url)("../lib/autopost.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, v), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
test("5 slots a day (9:07, 11:37, 17:07, 20:17, 22:37 Central), never past 6 days", () => {
  const now = new Date("2026-12-05T09:00:00Z"), s = A.slots(now);
  assert.equal(s[0].toISOString(), "2026-12-05T15:07:00.000Z");           // 9:07 CST
  assert.equal(s.filter((t) => t.toISOString().startsWith("2026-12-06")).length, 5);
  assert.ok(s.every((t) => t - now < 6 * 864e5 && t > now));
  assert.equal(A.centralAt(new Date("2026-07-01T12:00:00Z"), 11, 37).toISOString(), "2026-07-01T16:37:00.000Z");   // CDT
});
test("clips become scheduled posts with the CTA, one per slot, no duplicates", async () => {
  const store = mem(), now = new Date("2026-12-05T09:00:00Z");
  const clips = [1, 2, 3, 4].map((i) => ({ contentId: `owner-abc__c${i}`, mediaUrl: `https://bucket.example/c${i}.mp4`, title: "Warzone grind" }));
  const r = await A.schedule(store, [...clips, { contentId: "bad", mediaUrl: "http://x" }], now);
  assert.equal(r.scheduled.length, 4); assert.equal(r.skipped, 1);
  assert.equal(new Set(r.scheduled.map((x) => x.at)).size, 4);
  const p = await store.get(`post:${r.scheduled[0].id}`);
  assert.match(p.caption, /Comment CLIPS/); assert.match(p.caption, /#warzone/); assert.equal(p.status, "scheduled"); assert.deepEqual(p.platforms, ["tiktok", "youtube"]);
  const again = await A.schedule(store, clips, now);
  assert.equal(again.scheduled.length, 0); assert.equal(again.skipped, 4);
});

test("5 posts a day per account, and clips on the winning topic go first", async () => {
  const VE = createRequire(import.meta.url)("../lib/views-engine.cjs");
  assert.equal(VE.POSTS_PER_DAY, 5);
  for (const t of Object.keys(VE.TOPICS)) assert.equal(VE.hoursFor(t, []).length, 5, t);
  const samples = [1, 2, 3].map(() => ({ topic: "apex", hook: 1, hour: 18, views: 9000 })).concat([1, 2, 3].map(() => ({ topic: "warzone", hook: 0, hour: 12, views: 300 })));
  const L = VE.leader(samples);
  assert.equal(L.topic, "apex"); assert.equal(L.top.views, 9000); assert.match(L.top.hook, /Apex/); assert.ok(L.top.tags.includes("#apexlegends"));
  assert.equal(VE.summary(samples).leader.topic, "apex");
  assert.equal(VE.leader([]).topic, null);
});
