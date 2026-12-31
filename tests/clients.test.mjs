// node tests/clients.test.mjs — every buyer's custom job: purchase -> private page -> brief -> personal plan; Clip Club monthly clips
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import crypto from "crypto"; import fs from "fs"; import os from "os"; import path from "path"; import { createRequire } from "module";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "cl-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: "whsec_test", MAIL_PROVIDER: "log", SITE_URL: "https://takekash.com" });
const require = createRequire(import.meta.url);
const C = require("../lib/clients.cjs"), G = require("../lib/partner-grants.cjs"), LINKS = require("../lib/store-links.cjs");
const wh = require("../netlify/functions/stripe-webhook.js");
const fn = (await import("../netlify/functions/clients.mjs")).default;
const { runMonthly } = await import("../netlify/functions/clients-run.mjs");
const call = (p, method = "GET", body) => fn(new Request("https://takekash.com" + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }), { ip: "1.1.1.1" });
const send = (obj) => { const body = JSON.stringify(obj), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex");
  return wh.handler({ httpMethod: "POST", body, headers: { "stripe-signature": `t=${t},v1=${sig}`, "x-nf-site-id": "s", "x-nf-deploy-id": "d" }, blobs: Buffer.from(JSON.stringify({ url: `http://localhost:${port}`, token: "t" })).toString("base64") }); };

// every live store link has a sensible offer
for (const [id, l] of Object.entries(LINKS.STORE_LINKS)) if (l.kind !== "site_ad") ok(!!C.BRIEF[C.offerFor(l).family], `brief exists for ${l.name}`);
ok(C.offerFor({ name: "Clip Club Pro", kind: "clip_club" }).clips === 20, "Pro = 20 clips");
{ const o = C.offerFor({ name: "Business Clips Monthly", kind: "plan" }), c = { offer: o, product: "Business Clips Monthly", active: true, brief: { business: "Acme Realty", videos: "https://youtube.com/@acme", approver: "Jane" } };
  ok(o.family === "business" && !C.dueGrant(c) && C.plan(c).some((l) => /10 to 20 clips a month for Acme Realty/.test(l)) && !C.BRIEF.business.includes("vibe"), "business clip buyers get their own brief, with no gaming questions and no automatic grant"); }
ok(!C.verify(C.sign("cl_1", "k").replace(/.$/, "x"), "k"), "tampered client link refused");

// Clip Club purchase
globalThis.__mailLog = [];
const PRO = "plink_1UicyMETAghtnxCvGVZru4JO";
const r = await send({ type: "checkout.session.completed", data: { object: { id: "cs_live_club1", payment_status: "paid", amount_total: 1500, payment_link: PRO, subscription: "sub_123",
  customer_details: { email: "Kid@X.com", name: "Jayden Smith" } } } });
ok(r.body === "store sale: clip_club", "Clip Club sale handled");
const welcome = globalThis.__mailLog.find((m) => m.to === "kid@x.com");
ok(welcome && /Jayden/.test(welcome.subject) && /20 clips/.test(welcome.html) && /\/client\?t=/.test(welcome.html), "buyer gets a welcome by first name with their own page link");
ok(globalThis.__mailLog.some((m) => /SALE: Clip Club Pro/.test(m.subject)), "owner still gets the sale alert");
ok((await G.total(getStore("clip-quota"), "kid@x.com")) === 20, "this month's 20 clips are on the account right away");
await send({ type: "checkout.session.completed", data: { object: { id: "cs_live_club1", payment_status: "paid", amount_total: 1500, payment_link: PRO, subscription: "sub_123", customer_details: { email: "kid@x.com", name: "Jayden Smith" } } } });
ok((await G.total(getStore("clip-quota"), "kid@x.com")) === 20, "Stripe retry doesn't double-grant");

