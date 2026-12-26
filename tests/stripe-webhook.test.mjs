// node tests/stripe-webhook.test.mjs — webhook verifies Stripe's signature and emails through the site mail layer
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import crypto from "crypto"; import fs from "fs"; import os from "os"; import path from "path"; import { createRequire } from "module";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "wh-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: "whsec_test", MAIL_PROVIDER: "log", SITE_URL: "https://site.example" });
delete process.env.RESEND_API_KEY;
const require = createRequire(import.meta.url);
const wh = require("../netlify/functions/stripe-webhook.js");
const send = (obj, secret = "whsec_test") => { const body = JSON.stringify(obj), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return wh.handler({ httpMethod: "POST", body, headers: { "stripe-signature": `t=${t},v1=${sig}`, "x-nf-site-id": "s", "x-nf-deploy-id": "d" }, blobs: Buffer.from(JSON.stringify({ url: `http://localhost:${port}`, token: "t" })).toString("base64") }); };
ok((await send({ type: "x" }, "whsec_wrong")).statusCode === 400, "bad signature rejected");
globalThis.__mailLog = [];
const r = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_1", payment_status: "paid", amount_total: 2700, metadata: { product: "ebook", sku: "legal" }, customer_details: { email: "b@x.com" } } } });
ok(r.statusCode === 200, "ebook sale handled without a Resend key");
const log = globalThis.__mailLog;
ok(log.some((m) => m.to === "b@x.com" && /download/i.test(m.subject)), "buyer gets download email through the mail layer");
ok(log.some((m) => m.to === "takekashusa@gmail.com" && /Ebook sale/.test(m.subject)), "owner alert goes to the owner email by default");
ok(!log.some((m) => /railway\.app/.test(m.html)), "no links to the old Railway site");
// Bank debit (ACH): checkout completes "unpaid", money lands days later. Deliver once, only when paid.
globalThis.__mailLog = [];
const achDone = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_ach", payment_status: "unpaid", amount_total: 2700, metadata: { product: "ebook", sku: "legal" }, customer_details: { email: "ach@x.com" } } } });
ok(achDone.statusCode === 200 && achDone.body === "awaiting bank payment" && !globalThis.__mailLog.some((m) => m.to === "ach@x.com"), "ACH checkout waits: no download before the money clears");
const achPaid = await send({ type: "checkout.session.async_payment_succeeded", data: { object: { id: "cs_test_ach", payment_status: "paid", amount_total: 2700, metadata: { product: "ebook", sku: "legal" }, customer_details: { email: "ach@x.com" } } } });
ok(achPaid.statusCode === 200 && globalThis.__mailLog.some((m) => m.to === "ach@x.com" && /download/i.test(m.subject)), "ACH payment cleared: buyer gets the download");
ok((await send({ type: "checkout.session.async_payment_failed", data: { object: { id: "cs_test_ach2", payment_status: "unpaid", metadata: { product: "ebook", sku: "legal" } } } })).body === "ignored", "failed bank payment delivers nothing");

// Store payment links (Clip Club, website ads, packs) must never get the EditFlow email.
globalThis.__mailLog = [];
const ad = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_ad", payment_status: "paid", amount_total: 5000, payment_link: "plink_1Uj1sNETAghtnxCvsdaa1qPg",
  customer_details: { email: "brand@x.com", business_name: "Acme Energy" }, custom_fields: [{ key: "link", label: { type: "custom", custom: "Link your ad should open" }, text: { value: "https://acme.example" } }] } } });
ok(ad.statusCode === 200 && ad.body === "store sale: site_ad", "website ad sale routed to the ad handler");
ok(globalThis.__mailLog.some((m) => m.to === "takekashusa@gmail.com" && /SALE: Website ad/.test(m.subject) && /acme\.example/.test(m.html)), "owner gets the ad sale with the link to promote");
ok(globalThis.__mailLog.some((m) => m.to === "brand@x.com" && /build your ad/.test(m.subject)), "ad buyer gets booking next steps");
ok(!globalThis.__mailLog.some((m) => /EditFlow/.test(m.subject)), "ad buyer never gets the EditFlow email");
globalThis.__mailLog = [];
const club = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_club", payment_status: "paid", amount_total: 500, payment_link: "plink_1UicvYETAghtnxCvsdyJJc1D", customer_details: { email: "kid@x.com" } } } });
ok(club.body === "store sale: clip_club" && globalThis.__mailLog.some((m) => m.to === "kid@x.com" && /Clip Club page/.test(m.subject)) && !globalThis.__mailLog.some((m) => m.to === "kid@x.com" && /EditFlow/.test(m.subject)), "Clip Club buyer gets their own page, never the EditFlow email");

