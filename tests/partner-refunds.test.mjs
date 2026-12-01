// node tests/partner-refunds.test.mjs — refunds reverse partner credit; same-card self-referral is blocked or reversed
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "pr-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const P = (await import("../lib/partners.cjs")).default, R = (await import("../lib/refunds.cjs")).default;
const ps = getStore("partners"), orders = getStore("orders");
const a = await P.join(ps, { email: "amy@creator.co", name: "Amy", kind: "affiliate" });

// refund of an owed commission -> reversed
await P.credit(ps, a.code, { id: "order:cs_1", email: "fan@x.com", kind: "paid_order", amount: 4900, livemode: true, fp: "fpFAN" });
await orders.setJSON("order:cs_1", { sid: "cs_1", partner: a.code, pi: "pi_1" }); await orders.setJSON("pi:pi_1", { sid: "cs_1" });
let r = await R.handle({ orders, partnerStore: ps, charge: { payment_intent: "pi_1", refunded: true } });
let p = await P.get(ps, a.code);
ok(r.reversed && /^reversed \(refund\)/.test(p.orders[0].reward), "full refund reverses an owed commission");
ok((await orders.get("order:cs_1", { type: "json" })).refundedAt, "order marked refunded");
r = await R.handle({ orders, partnerStore: ps, charge: { payment_intent: "pi_1", refunded: true } });
ok((await P.get(ps, a.code)).orders[0].reward === p.orders[0].reward, "refund webhook retried: no change (idempotent)");
ok(!/reversed/.test(P.owedCsv([await P.get(ps, a.code)])), "reversed credit leaves the owed CSV");

// refund after payout -> clawback owed
await P.credit(ps, a.code, { id: "order:cs_2", email: "fan2@x.com", kind: "paid_order", amount: 9900, livemode: true });
await P.settle(ps, a.code, "order:cs_2");
await orders.setJSON("order:cs_2", { sid: "cs_2", partner: a.code });
r = await R.handle({ orders, partnerStore: ps, charge: { payment_intent: "pi_2", refunded: true }, lookupSession: async (pi) => (pi === "pi_2" ? "cs_2" : null) });
p = await P.get(ps, a.code);
ok(/^clawback: owed/.test(p.orders[1].reward) && /clawback/.test(P.owedCsv([p])), "refund after payout -> clawback owed, shown in CSV (Stripe lookup for older orders)");
ok(!(await R.handle({ orders, partnerStore: ps, charge: { payment_intent: "pi_none", refunded: true } })).found, "unknown payment intent ignored");
ok(!(await R.handle({ orders, partnerStore: ps, charge: {} })).found, "charge without payment intent ignored");

// same card, different email -> no credit
ok(!(await P.credit(ps, a.code, { id: "order:cs_3", email: "alt@y.com", kind: "paid_order", amount: 4900, fp: "fpAMY", cardEmails: ["Amy@Creator.co"] })), "partner paying with own card under a second email gets no credit");
// credited first, partner later buys with that card -> reversed
await P.credit(ps, a.code, { id: "order:cs_4", email: "alt2@y.com", kind: "paid_order", amount: 4900, fp: "fpAMY2" });
const hits = await P.selfCardCheck(ps, "amy@creator.co", "fpAMY2");
p = await P.get(ps, a.code);
ok(hits.length === 1 && /self-referral \(same card\)/.test(p.orders.find((o) => o.id === "order:cs_4").reward), "partner's later purchase on the same card reverses the earlier credit");
ok((await P.selfCardCheck(ps, "stranger@z.com", "fpAMY2")).length === 0 && (await P.selfCardCheck(ps, "amy@creator.co", "")).length === 0, "non-partners and missing fingerprints change nothing");

// leaderboard ignores reversed credits
for (const n of ["Bo", "Cy"]) await P.join(ps, { email: `${n}@x.com`, name: n });
const b = await P.board(ps);
await P.credit(ps, a.code, { id: "order:cs_5", email: "fan5@x.com", kind: "paid_order", amount: 4900 });
const b2 = await P.board(ps);
ok(b.shown && !b.partners.some((x) => x.name === "Amy") && b2.partners.find((x) => x.name === "Amy").orders === 1, "leaderboard counts only credits that still stand");
console.log(`partner-refunds: ${pass} passed`); await srv.stop(); process.exit(0);
