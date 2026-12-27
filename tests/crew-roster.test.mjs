import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "module";
const req = createRequire(import.meta.url), R = req("../lib/crew-roster.cjs"), P = req("../lib/town-public.cjs"), C = req("../lib/crew-checkin.cjs"), H = req("../lib/handoff.cjs"), K = req("../lib/kashbots.cjs");
const now = Date.parse("2026-12-28T15:00:00Z"), bot = (id, x = {}) => ({ id, who: R.nameOf(id), job: "raw note", status: "idle", online: true, minutesAgo: 2, trail: [], ...x });
const all = () => R.ROSTER.filter((r) => r.lane !== "beacon").map((r) => bot(r.id));

test("every bot is named, labelled, linked and has an alternate route that is not itself", () => {
  assert.equal(new Set(R.ROSTER.map((r) => r.id)).size, R.ROSTER.length);
  const known = (id) => R.BY[id] || R.HELPERS[id], fed = new Set(R.ROSTER.flatMap((r) => r.feeds));
  for (const r of R.ROSTER) {
    assert.ok(R.LANES[r.lane] && r.title && r.job && r.busy && r.when, r.id); assert.ok(r.feeds.length && r.feeds.every((f) => known(f) && f !== r.id), r.id);
    assert.ok(known(r.alt.by) && r.alt.by !== r.id && r.alt.how && typeof r.alt.auto === "boolean", r.id); assert.ok(P.KNOWN[r.id], r.id);
    if (r.lane === "cloud") assert.ok(r.everyMin && C.CREW[r.id], r.id);
  }
  const reach = new Set(["you"]); for (let n = -1; n !== reach.size;) { n = reach.size; for (const r of R.ROSTER) if (r.feeds.some((f) => reach.has(f))) reach.add(r.id); }
  for (const r of R.ROSTER) assert.ok(reach.has(r.id), `${r.id} does not lead back to the owner`);
  assert.doesNotMatch(JSON.stringify([R.ROSTER, R.LANES]), /@|https?:|netlify|railway|zapier|claude|github|opus/i);
});
test("the Mac being on makes its on-demand bots ready, but never vouches for a scheduled one", () => {
  const down = [bot("clip-cutter", { online: false }), bot("backup-keeper", { online: false }), bot("operator", { online: false })];
  const on = R.withMac(down, { macAt: new Date(now - 3600e3).toISOString(), now }), off = R.withMac(down, { macAt: new Date(now - 5 * 3600e3).toISOString(), now });
  assert.deepEqual(on.map((x) => x.online), [true, false, false]); assert.deepEqual(off.map((x) => x.online), [false, false, false]);
  assert.equal(R.withMac(down, { macAt: "", now })[0].online, false);
});
test("only a scheduled bot that is quiet or stuck opens a task, and the board says who covers", () => {
  assert.equal(R.gaps(all(), { now }).length, 0);
  const g = R.gaps(all().map((x) => (x.id === "operator" ? { ...x, online: false } : x.id === "blog-writer" ? { ...x, status: "blocked" } : x.id === "clip-cutter" ? { ...x, online: false } : x)), { now });
  assert.deepEqual(g.map((x) => x.key).sort(), ["bot:blog-writer", "bot:operator"]); assert.match(g[0].detail, /Alternate route/);
  const bd = R.board([bot("operator", { doing: "SECRET client" })]); assert.equal(bd.length, R.ROSTER.length); assert.equal(bd.find((x) => x.id === "operator").state, "On call");
  assert.equal(bd.find((x) => x.id === "ringer").state, "Not reporting yet"); assert.doesNotMatch(JSON.stringify(bd), /SECRET|raw note/);
});
test("the sweep opens the cover task and closes it when the bot is back", async () => {
  const m = new Map(), s = { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => void m.set(k, JSON.stringify(v)), delete: async (k) => void m.delete(k), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
  const T = new Date(now), up = async (skip, at) => { for (const r of R.ROSTER.filter((x) => x.watch && x.id !== skip)) await K.report(s, { who: r.title, everyMin: r.everyMin || 1440, status: "idle" }, { now: at }); };
  await up("operator", T); const p = H.probes({ store: s, env: {}, now: T }); assert.deepEqual((await p.bots()).map((x) => x.key), ["bot:operator"]);
  await up("", T); assert.equal((await H.probes({ store: s, env: {}, now: T }).bots()).length, 0);
});
test("a check-in is read by the second route when the first is down", async () => {
  const s = { m: {}, get: async function (k) { return this.m[k] || null; }, setJSON: async function (k, v) { this.m[k] = v; } };
  const f = async (u) => (u.startsWith(C.BASE) ? new Response("", { status: 500 }) : new Response(JSON.stringify({ status: "done", at: new Date(now - 3600e3).toISOString() })));
  const r = await C.sync(s, K, { f, now }); assert.equal(r.missing.length, 0); assert.equal(r.updated, Object.keys(C.CREW).length);
});
