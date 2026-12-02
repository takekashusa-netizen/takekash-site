// Stripe full refund -> find the order -> reverse its partner credit and mark the order refunded.
// Order lookup: "pi:<payment_intent>" index written at claim time; older orders fall back to lookupSession(pi).
const partners = require("./partners.cjs");
const grants = require("./partner-grants.cjs");
async function handle({ orders, partnerStore, quota, charge, lookupSession, now = new Date() }) {
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent && charge.payment_intent.id;
  if (!pi) return { found: false };
  let sid = ((await orders.get(`pi:${pi}`, { type: "json" })) || {}).sid;
  if (!sid && lookupSession) sid = await lookupSession(pi);
  if (!sid) return { found: false };
  const o = await orders.get(`order:${sid}`, { type: "json" });
  if (!o) return { found: false };
  if (!o.refundedAt) await orders.setJSON(`order:${sid}`, { ...o, refundedAt: now.toISOString() });
  if (!o.partner) return { found: true, reversed: false };
  if (quota) { try { await grants.revokeFor({ quota, partner: await partners.get(partnerStore, o.partner), orderId: `order:${sid}` }); } catch (e) { console.error("revoke referral clips", e); } }
  const p = await partners.reverse(partnerStore, o.partner, `order:${sid}`, "refund", now);
  return { found: true, reversed: !!p };
}
module.exports = { handle };
