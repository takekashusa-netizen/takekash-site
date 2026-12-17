import test from "node:test"; import assert from "node:assert/strict";
import S from "../lib/scorecard.cjs";
const now = Date.parse("2026-12-20T12:00:00Z"), t = (d) => Math.floor((now - d * 864e5) / 1000);
const sub = (status, plan, interval, created, canceled_at) => ({ status, created, canceled_at, items: { data: [{ price: { recurring: { interval }, product: { metadata: { plan } } } }] } });
test("summarizes members, annual share, new and cancelled", () => {
  const s = S.summarize([sub("active", "member", "year", t(2)), sub("active", "premium", "month", t(30)), sub("canceled", "member", "month", t(40), t(1)), sub("active", "other", "month", t(1))], now);
  assert.deepEqual([s.active, s.annual, s.monthly, s.premium, s.newThisWeek, s.cancelledThisWeek, s.annualShare], [2, 1, 1, 1, 1, 1, 50]);
});
test("without a Stripe key it says not connected and never calls out", async () => {
  const r = await S.build({}, () => { throw new Error("should not fetch"); }, now);
  assert.equal(r.connected, false); assert.match(S.html(r), /Not connected yet/);
});
