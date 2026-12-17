// node tests/partners.test.mjs — referral / affiliate / creator links: join, visits, order credit, no self-referral
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "pt-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const P = (await import("../lib/partners.cjs")).default, store = getStore("partners");
const a = await P.join(store, { email: "Amy@Creator.co", name: "Amy Plays", kind: "creator" });
ok(/^AMYPLA[0-9A-F]{4}$/.test(a.code) && a.kind === "creator", "creator gets a readable code");
ok((await P.join(store, { email: "amy@creator.co" })).code === a.code, "same email -> same link (no duplicates)");
let threw = false; try { await P.join(store, { email: "nope" }); } catch { threw = true; } ok(threw, "bad email refused");
ok((await P.visit(store, a.code.toLowerCase())).visits === 1 && !(await P.visit(store, "../x")), "visits counted; bad codes ignored");
ok(!(await P.credit(store, a.code, { id: "r1", email: "amy@creator.co" })), "self-referral never credited");
const c = await P.credit(store, a.code, { id: "r2", email: "fan@x.com" });
ok(c.orders.length === 1 && /lead/.test(c.orders[0].reward), "free clip request from a creator link is a lead, not a payout");
const paid = await P.credit(store, a.code, { id: "order:cs_1", email: "fan@x.com", kind: "paid_order", amount: 4900, livemode: true });
ok(/commission: owed/.test(paid.orders[1].reward) && paid.orders[1].amount === 4900, "paid package -> commission owed with amount");
ok((await P.credit(store, a.code, { id: "r2", email: "fan@x.com" })).orders.length === 2, "same order never credited twice");
ok(/done/.test((await P.settle(store, a.code, "order:cs_1")).orders[1].reward), "owner marks reward done");
const r = await P.join(store, { email: "kim@x.com", name: "Kim", kind: "referral" });
ok(/3 clips each/.test((await P.credit(store, r.code, { id: "r3", email: "lee@y.com" })).orders[0].reward), "referral reward is clips, not cash");
const funnel = (await import("../lib/seo/funnel.cjs")).default;
ok(funnel.source("gads") === "paid_search" && funnel.source("press") === "press" && funnel.source("affiliate") === "partner", "growth-tree sources map");
const fstore = getStore("funnel"); await funnel.track(fstore, "src_youtube"); await funnel.track(fstore, "src_partner"); await funnel.track(fstore, "order_src_partner");
const rep = await funnel.report(fstore, 7);
ok(rep.tree.content.visits === 1 && rep.tree.influencer_affiliate_referral.orders === 1 && "seo" in rep.tree && "sem" in rep.tree, "growth tree rolls sources into branches");
console.log(`partners: ${pass} passed`); await srv.stop(); process.exit(0);
{
  const ps = getStore("partners-operator");
  const op = await P.join(ps, { email: "ed@agency.co", name: "Ed", kind: "operator" });
  ok(op.kind === "operator", "delivery partner kind is kept");
}
