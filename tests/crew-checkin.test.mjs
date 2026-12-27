import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "module";
const req = createRequire(import.meta.url), C = req("../lib/crew-checkin.cjs"), K = req("../lib/kashbots.cjs"), P = req("../lib/town-public.cjs"), T = req("../lib/kashtown.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); } }; };
const now = Date.parse("2026-12-28T15:00:00Z"), ago = (h) => new Date(now - h * 3600e3).toISOString();
const web = (files) => async (u) => { const id = u.split("/").pop().replace(".json", ""); return id in files ? new Response(files[id]) : new Response("", { status: 404 }); };
const j = (status, h) => JSON.stringify({ status, at: ago(h), note: "SECRET client" });

test("check-ins become residents, one step per run, and extra text is dropped", async () => {
  const s = mem(), f = web({ operator: j("working", 0.1), "blog-writer": j("done", 1), "tool-scout": "not json", "reply-triage": j("hacked", 1) });
  const r = await C.sync(s, K, { f, now }); assert.equal(r.updated, 2); assert.equal(r.missing.length, 5);
  assert.equal((await C.sync(s, K, { f, now })).updated, 0);
  const bots = await K.list(s, { now: new Date(now) }), by = Object.fromEntries(bots.map((b) => [b.id, b]));
  assert.equal(by.operator.status, "working"); assert.equal(by["blog-writer"].status, "done"); assert.equal(by["blog-writer"].trail.length, 1);
  assert.doesNotMatch(JSON.stringify(bots), /SECRET/);
});
test("a run that never signs off is stuck, a finished one goes back on call, a future time is refused", () => {
  assert.equal(C.settle({ status: "working", at: ago(4) }, now).status, "blocked"); assert.equal(C.settle({ status: "done", at: ago(3) }, now).status, "idle");
  assert.equal(C.settle({ status: "done", at: ago(-1) }, now), null); assert.equal(C.settle({ status: "done", at: "x" }, now), null);
});
test("a weekly task stays on call all week and goes offline when it misses a run", async () => {
  const s = mem(); await C.sync(s, K, { f: web({ "business-review": j("done", 6 * 24) }), now });
  assert.equal((await K.list(s, { now: new Date(now) }))[0].online, true); assert.equal((await K.list(s, { now: new Date(now + 5 * 864e5) }))[0].online, false);
});
test("every crew task has a public name and a place in town", () => {
  for (const id of Object.keys(C.CREW)) { assert.ok(P.KNOWN[id], id); assert.equal(P.KNOWN[id][0].toLowerCase().replace(/ /g, "-"), id); }
  assert.equal(T.jobPlace({ who: P.KNOWN["blog-writer"][0], job: P.KNOWN["blog-writer"][1] }), "newsroom");
});
