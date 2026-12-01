// Partner payout reconciliation (read-only). Every paid order that names a partner must have a matching
// "paid_order" credit on that partner, and every paid_order credit must match a real order. Mismatches are
// reported to the owner; nothing is changed automatically.
const partners = require("./partners.cjs");
function compare({ orders = [], partnerList = [] }) {
  const credits = new Map();   // order id -> partner code
  for (const p of partnerList) for (const o of p.orders || []) if (o.kind === "paid_order" || /^order:/.test(o.id || "")) credits.set(o.id, p.code);
  const orderIds = new Set();
  const missingCredit = [], unknownCredit = [];
  for (const o of orders) {
    if (!o || !o.partner) continue;
    orderIds.add(o.id);
    if (credits.get(o.id) !== o.partner) missingCredit.push({ id: o.id, partner: o.partner, amount: o.amount ?? null });
  }
  for (const [id, code] of credits) if (!orderIds.has(id)) unknownCredit.push({ id, partner: code });
  return { ok: !missingCredit.length && !unknownCredit.length, matched: orderIds.size - missingCredit.length, missingCredit, unknownCredit };
}
// Reads the stores. Orders are stored as order:<session> with a partner field when a partner link was used.
async function collect(ordersStore, partnersStore) {
  const orders = [];
  for (const { key } of (await ordersStore.list({ prefix: "order:" })).blobs) {
    const o = await ordersStore.get(key, { type: "json" }); if (o) orders.push({ ...o, id: o.id || key });
  }
  const partnerList = await partners.list(partnersStore);
  return compare({ orders, partnerList });
}
module.exports = { compare, collect };
