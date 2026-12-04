// node tests/site-ads.test.mjs — paid website ads end to end: purchase -> personal setup -> live -> counted -> final report
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import crypto from "crypto"; import fs from "fs"; import os from "os"; import path from "path"; import { createRequire } from "module";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "ads-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: "whsec_test", MAIL_PROVIDER: "log", SITE_URL: "https://takekash.com" });
const require = createRequire(import.meta.url);
const ads = require("../lib/site-ads.cjs"); const wh = require("../netlify/functions/stripe-webhook.js");
const fn = (await import("../netlify/functions/site-ads.mjs")).default;
const brand = (await import("../netlify/functions/brand-request.mjs")).default;
const call = (p, method = "GET", body, ip = "1.1.1.1") => fn(new Request("https://takekash.com" + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }), { ip });
const send = (obj) => { const body = JSON.stringify(obj), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex");
  return wh.handler({ httpMethod: "POST", body, headers: { "stripe-signature": `t=${t},v1=${sig}`, "x-nf-site-id": "s", "x-nf-deploy-id": "d" }, blobs: Buffer.from(JSON.stringify({ url: `http://localhost:${port}`, token: "t" })).toString("base64") }); };

// unit
ok(ads.cleanCreative({ title: "x", text: "y", url: "http://a.com", slot: "strip" }).error, "http links refused");
ok(ads.cleanCreative({ title: "a".repeat(61), text: "y", url: "https://a.com", slot: "strip" }).error, "headline length enforced");
ok(!ads.verify(ads.sign("ad_1", "buyer", "k").replace(/.$/, "x"), "k"), "tampered token refused");
ok(ads.verify(ads.sign("ad_1", "buyer", "k"), "other") === null, "token from another secret refused");

ok(ads.isLive({ status: "pending", submittedAt: Date.now() - ads.AUTO_LIVE_MS - 1 }) && !ads.isLive({ status: "pending", submittedAt: Date.now() }), "pending ad goes live on its own after 2 hours");
ok(!ads.isLive({ status: "rejected", submittedAt: 0 }), "rejected ad never goes live");

// purchase
globalThis.__mailLog = [];
const sess = { id: "cs_live_ad1", payment_status: "paid", amount_total: 5000, payment_link: "plink_1Uj1sNETAghtnxCvsdaa1qPg",
  customer_details: { email: "maya@acme.example", name: "Maya Lopez", business_name: "Acme Energy" },
  custom_fields: [{ key: "link", label: { custom: "Link your ad should open (https://...)" }, text: { value: "https://acme.example/gamers" } }, { key: "page", label: { custom: "Page: Gear deals, Watch, Guides or any" }, text: { value: "gear deals" } }] };
