// Referral rewards granted automatically: when a referral partner's link brings a PAID live order, the buyer and the
// partner each get 3 extra self-serve clips at once, instead of waiting for the owner to grant them by hand.
// Cap: PARTNER_AUTOGRANT_MONTHLY_CAP auto-grants per partner per calendar month (default 3; 0 turns it off).
// Over the cap, the reward stays "owed" for the owner, as before. A full refund removes both grants (idempotent).
// Storage: "bonus:<email>" in the clip-quota store = { grants: [{ id, clips, at }] }. Spent bonus clips use slot keys
// "slot:<email>:bonus:<n>" (see lib/seo/delivery.cjs), so a clip can never be spent twice.
const CLIPS = 3;
const norm = (e) => String(e || "").trim().toLowerCase();
const capFrom = (env = {}) => { const n = Number(env.PARTNER_AUTOGRANT_MONTHLY_CAP); return env.PARTNER_AUTOGRANT_MONTHLY_CAP == null || env.PARTNER_AUTOGRANT_MONTHLY_CAP === "" || !Number.isFinite(n) ? 3 : Math.max(0, Math.floor(n)); };

async function load(quota, email) { return (await quota.get(`bonus:${norm(email)}`, { type: "json" })) || { grants: [] }; }
async function total(quota, email) { return (await load(quota, email)).grants.reduce((a, g) => a + (g.clips || 0), 0); }
async function grant(quota, email, id, clips = CLIPS, now = new Date()) {
  const b = await load(quota, email);
  if (b.grants.some((g) => g.id === id)) return false;                 // idempotent: webhook retries are harmless
  b.grants.push({ id, clips, at: now.toISOString() });
  await quota.setJSON(`bonus:${norm(email)}`, b); return true;
}
async function revoke(quota, email, id) {
  const b = await load(quota, email), before = b.grants.length;
  b.grants = b.grants.filter((g) => g.id !== id);
  if (b.grants.length !== before) await quota.setJSON(`bonus:${norm(email)}`, b);
  return b.grants.length !== before;
}

const month = (t) => String(t || "").slice(0, 7);
// partner: the record returned by partners.credit; order: { id, email, amount, livemode }.
// Returns { granted, reason }. Mutates and saves the partner order line when granted.
async function autoGrant({ partnerStore, quota, partner, order, env = {}, now = new Date() }) {
  if (!partner || partner.kind !== "referral") return { granted: false, reason: "not a referral partner" };
  if (!order.livemode || !(order.amount > 0)) return { granted: false, reason: "not a paid live order" };
  const line = (partner.orders || []).find((o) => o.id === order.id);
  if (!line || line.reversedAt) return { granted: false, reason: "no live credit" };
  if (line.autoGrantedAt) return { granted: true, reason: "already granted" };
  const cap = capFrom(env), m = month(now.toISOString());
  const used = partner.orders.filter((o) => o.autoGrantedAt && month(o.autoGrantedAt) === m).length;
  if (used >= cap) return { granted: false, reason: cap ? `monthly cap ${cap} reached` : "auto-grants off" };
  await grant(quota, order.email, `ref:${order.id}:buyer`, CLIPS, now);
  await grant(quota, partner.email, `ref:${order.id}:partner`, CLIPS, now);
  line.reward = "3 clips each: done (auto)"; line.autoGrantedAt = now.toISOString(); line.settledAt = line.autoGrantedAt;
  await partnerStore.setJSON(`p:${partner.code}`, partner);
  return { granted: true, reason: "granted" };
}
// Refund: take both auto-granted rewards back. Clips already spent stay spent; the rest disappear.
async function revokeFor({ quota, partner, orderId }) {
  const line = partner && (partner.orders || []).find((o) => o.id === orderId);
  if (!line || !line.autoGrantedAt) return false;
  await revoke(quota, line.email, `ref:${orderId}:buyer`);
  await revoke(quota, partner.email, `ref:${orderId}:partner`);
  return true;
}
module.exports = { CLIPS, capFrom, load, total, grant, revoke, autoGrant, revokeFor };
