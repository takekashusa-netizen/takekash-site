// node tests/unit-economics.test.mjs: cost and take-home per clip (Stripe fee, partner commission, engine cost).
import E from "../lib/unit-economics.cjs";
import agentBot from "../lib/agent-bot.cjs";
import report from "../lib/growth-report.cjs";
let pass = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const r = E.rates({});
ok(r.feePct === 2.9 && r.feeFixed === 30 && r.enginePerClip === 0 && r.commissionPct === null, "defaults: Stripe US 2.9% + 30c, free engine, commission unset");
ok(E.stripeFee(2500, r) === 103, "fee on $25 is $1.03");
ok(E.stripeFee(9000, r) === 291, "fee on $90 is $2.91");
const b = E.breakdown({ amount: 2500, clips: 3 }, r);
ok(b.net === 2397 && b.netPerClip === 799 && b.costPerClip === 34, "basic: keep $23.97, $7.99 per clip, $0.34 cost per clip");
const rc = E.rates({ PARTNER_COMMISSION_PCT: "20" });
ok(E.breakdown({ amount: 5000, clips: 6, partner: true }, rc).commission === 1000, "20% commission on $50 partner sale");
ok(E.breakdown({ amount: 5000, clips: 6, partner: false }, rc).commission === 0, "no commission on a direct sale");
ok(E.breakdown({ amount: 5000, clips: 6, partner: true }, r).commission === 0, "no commission while the rate is unset");
ok(E.breakdown({ amount: 5000, clips: 6 }, E.rates({ ENGINE_COST_PER_CLIP_CENTS: "5" })).engine === 30, "engine cost per clip counts");
ok(E.rates({ STRIPE_FEE_PCT: "abc" }).feePct === 2.9, "bad override falls back to default");
const pk = E.packages({});
ok(pk.length === 3 && pk.every((p) => p.partner === null), "three packages, no partner column until the rate is set");
ok(E.packages({ PARTNER_COMMISSION_PCT: "10" }).every((p) => p.partner && p.partner.net < p.direct.net), "partner sale keeps less than direct");

const NOW = Date.parse("2026-12-10T00:00:00Z");
const orders = [
  { sku: "basic", clips: 3, amount: 2500, livemode: true, paidAt: "2026-12-08T00:00:00Z" },
  { sku: "premium", clips: 10, amount: 9000, livemode: true, paidAt: "2026-12-09T00:00:00Z", partner: "p1" },
  { sku: "basic", clips: 3, amount: 2500, livemode: false, paidAt: "2026-12-09T00:00:00Z" },
  { sku: "basic", clips: 3, amount: 2500, livemode: true, paidAt: "2026-12-09T00:00:00Z", refundedAt: "2026-12-09T01:00:00Z" },
  { sku: "standard", clips: 6, amount: 5000, livemode: true, paidAt: "2026-11-01T00:00:00Z" },
];
const w = E.fromOrders(orders, {}, { since: NOW - 7 * 864e5 });
ok(w.orders === 2 && w.clips === 13, "window: live, unrefunded, recent orders only");
ok(w.amount === 11500 && w.fee === 103 + 291 && w.net === 11500 - 394, "window totals");
ok(E.fromOrders(orders, {}).orders === 3, "no window: all live unrefunded orders");
const t = E.text({}, orders, NOW);
ok(t.includes("3 hand-picked clips: cost $0.34, keep $7.99") && t.includes("Partner commission not set"), "text per package and unset-rate note");
ok(t.includes("Last 30 days: 2 paid order(s), 13 clips"), "text 30-day line");
ok(E.text({}, [], NOW).includes("no paid live orders yet"), "text with no orders");
ok(agentBot.reply("/economics", { now: NOW, orders, env: {} }).includes("Per clip (direct sale)"), "/economics command answers");
ok(agentBot.HELP.includes("/economics"), "help lists /economics");

const { BlobsServer } = await import("@netlify/blobs/server");
const { setEnvironmentContext, getStore } = await import("@netlify/blobs");
const fs = await import("fs"), os = await import("os"), path = await import("path");
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "ue-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const os1 = getStore("orders");
for (const [i, o] of orders.entries()) await os1.setJSON(`order:${i}`, o);
const stores = { funnelStore: getStore("funnel"), abmStore: getStore("abm"), partnerStore: getStore("partners"), turnaroundStore: getStore("turnaround") };
const rep = await report.build({ ...stores, orderStore: os1, env: {} }, NOW);
ok(rep.html.includes("Per clip (7 days):</b> 2 paid order(s), 13 clips"), "weekly report shows per-clip line");
const rep0 = await report.build(stores, NOW);
ok(rep0.html.includes("no paid live orders this week"), "weekly report without an order store still builds");
await srv.stop();
console.log(`unit-economics: ${pass} checks passed`);