ok((await send({ type: "checkout.session.completed", data: { object: sess } })).statusCode === 200, "ad purchase accepted");
const welcome = globalThis.__mailLog.find((m) => m.to === "maya@acme.example");
ok(welcome && /Acme Energy/.test(welcome.subject) && /Hey Maya/.test(welcome.html) && /acme\.example\/gamers/.test(welcome.html), "welcome is personal: brand, first name, their link");
const setupUrl = welcome.html.match(/https:\/\/takekash\.com\/ads\/setup\?t=([^"&]+)/); ok(setupUrl, "welcome has a personal setup link");
const T = setupUrl[1];
await send({ type: "checkout.session.completed", data: { object: sess } });
ok(globalThis.__mailLog.filter((m) => m.to === "maya@acme.example").length === 1, "Stripe retry does not send a second welcome");

let me = await (await call(`/api/site-ads/me?t=${T}`)).json();
ok(me.business === "Acme Energy" && me.draft.url === "https://acme.example/gamers" && me.draft.slot === "deals_top" && me.status === "setup", "setup page prefilled from checkout (brand, link, page)");
ok((await call(`/api/site-ads/me?t=bad.token`)).status === 403, "bad link refused");

// build
globalThis.__mailLog = [];
const save = await call(`/api/site-ads/setup?t=${T}`, "POST", { title: "Acme Energy: zero crash", text: "Clean energy for long streams. 20% off for GtaxZombies viewers.", url: "https://acme.example/gamers", slot: "deals_top" });
ok(save.status === 200 && (await save.json()).status === "pending", "ad saved, in review");
ok(globalThis.__mailLog.some((m) => m.to === "maya@acme.example" && /live by/.test(m.subject)), "brand gets their preview + go-live time");
const review = globalThis.__mailLog.find((m) => m.to === "takekashusa@gmail.com" && /Ad to review/.test(m.subject)); ok(review, "owner gets review email");
ok(!(await (await call("/api/site-ads/active")).json()).active.length, "not live before review window");

// owner approves -> live + brand told
globalThis.__mailLog = [];
const approve = review.html.match(/href="https:\/\/takekash\.com(\/api\/site-ads\/decide\?d=approve&amp;t=[^"]+)"/)[1].replace(/&amp;/g, "&");
ok((await call(approve)).status === 200, "owner approve link works");
ok(globalThis.__mailLog.some((m) => m.to === "maya@acme.example" && /You're live/.test(m.subject)), "brand told they're live");
const live = (await (await call("/api/site-ads/active")).json()).active; ok(live.length === 1 && live[0].slot === "deals_top" && !live[0].email, "public list has the ad and nothing private");

// counting: one view per visitor per hour; pack ends -> final report
const st = getStore("site-ads"); const rec = await st.get(`ad:${live[0].id}`, { type: "json" }); rec.purchasedViews = 3; await st.setJSON(`ad:${rec.id}`, rec);
await call("/api/site-ads/event", "POST", { id: rec.id, type: "view" }, "2.2.2.2");
await call("/api/site-ads/event", "POST", { id: rec.id, type: "view" }, "2.2.2.2");
await call("/api/site-ads/event", "POST", { id: rec.id, type: "click" }, "2.2.2.2");
me = await (await call(`/api/site-ads/me?t=${T}`)).json(); ok(me.views === 1 && me.clicks === 1, "repeat views from one visitor counted once");
globalThis.__mailLog = [];
await call("/api/site-ads/event", "POST", { id: rec.id, type: "view" }, "3.3.3.3");
await call("/api/site-ads/event", "POST", { id: rec.id, type: "view" }, "4.4.4.4");
me = await (await call(`/api/site-ads/me?t=${T}`)).json(); ok(me.status === "done" && me.views === 3, "campaign ends at the paid views");
ok(globalThis.__mailLog.some((m) => m.to === "maya@acme.example" && /wrap-up: 3 views, 1 click/.test(m.subject)), "brand gets final report");
ok(!(await (await call("/api/site-ads/active")).json()).active.length, "finished ad leaves the site");
ok((await call(`/api/site-ads/setup?t=${T}`, "POST", { title: "a", text: "b", url: "https://a.com", slot: "strip" })).status === 409, "closed campaign can't be edited");

// brand request -> personal plan
globalThis.__mailLog = [];
const br = await brand(new Request("https://takekash.com/api/brand-request", { method: "POST", body: JSON.stringify({ name: "Jordan Kim", email: "jordan@hyperx.example", company: "Volt Gear", product: "Volt X headset", type: "3-video bundle", budget: "$750 – $2,000", notes: "Launch is Jan 15" }) }), { ip: "5.5.5.5" });
ok(br.status === 200, "brand request accepted");
const plan = globalThis.__mailLog.find((m) => m.to === "jordan@hyperx.example");
ok(plan && /Volt Gear/.test(plan.subject) && /Hey Jordan/.test(plan.html) && /Volt X headset/.test(plan.html) && /Launch is Jan 15/.test(plan.html) && /3-video launch/.test(plan.html), "plan is built around their brand, product, ask and notes");
ok(globalThis.__mailLog.some((m) => m.to === "takekashusa@gmail.com" && /Brand request: Volt Gear/.test(m.subject)), "owner gets the request and the plan sent");
console.log(`site-ads: ${pass} passed`); await srv.stop(); process.exit(0);
