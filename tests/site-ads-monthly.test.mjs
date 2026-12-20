// Monthly website ads: every paid renewal adds a month of views, once per invoice, and wakes a finished ad.
import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "module";
const require = createRequire(import.meta.url); const A = require("../lib/site-ads.cjs");
test("subscription is kept on the ad record", () => {
  const ad = A.fromSession({ id: "cs_1", subscription: "sub_9", customer_details: { email: "a@b.co", name: "Ana" }, custom_fields: [] });
  assert.equal(ad.subscription, "sub_9"); assert.equal(ad.purchasedViews, A.PACK_VIEWS);
});
test("renewal adds a month of views once and puts a finished ad back live", () => {
  const ad = { id: "ad_x", status: "done", creative: { slot: "strip" }, purchasedViews: 5000, views: 5000, endedAt: 1 };
  assert.equal(A.refill(ad, "in_1", 10), true);
  assert.equal(ad.purchasedViews, 10000); assert.equal(ad.status, "live"); assert.equal(ad.endedAt, null);
  assert.equal(A.refill(ad, "in_1", 11), false); assert.equal(ad.purchasedViews, 10000);
});
test("an ad never set up or rejected is not switched on by a renewal", () => {
  const setup = { status: "setup", purchasedViews: 5000 }, rejected = { status: "rejected", creative: {}, purchasedViews: 5000 };
  A.refill(setup, "in_2"); A.refill(rejected, "in_3");
  assert.equal(setup.status, "setup"); assert.equal(rejected.status, "rejected"); assert.equal(setup.purchasedViews, 10000);
});