const t = welcome.html.match(/client\?t=([^"&]+)/)[1];
let me = await (await call(`/api/clients/me?t=${t}`)).json();
ok(me.firstName === "Jayden" && me.family === "club" && me.questions.some((q) => q.key === "vibe") && /20 clips a month, each up to 60 seconds/.test(me.plan[0]), "page shows their plan and the right brief");
ok((await call(`/api/clients/brief`, "POST", { t, brief: { platforms: ["TikTok"] } })).status === 400, "channel link required for clips");
ok((await call(`/api/clients/brief`, "POST", { t, brief: { channel: "https://twitch.tv/jayden" } })).status === 400, "Clip Club needs the 18+/parent confirmation");
globalThis.__mailLog = [];
const saved = await call(`/api/clients/brief`, "POST", { t, brief: { channel: "https://twitch.tv/jayden", platforms: ["TikTok", "Nope"], content: "Warzone", vibe: ["Clutch plays", "Funny moments"], captions: "Big bold word-by-word", avoid: "swearing", age: true } });
me = await saved.json();
ok(saved.status === 200 && me.brief.platforms.join() === "TikTok", "brief saved, unknown options dropped");
ok(me.plan.some((l) => /twitch\.tv\/jayden/.test(l)) && me.plan.some((l) => /Clutch plays, Funny moments/.test(l)) && me.plan.some((l) => /skip: swearing/.test(l)), "plan is built from their answers");
ok(globalThis.__mailLog.some((m) => m.to === "kid@x.com" && /Your plan, Jayden/.test(m.subject)) && globalThis.__mailLog.some((m) => /CLIENT BRIEF: Jayden Smith/.test(m.subject) && /Warzone/.test(m.html)), "client gets the plan, owner gets the brief");
ok((await call(`/api/clients/me?t=bad.token`)).status === 404, "bad link refused");

// monthly clips: nothing new this month, next month +20 with an email; stops when the subscription ends
const store = getStore("clients"), quota = getStore("clip-quota"), sent = [];
ok((await runMonthly({ store, quota, env: process.env, send: async (m) => sent.push(m) })) === 0, "no double grant in the signup month");
const next = Date.now() + 32 * 864e5;
ok((await runMonthly({ store, quota, env: process.env, now: next, send: async (m) => sent.push(m) })) === 1 && (await G.total(quota, "kid@x.com")) === 40 && /20 fresh clips/.test(sent[0].subject), "next month: +20 clips and an email");
await send({ type: "customer.subscription.deleted", data: { object: { id: "sub_123", status: "canceled", items: { data: [] } } } });
ok((await runMonthly({ store, quota, env: process.env, now: next + 32 * 864e5, send: async () => {} })) === 0, "cancelled: no more monthly clips");

// agent and overlay buyers get their own briefs
globalThis.__mailLog = [];
await send({ type: "checkout.session.completed", data: { object: { id: "cs_live_agent", payment_status: "paid", amount_total: 10000, payment_link: "plink_1Uid2SETAghtnxCvJXVzZida", customer_details: { email: "boss@acme.com", name: "Dana Lee", business_name: "Acme Realty" } } } });
const aw = globalThis.__mailLog.find((m) => m.to === "boss@acme.com");
ok(aw && /Acme Realty/.test(aw.html), "agent welcome names their business");
const at = aw.html.match(/client\?t=([^"&]+)/)[1];
const am = await (await call(`/api/clients/brief`, "POST", { t: at, brief: { business: "Acme Realty", job: ["Document intake and sorting"], tools: "Gmail", volume: "40 docs", win: "Same-day intake" } })).json();
ok(am.plan[0] === "An AI agent working for Acme Realty" && am.plan.some((l) => /Document intake/.test(l)), "agent plan built from their brief");
await send({ type: "checkout.session.completed", data: { object: { id: "cs_live_ov", payment_status: "paid", amount_total: 8900, payment_link: "plink_1UimlXETAghtnxCvaClD1QhO", customer_details: { email: "s@x.com", name: "Sam" } } } });
const ot = globalThis.__mailLog.find((m) => m.to === "s@x.com").html.match(/client\?t=([^"&]+)/)[1];
const om = await (await call(`/api/clients/me?t=${ot}`)).json();
ok(om.family === "overlay" && om.questions.some((q) => q.key === "colors"), "overlay buyer gets design questions");
console.log(`clients: ${pass} passed`); await srv.stop(); process.exit(0);
