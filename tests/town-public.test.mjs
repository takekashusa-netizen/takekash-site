import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import { createRequire } from "module";
const req = createRequire(import.meta.url), P = req("../lib/town-public.cjs"), T = req("../lib/kashtown.cjs");
const now = new Date("2026-12-27T18:00:00Z"), leak = "SECRET jane@client.com sk_live_123 /Users/Apple";
const raw = [
  { id: "auto-poster", who: "Auto Poster", job: leak, status: "working", doing: leak, online: true, minutesAgo: 2, everyMin: 5, extra: leak, trail: [{ at: now.toISOString(), msg: leak }] },
  { id: "secret-client-mac", who: leak, job: leak, status: "blocked", doing: leak, online: true, minutesAgo: 45, trail: [{ at: "bad date " + leak, msg: leak }] },
  { id: "constructor", who: leak, job: leak, status: leak, online: false, minutesAgo: leak, trail: leak },
];
test("nothing a bot typed reaches the public town", () => {
  const out = JSON.stringify(T.snapshot(P.sanitize(raw), { now }));
  assert.doesNotMatch(out, /SECRET|jane|sk_live|Users|client/i);
});
test("status, timing and head count stay real", () => {
  const s = T.snapshot(P.sanitize(raw), { now }), by = Object.fromEntries(s.residents.map((r) => [r.title, r]));
  assert.equal(s.stats.population, 3); assert.equal(s.stats.working, 1); assert.equal(s.stats.blocked, 1);
  assert.equal(by["Auto Poster"].status, "working"); assert.equal(by["Auto Poster"].minutesAgo, 2); assert.equal(s.log.filter((l) => /finished a step/.test(l.text)).length, 1);
});
test("the page reads the public feed and labels sample data as sample", () => {
  const h = fs.readFileSync(new URL("../town/index.html", import.meta.url), "utf8");
  assert.match(h, /\/api\/town\/public/); assert.match(h, /sample bots/);
});
test("the owner feed still needs a sign-in; the public feed does not", async () => {
  const src = fs.readFileSync(new URL("../netlify/functions/town.mjs", import.meta.url), "utf8");
  assert.match(src, /if \(!owner && !worker\) return json\(401/); assert.match(src, /town\.snapshot\(pub\.sanitize\(bots\)/);
});
