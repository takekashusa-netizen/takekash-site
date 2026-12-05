import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("../lib/reviews.cjs");
test("asks once, ~2 days after delivery, never the owner", () => {
  const now = Date.parse("2026-12-10T12:00:00Z"), ago = (h) => new Date(now - h * 3600e3).toISOString();
  assert.equal(R.shouldAsk({ status: "delivered", email: "a@x.com", finishedAt: ago(50) }, "o@x.com", now), true);
  assert.equal(R.shouldAsk({ status: "delivered", email: "a@x.com", finishedAt: ago(10) }, "o@x.com", now), false);
  assert.equal(R.shouldAsk({ status: "delivered", email: "a@x.com", finishedAt: ago(120) }, "o@x.com", now), false);
  assert.equal(R.shouldAsk({ status: "delivered", email: "a@x.com", finishedAt: ago(50), reviewAskedAt: ago(1) }, "o@x.com", now), false);
  assert.equal(R.shouldAsk({ status: "delivered", email: "o@x.com", finishedAt: ago(50) }, "o@x.com", now), false);
  assert.equal(R.shouldAsk({ status: "failed", email: "a@x.com", finishedAt: ago(50) }, "o@x.com", now), false);
});
test("tokens are scoped by use and clean() bounds input", () => {
  const t = R.sign({ id: "x" }, "k", "approve");
  assert.ok(R.verify(t, "k", "approve")); assert.equal(R.verify(t, "k", "ask"), null); assert.equal(R.verify(t + "x", "k", "approve"), null);
  const v = R.clean({ stars: 9, quote: "a".repeat(500), name: "<b>Jay</b>", share: "true" });
  assert.equal(v.stars, 5); assert.equal(v.quote.length, 280); assert.equal(v.name, "bJayb"); assert.equal(v.share, false);
});
