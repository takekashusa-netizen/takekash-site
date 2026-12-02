// node tests/partner-grants.test.mjs: referral rewards granted automatically on paid orders, capped, refundable.
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "pg-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const G = (await import("../lib/partner-grants.cjs")).default, P = (await import("../lib/partners.cjs")).default;
const D = (await import("../lib/seo/delivery.cjs")).default, R = (await import("../lib/refunds.cjs")).default;
const ps = getStore("partners"), quota = getStore("clip-quota"), orders = getStore("orders");
const NOW = new Date("2026-12-05T12:00:00Z");

ok(G.capFrom({}) === 3 && G.capFrom({ PARTNER_AUTOGRANT_MONTHLY_CAP: "0" }) === 0 && G.capFrom({ PARTNER_AUTOGRANT_MONTHLY_CAP: "x" }) === 3, "cap: default 3, 0 = off, junk = default");
ok(await G.grant(quota, "A@x.co", "g1") === true && await G.grant(quota, "a@x.co", "g1") === false, "grant is idempotent and email-normalized");
ok(await G.total(quota, "a@x.co") === 3, "bonus total");
ok(await G.revoke(quota, "a@x.co", "g1") === true && await G.total(quota, "a@x.co") === 0, "revoke removes it");

const ref = await P.join(ps, { email: "ref@x.co", name: "Rae", kind: "referral" });
const aff = await P.join(ps, { email: "aff@x.co", name: "Al", kind: "affiliate" });
async function paid(code, i, { livemode = true, amount = 2500, email = `buyer${i}@x.co` } = {}) {
  const id = `order:cs_live_${i}`;
  const p = await P.credit(ps, code, { id, email, kind: "paid_order", amount, livemode });
  return { id, email, res: await G.autoGrant({ partnerStore: ps, quota, partner: p, order: { id, email, amount, livemode }, env: {}, now: NOW }) };
}
const o1 = await paid(ref.code, 1);
ok(o1.res.granted, "paid live referral order is auto-granted");
ok(await G.total(quota, "buyer1@x.co") === 3 && await G.total(quota, "ref@x.co") === 3, "buyer and partner each get 3 clips");
const line = (await P.get(ps, ref.code)).orders.find((o) => o.id === o1.id);
ok(line.reward === "3 clips each: done (auto)" && line.autoGrantedAt, "reward marked done (auto)");
ok(!P.owedCsv([await P.get(ps, ref.code)]).includes(o1.id), "auto-granted reward leaves the owed CSV");
ok((await paid(ref.code, 99, { livemode: false })).res.granted === false, "test-mode order is not granted");
ok((await paid(aff.code, 2)).res.granted === false, "affiliate orders are commission, not clips");
await paid(ref.code, 3); await paid(ref.code, 4);
const o5 = await paid(ref.code, 5);
ok(o5.res.granted === false && /cap 3/.test(o5.res.reason), "fourth grant in a month hits the cap");
ok((await P.get(ps, ref.code)).orders.find((o) => o.id === o5.id).reward === "3 clips each: owed", "over the cap stays owed for the owner");
ok(await G.total(quota, "ref@x.co") === 9, "partner holds 3 grants (9 clips)");
const again = await G.autoGrant({ partnerStore: ps, quota, partner: await P.get(ps, ref.code), order: { id: o1.id, email: o1.email, amount: 2500, livemode: true }, now: NOW });
ok(again.granted && await G.total(quota, "buyer1@x.co") === 3, "re-running a grant never doubles it");

// bonus clips are spendable once the free allowance is gone
const r1 = await D.reserve(quota, "buyer1@x.co", "free", "j1");
ok(r1.clips === 3 && r1.slots.every((k) => k.includes(":free:")), "plan clips are spent first");
const r2 = await D.reserve(quota, "buyer1@x.co", "free", "j2");
ok(r2.clips === 3 && r2.slots.every((k) => k.includes(":bonus:")) && r2.left === 0, "then the bonus clips");
ok((await D.reserve(quota, "buyer1@x.co", "free", "j3")).clips === 0, "and then nothing: no double spend");

// refund removes both grants and does not create a clawback
const sid = o1.id.slice("order:".length);
await orders.setJSON(`order:${sid}`, { sid, partner: ref.code, email: o1.email }); await orders.setJSON("pi:pi_1", { sid });
const rf = await R.handle({ orders, partnerStore: ps, quota, charge: { payment_intent: "pi_1" }, now: NOW });
ok(rf.reversed, "refund reverses the credit");
ok(await G.total(quota, "buyer1@x.co") === 0 && await G.total(quota, "ref@x.co") === 6, "refund removes the buyer's and the partner's grant");
ok(/^reversed \(refund\)/.test((await P.get(ps, ref.code)).orders.find((o) => o.id === o1.id).reward), "auto-granted reward becomes reversed, not clawback owed");
await srv.stop();
console.log(`partner-grants: ${pass} checks passed`);
