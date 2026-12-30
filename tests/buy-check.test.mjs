import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import { createRequire } from "module";
import { BlobsServer } from "@netlify/blobs/server"; import { setEnvironmentContext } from "@netlify/blobs";
const require = createRequire(import.meta.url), B = require("../lib/buy-check.cjs"), { STORE_LINKS } = require("../lib/store-links.cjs"), E = require("../lib/ebooks.cjs");
const site = B.onSite(), ids = B.known(), now = Date.parse("2026-12-30T12:00:00Z"), env = { STRIPE_SECRET_KEY: "rk_x", STRIPE_WEBHOOK_SECRET: "whsec_x", SITE_URL: "https://site.example" };
const files = (skus = E.PACKS.map((p) => p.sku)) => ({ list: async () => ({ blobs: skus.map((s) => ({ key: "file:" + s })) }) }), res = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });
const web = ({ off = [], key = 200, checkout = 200, hook = 200 } = {}) => { const calls = []; const f = async (u, o = {}) => { calls.push(u);
  if (u.includes("/payment_links/")) return key === 200 ? res(200, { active: !off.includes(u.split("/").pop()) }) : res(key);
  if (u.endsWith("/api/ebook-checkout")) return checkout === 200 ? res(200, { url: "https://checkout.stripe.com/c/pay/cs_1" }) : res(checkout, { error: "no" });
  const m = /t=(\d+),v1=(\w+)/.exec(o.headers["stripe-signature"]); return res(m[2] === crypto.createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(`${m[1]}.${o.body}`).digest("hex") ? hook : 400); }; f.calls = calls; return f; };
const id = (r) => r.problems.map((p) => p.id);
test("every payment link on the site is known and on the delivery list", () => {
  assert.ok(Object.keys(site).length >= 20); for (const [u, pages] of Object.entries(site)) assert.ok(STORE_LINKS[ids[u]], `${u} on ${pages[0]}: add it to content/buy-links.json and lib/store-links.cjs`);
});
test("a healthy shop passes, and each kind of break is named", async () => {
  const ok = await B.run({ env, f: web(), files: files(), now, wait: 1 }); assert.deepEqual(ok.problems, []); assert.equal(ok.live, ok.links);
  const one = ids[Object.keys(site)[0]]; assert.deepEqual(id(await B.run({ env, f: web({ off: [one] }), files: files(), now, wait: 1 })), [`buy-off-${one}`]);
  assert.deepEqual(id(await B.run({ env, f: web({ checkout: 502 }), files: files(), now, wait: 1 })), ["buy-ebook"]); assert.deepEqual(id(await B.run({ env, f: web({ hook: 500 }), files: files(), now, wait: 1 })), ["buy-webhook"]);
  assert.deepEqual(id(await B.run({ env, f: web(), files: files(["legal"]), now })), ["buy-files"]); assert.deepEqual(id(await B.run({ env, f: web(), files: files(), now, site: { "https://buy.stripe.com/newlink12345": ["index.html"] } })), ["buy-unknown-ink12345"]);
  const refused = await B.run({ env, f: web({ key: 401 }), files: files(), now, wait: 1 }); assert.deepEqual(id(refused), ["buy-key-refused"]);
});
test("without a key it says so once, asks the owner, and never claims the links were confirmed", async () => {
  const f = web(), r = await B.run({ env: { ...env, STRIPE_SECRET_KEY: "" }, f, files: files(), now, wait: 1 }); assert.deepEqual(id(r), ["buy-key"]); assert.equal(r.live, 0); assert.match(r.notes[0], /not confirmed/); assert.ok(!f.calls.some((u) => /api\.stripe|ebook-checkout/.test(u)));
  const t = B.tasks(r); assert.equal(t[0].owner, "you"); assert.equal(t[0].priority, 1); assert.deepEqual(B.tasks(null), []);
  const part = await B.run({ env, f: web({ key: 403 }), files: files(), now, wait: 1 }); assert.deepEqual(part.problems, []); assert.match(part.notes[0], /Payment Links: Read/);
  assert.equal(B.due(null), true); assert.equal(B.due(r, now), true); assert.equal(B.due({ at: new Date(now - 36e5).toISOString(), problems: [] }, now), false); assert.equal(B.due({ at: new Date(now - 23 * 36e5).toISOString(), problems: [] }, now), true);
});
test("a paid order through every link on the site reaches the buyer and the owner", async () => {
  const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "buy-")), token: "t", port: 0 }), { port } = await srv.start(); setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
  Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: "whsec_x", MAIL_PROVIDER: "log", SITE_URL: "https://site.example" }); const wh = require("../netlify/functions/stripe-webhook.js"); let n = 0;
  try { for (const u of Object.keys(site)) {
    const link = ids[u], email = `buyer${++n}@x.com`, body = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: `cs_test_buy${n}`, payment_status: "paid", amount_total: 1900, subscription: `sub_${n}`, payment_link: link, customer_details: { email, business_name: "Acme" }, custom_fields: [] } } }), t = Math.floor(Date.now() / 1000); globalThis.__mailLog = [];
    const r = await wh.handler({ httpMethod: "POST", body, headers: { "stripe-signature": `t=${t},v1=${crypto.createHmac("sha256", "whsec_x").update(`${t}.${body}`).digest("hex")}`, "x-nf-site-id": "s", "x-nf-deploy-id": "d" }, blobs: Buffer.from(JSON.stringify({ url: `http://localhost:${port}`, token: "t" })).toString("base64") });
    assert.equal(r.statusCode, 200, `${STORE_LINKS[link].name}: ${r.body}`); assert.ok(globalThis.__mailLog.some((m) => m.to === email), `${STORE_LINKS[link].name}: the buyer heard nothing`); assert.ok(globalThis.__mailLog.some((m) => /^SALE: /.test(m.subject)), `${STORE_LINKS[link].name}: no sale alert`);
  } } finally { await srv.stop(); }
});
test("a site that is restarting is asked again before it is called broken; one that stays down is reported", async () => {
  let n = 0; const good = web(), blip = async (u, o) => { if (u.endsWith("/api/stripe-webhook") && n++ < 2) { if (n === 1) throw new Error("timeout"); return res(502); } return good(u, o); };
  assert.deepEqual((await B.run({ env, f: blip, files: files(), now, wait: 1 })).problems, []);
  const down = async (u, o) => { if (u.endsWith("/api/stripe-webhook")) throw new Error("timeout"); return good(u, o); }; assert.deepEqual(id(await B.run({ env, f: down, files: files(), now, wait: 1 })), ["buy-webhook"]);
});