// The local website checkout gets its own welcome; a link nobody listed only alerts the owner.
delete process.env.EDITFLOW_PAYMENT_LINK_ID;
globalThis.__mailLog = [];
const site = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_site", payment_status: "paid", amount_total: 27800, payment_link: "plink_1UoeHTETAghtnxCvuO6WikUN", customer_details: { email: "shop@x.com", business_name: "Acme Cuts" } } } });
ok(site.body === "store sale: website" && globalThis.__mailLog.some((m) => m.to === "shop@x.com" && /brief about Acme Cuts/.test(m.html)), "website buyer gets the website brief");
ok(!globalThis.__mailLog.some((m) => /EditFlow/.test(m.subject)), "website buyer never gets the EditFlow email");
globalThis.__mailLog = [];
const unlisted = await send({ type: "checkout.session.completed", data: { object: { id: "cs_test_unlisted", payment_status: "paid", amount_total: 900, payment_link: "plink_1NotListed", customer_details: { email: "new@x.com" } } } });
ok(unlisted.body === "unlisted payment link" && globalThis.__mailLog.some((m) => /ACTION NEEDED/.test(m.subject)) && !globalThis.__mailLog.some((m) => m.to === "new@x.com"), "unlisted link: owner alerted, buyer sent nothing");

// No signing secret on the host: the body is never trusted; the event is re-read from Stripe by id.
delete process.env.STRIPE_WEBHOOK_SECRET; process.env.STRIPE_SECRET_KEY = "sk_test_x";
const realFetch = globalThis.fetch; const asked = [];
globalThis.fetch = async (u, o) => { if (String(u).startsWith("https://api.stripe.com/v1/events/")) { asked.push(String(u));
  const id = String(u).split("/").pop();
  if (id === "evt_genuine12345") return new Response(JSON.stringify({ id, type: "checkout.session.completed", data: { object: { id: "cs_test_2", payment_status: "paid", amount_total: 2700, metadata: { product: "ebook", sku: "legal" }, customer_details: { email: "real@x.com" } } } }));
  return new Response('{"error":{}}', { status: 404 }); } return realFetch(u, o); };
const post = (obj) => wh.handler({ httpMethod: "POST", body: JSON.stringify(obj), headers: { "x-nf-site-id": "s", "x-nf-deploy-id": "d" }, blobs: Buffer.from(JSON.stringify({ url: `http://localhost:${port}`, token: "t" })).toString("base64") });
globalThis.__mailLog = [];
const forged = await post({ id: "evt_forged123456", type: "checkout.session.completed", data: { object: { metadata: { product: "ebook", sku: "legal" }, payment_status: "paid", customer_details: { email: "attacker@x.com" } } } });
ok(forged.statusCode === 400 && !globalThis.__mailLog.length, "no secret: forged event id is rejected, nothing sent");
ok((await post({ type: "x" })).statusCode === 400, "no secret: body without an event id is rejected");
const real = await post({ id: "evt_genuine12345", type: "anything", data: { object: { customer_details: { email: "attacker@x.com" } } } });
ok(real.statusCode === 200 && globalThis.__mailLog.some((m) => m.to === "real@x.com") && !globalThis.__mailLog.some((m) => m.to === "attacker@x.com"), "no secret: genuine event uses Stripe's copy, not the posted body");
globalThis.fetch = async (u, o) => String(u).startsWith("https://api.stripe.com/") ? new Response("{}", { status: 503 }) : realFetch(u, o);
ok((await post({ id: "evt_genuine12345" })).statusCode === 500, "no secret: Stripe unreachable -> 500 so Stripe retries");
globalThis.fetch = realFetch;
console.log(`stripe-webhook: ${pass} passed`); await srv.stop(); process.exit(0);
