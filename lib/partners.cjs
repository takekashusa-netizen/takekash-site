// TakeKash Partners: one program for referrals (customers), affiliates (marketers) and creators (influencers).
// A partner gets a link takekash.com/?r=CODE. The site keeps the first partner a visitor came from for 30 days,
// counts visits, and credits every clip order that visitor places. Self-referrals never count.
// Rewards: referral -> both sides get 3 extra clips (granted by the owner in the Command Center);
// affiliate / creator -> commission on paid packages at the rate the owner sets (PARTNER_COMMISSION_PCT); payouts are
// made by the owner, never automatically.
const crypto = require("crypto");
const KINDS = ["referral", "affiliate", "creator"];
const CODE = /^[A-Z0-9]{4,12}$/;
const norm = (e) => String(e || "").trim().toLowerCase();
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;

function makeCode(name) {
  const base = String(name || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "TK";
  return base + crypto.randomBytes(2).toString("hex").toUpperCase();
}
async function join(store, { email, name, kind }, now = new Date()) {
  email = norm(email);
  if (!okEmail(email)) throw new Error("Enter a valid email.");
  kind = KINDS.includes(kind) ? kind : "referral";
  const existing = await store.get(`e:${email}`, { type: "json" });
  if (existing) return { ...(await store.get(`p:${existing.code}`, { type: "json" })), existing: true };
  let code; do { code = makeCode(name || email.split("@")[0]); } while (await store.get(`p:${code}`, { type: "json" }));
  const p = { code, email, name: String(name || "").slice(0, 80), kind, created: now.toISOString(), visits: 0, orders: [] };
  await store.setJSON(`p:${code}`, p); await store.setJSON(`e:${email}`, { code });
  return p;
}
async function get(store, code) {
  code = String(code || "").toUpperCase();
  return CODE.test(code) ? store.get(`p:${code}`, { type: "json" }) : null;
}
async function visit(store, code) {
  const p = await get(store, code); if (!p) return null;
  p.visits = (p.visits || 0) + 1; p.lastVisit = new Date().toISOString();
  await store.setJSON(`p:${p.code}`, p); return p;
}
// credit an order (clip request id / store order) to the partner; returns the partner or null
async function credit(store, code, { id, email, kind = "clip_request", amount, livemode }, now = new Date()) {
  const p = await get(store, code); if (!p) return null;
  if (norm(email) === p.email) return null;                                 // no self-referral
  if (p.orders.some((o) => o.id === id)) return p;
  const reward = p.kind === "referral" ? "3 clips each: owed" : kind === "paid_order" ? "commission: owed" : "lead (no payout)";
  p.orders.push({ id, email: norm(email), kind, at: now.toISOString(), reward, ...(Number.isFinite(amount) ? { amount, livemode: !!livemode } : {}) });
  await store.setJSON(`p:${p.code}`, p); return p;
}
async function settle(store, code, id) {
  const p = await get(store, code); if (!p) throw new Error("unknown partner");
  const o = p.orders.find((x) => x.id === id); if (!o) throw new Error("unknown order");
  o.reward = o.reward.replace("owed", "done"); o.settledAt = new Date().toISOString();
  await store.setJSON(`p:${p.code}`, p); return p;
}
async function list(store) {
  const out = [];
  for (const { key } of (await store.list({ prefix: "p:" })).blobs) { const p = await store.get(key, { type: "json" }); if (p) out.push(p); }
  return out.sort((a, b) => b.orders.length - a.orders.length || (b.visits || 0) - (a.visits || 0));
}
// Public leaderboard: first names and order counts only. Hidden until there are at least `min` partners,
// so a single partner is never shown on the page.
async function board(store, { min = 3, top = 5 } = {}) {
  const all = await list(store);
  if (all.length < min) return { shown: false, partners: [] };
  const rows = all.filter((p) => p.orders.length > 0).slice(0, top).map((p) => {
    const first = String(p.name || "").trim().split(/\s+/)[0] || "Partner";
    return { name: first.charAt(0).toUpperCase() + first.slice(1).toLowerCase(), orders: p.orders.length };
  });
  return { shown: true, partners: rows };
}
// Owed rewards as CSV for the owner's monthly settlement: one row per reward still owed.
function owedCsv(partners = []) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["partner_code", "name", "email", "kind", "order_id", "reward", "amount", "ordered_at"].join(",")];
  for (const p of partners) for (const o of p.orders || []) {
    if (!/owed/.test(o.reward || "")) continue;
    rows.push([p.code, p.name, p.email, p.kind, o.id, o.reward, Number.isFinite(o.amount) ? (o.amount / 100).toFixed(2) : "", o.at].map(q).join(","));
  }
  return rows.join("\n") + "\n";
}
module.exports = { KINDS, join, get, visit, credit, settle, list, makeCode, board, owedCsv };
