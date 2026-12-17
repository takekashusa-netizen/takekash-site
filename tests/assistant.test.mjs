import test from "node:test"; import assert from "node:assert/strict";
import A from "../lib/assistant.cjs";

const IX = A.index(A.loadDocs());
test("indexes the site's own pages plus the facts", () => {
  assert.ok(IX.docs.length > 50);
  assert.ok(IX.docs.some((d) => d.url.startsWith("/blog/")));
  assert.ok(IX.docs.some((d) => d.url.startsWith("/guides/")));
});
test("finds the right page for common questions", () => {
  assert.equal(A.search(IX, "how much is clip club")[0].url, "/clip-studio#club");
  assert.ok(A.search(IX, "best controller for warzone back paddles").some((h) => h.url === "/guides/best-controller-for-warzone"));
  assert.ok(A.search(IX, "stream title ideas warzone").some((h) => h.url === "/blog/warzone-stream-title-ideas"));
});
test("orders, refunds and quotes go to a person", () => {
  for (const q of ["I want a refund", "where is my order", "cancel my subscription", "can I get a custom quote"]) assert.ok(A.needsHuman(q), q);
  assert.ok(!A.needsHuman("what mic should I buy"));
});
test("fallback answers with a link, or offers a person", () => {
  assert.match(A.fallback(A.search(IX, "clip club price")), /\/clip-studio/);
  assert.match(A.fallback([]), /Talk to a person/);
});
test("model call sends context and rules, returns text", async () => {
  let sent;
  const f = async (url, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ content: [{ type: "text", text: "Starter is $5 a month. /clip-studio" }] }) }; };
  const r = await A.ask("price?", [{ role: "user", content: "hi" }], A.search(IX, "clip club price"), { key: "k", fetchImpl: f });
  assert.equal(r, "Starter is $5 a month. /clip-studio");
  assert.equal(sent.model, A.MODEL); assert.match(sent.system, /competitors/); assert.match(sent.messages.at(-1).content, /CONTEXT:/);
  assert.ok(sent.max_tokens <= 600);
});
test("model errors throw so the endpoint falls back", async () => {
  await assert.rejects(A.ask("q", [], [], { key: "k", fetchImpl: async () => ({ ok: false, status: 500 }) }));
});
test("no-model answers read cleanly", () => {
  for (const q of ["what mic should I buy", "best monitor for ps5", "what settings for obs"]) {
    const a = A.fallback(A.search(IX, q), q, false);
    assert.doesNotMatch(a, /Send me the kit|Email me|Read free →|By GtaxZombies/, q);
    assert.match(a, /^[A-Z]/, q);
  }
  assert.match(A.fallback(A.search(IX, "refund"), "refund", true), /\/portal/);
});
test("question log redacts contact details and summarizes gaps", async () => {
  const m = new Map(); const store = { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, v) };
  const now = new Date("2026-12-05T15:00:00Z");
  await A.logQuestion(store, "email me at joe@example.com or 555-123-4567", [], false, now);
  await A.logQuestion(store, "how much is clip club", A.search(IX, "how much is clip club"), false, now);
  const log = m.get("log");
  assert.doesNotMatch(log[0].q, /joe@|555/);
  const s = A.insights(log, now);
  assert.equal(s.count, 2); assert.equal(s.topPages[0][0], "/clip-studio#club"); assert.equal(s.gaps.length, 1);
});
test("indexes every public page but never private areas", () => {
  const urls = new Set(IX.docs.filter((d) => !d.fact).map((d) => d.url));
  for (const u of ["/seo/warzone", "/tools/apex-legends", "/ebooks/real-estate", "/brands", "/sermon-clips"]) assert.ok(urls.has(u), u);
  for (const u of urls) assert.doesNotMatch(u, /^\/(admin|portal|client|confirm|unsubscribe)/);
  assert.match(A.SYSTEM, /general questions/);
});

test("membership questions find the membership page", () => {
  assert.equal(A.search(IX, "how much is the membership yearly")[0].url, "/membership");
});

test("publish queue groups repeat unanswered questions", () => {
  const now = new Date("2026-12-05T15:00:00Z"), at = now.toISOString();
  const log = [1, 2, 3].map(() => ({ at, q: "do you make zzqx widgets?", url: null, score: 0, ai: false })).concat([{ at, q: "yyvw gadgets", url: null, score: 1, ai: false }]);
  const s = A.insights(log, now);
  assert.equal(s.ideas[0].n, 3); assert.match(s.ideas[0].title, /^Do you make/); assert.equal(s.ideas.length, 2);
});
