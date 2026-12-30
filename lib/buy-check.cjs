// Tests every way to buy on the site, from the button to the delivery, so a broken one is found by us and not by a customer.
//   1. Payment links: each buy.stripe.com link on a page is known, is on the delivery list and is switched on in Stripe.
//   2. Ebook checkout: starts a real checkout, as a buyer would, and must get a Stripe page back. Nobody is charged; it expires by itself.
//   3. Delivery: the ebook files are in place, and the sale webhook refuses a forged event and accepts a signed one.
// The result lives in the "health" store under "buy-check". Problems go into the health email and onto the Hand-off board, and clear by themselves.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.resolve(__dirname, ".."), LINK = /https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+/g, SKIP = new Set(["node_modules", "tests", "docs", ".git", "selfhost", "hub"]);
const { STORE_LINKS } = require("./store-links.cjs");
const known = () => JSON.parse(fs.readFileSync(path.join(ROOT, "content/buy-links.json"), "utf8")).links;

// Every payment link a visitor can press, with the pages it is on.
function onSite(root = ROOT) {
  const out = {}, walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name), rel = path.relative(root, f);
    if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith(".")) walk(f); }
    else if (/\.html$/.test(e.name) || /^(lib|netlify\/functions)\/.*\.(cjs|mjs|js)$/.test(rel)) for (const u of new Set(fs.readFileSync(f, "utf8").match(LINK) || [])) (out[u] ||= []).push(rel); } };
  walk(root); return out;
}
const page = (f) => "/" + f.replace(/index\.html$/, "").replace(/\/$/, "");
async function run({ env = process.env, f = fetch, files, site = onSite(), ids = known(), now = Date.now(), wait = 20000, base = env.SITE_URL || "https://takekash.com" } = {}) {
  const problems = [], notes = [], bad = (id, text, need = "claude") => problems.push({ id, text, need }), key = env.STRIPE_SECRET_KEY, tries = async (u, o, left) => {   // a site that is restarting answers late or with a 502: wait and ask again before calling it broken
    let r, err; try { r = await f(u, { ...o, signal: AbortSignal.timeout(15000) }); } catch (e) { err = e; }
    if (left && (err || [502, 503, 504].includes(r.status))) { await new Promise((d) => setTimeout(d, wait)); return tries(u, o, left - 1); }
    if (err) throw err; return r;
  }, get = (u, o = {}) => tries(u, o, 2);
  const stripe = (p) => get(`https://api.stripe.com/v1/${p}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!key) bad("buy-key", "The ebook Buy buttons and the Manage billing button do not work: the site has no Stripe key. Add STRIPE_SECRET_KEY in Railway (site service, Variables).", "you");
  // 1. payment links
  let live = 0, unsure = 0;
  for (const [url, pages] of Object.entries(site)) {
    const id = ids[url], name = id && STORE_LINKS[id] ? STORE_LINKS[id].name : url.slice(-12), where = [...new Set(pages.map(page))].slice(0, 3).join(", ");
    if (!id || !STORE_LINKS[id]) { bad(`buy-unknown-${url.slice(-8)}`, `A buy button on ${where} uses a payment link that is not on the delivery list, so its buyer would get nothing automatically.`); continue; }
    if (!key) { unsure++; continue; }
    try { const r = await stripe(`payment_links/${id}`); if (r.status === 401) { bad("buy-key-refused", "Stripe refuses the site's key. Make a new restricted key and put it in STRIPE_SECRET_KEY in Railway.", "you"); unsure++; break; }
      if (r.status === 403) { unsure++; continue; } if (!r.ok) { if (r.status === 404) bad(`buy-gone-${id}`, `The "${name}" buy button (${where}) points to a payment link Stripe does not know.`); else unsure++; continue; }
      if ((await r.json()).active) live++; else bad(`buy-off-${id}`, `The "${name}" buy button (${where}) is switched off in Stripe, so nobody can buy it.`);
    } catch { unsure++; }
  }
  if (unsure) notes.push(`${unsure} payment link${unsure > 1 ? "s" : ""} not confirmed with Stripe${key ? " (give the key Payment Links: Read)" : " (no key)"}`);
  // 2. a real ebook checkout, started the way a buyer does
  const E = require("./ebooks.cjs");
  if (key && !problems.some((p) => p.id === "buy-key-refused")) {
    const sku = E.PACKS[Math.floor(now / 864e5) % E.PACKS.length].sku;   // a different pack each day
    try { const r = await get(`${base}/api/ebook-checkout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku }) }), d = await r.json().catch(() => ({}));
      if (r.status === 429) notes.push("ebook checkout not tested: too many tries this hour"); else if (!r.ok || !/^https:\/\/checkout\.stripe\.com\//.test(d.url || "")) bad("buy-ebook", `The ebook Buy button fails (answer ${r.status}). The key needs Checkout Sessions: Write.`, "you");
    } catch { bad("buy-ebook", "The ebook Buy button does not answer."); }
  }
  // 3. delivery
  if (files) { const have = new Set((await files.list({ prefix: "file:" })).blobs.map((b) => b.key.slice(5))), miss = E.PACKS.filter((p) => !have.has(p.sku)); if (miss.length) bad("buy-files", `${miss.length} of ${E.PACKS.length} ebook files are not on the site, so buyers could not download: ${miss.map((p) => p.short).join(", ")}.`); }
  if (env.STRIPE_WEBHOOK_SECRET) {
    const body = JSON.stringify({ id: "evt_selftest", type: "takekash.selftest", data: { object: {} } }), t = Math.floor(now / 1000), sign = (s) => `t=${t},v1=${crypto.createHmac("sha256", s).update(`${t}.${body}`).digest("hex")}`, send = async (s) => (await get(`${base}/api/stripe-webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": sign(s) }, body })).status;
    try { const forged = await send("not-the-secret"), real = await send(env.STRIPE_WEBHOOK_SECRET);
      if (forged !== 400) bad("buy-webhook-open", `The sale webhook accepted a forged event (answer ${forged}).`); if (real !== 200) bad("buy-webhook", `The sale webhook refuses a signed event (answer ${real}), so buyers would not get what they paid for.`);
    } catch { bad("buy-webhook", "The sale webhook does not answer, so buyers would not get what they paid for."); }
  } else bad("buy-webhook-secret", "Sales cannot be delivered: STRIPE_WEBHOOK_SECRET is not set in Railway (site service, Variables).", "you");
  return { at: new Date(now).toISOString(), links: Object.keys(site).length, live, problems, notes };
}
// Once a day while all is well; every run (hourly) while something is broken, so a fix shows quickly.
const due = (last, now = Date.now()) => !last || !!last.problems.length || now - Date.parse(last.at) > 22 * 3600e3;
const problems = (last) => (last ? last.problems.map(({ id, text }) => ({ id, text })) : []);
// The same findings as Hand-off tasks. They close by themselves when the check passes.
const tasks = (last) => (last ? last.problems.map((p) => ({ key: `buy:${p.id}`, title: p.id === "buy-key" ? "Add the Stripe key: ebook Buy buttons are broken" : `Buy button check: ${p.id.replace(/^buy-/, "").replace(/-/g, " ")}`, detail: p.text, owner: p.need, priority: 1, url: p.need === "you" ? "https://railway.com/dashboard" : "" })) : []);
module.exports = { run, onSite, known, due, problems, tasks };
