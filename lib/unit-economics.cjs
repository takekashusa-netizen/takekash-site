// Cost per clip: what each paid clip package actually keeps after Stripe's fee, a partner commission (when the
// order came through a partner link) and engine cost. Pure logic; the caller passes orders and the environment.
// Stripe US standard online card rate: 2.9% + 30c per successful payment (stripe.com/pricing, checked 1 Dec 2026).
// Overrides: STRIPE_FEE_PCT, STRIPE_FEE_FIXED_CENTS, ENGINE_COST_PER_CLIP_CENTS (0: clips render on free hardware).
const { PACKAGES } = require("./store.cjs");

const num = (v, d) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
function rates(env = {}) {
  return {
    feePct: num(env.STRIPE_FEE_PCT, 2.9),
    feeFixed: num(env.STRIPE_FEE_FIXED_CENTS, 30),
    commissionPct: num(env.PARTNER_COMMISSION_PCT, null), // owner decision; null = not set yet
    enginePerClip: num(env.ENGINE_COST_PER_CLIP_CENTS, 0),
  };
}
const stripeFee = (cents, r) => Math.round((cents * r.feePct) / 100 + r.feeFixed);

// One order (or package) -> cents breakdown. `partner` adds the commission when its rate is set.
function breakdown({ amount, clips, partner = false }, r) {
  const fee = stripeFee(amount, r);
  const commission = partner && r.commissionPct != null ? Math.round((amount * r.commissionPct) / 100) : 0;
  const engine = clips * r.enginePerClip;
  const net = amount - fee - commission - engine;
  return { amount, clips, fee, commission, engine, net, costPerClip: clips ? Math.round((fee + commission + engine) / clips) : 0, netPerClip: clips ? Math.round(net / clips) : 0 };
}

// Per package, direct sale and partner sale.
function packages(env = {}) {
  const r = rates(env);
  return Object.values(PACKAGES).map((p) => ({ sku: p.sku, name: p.name, direct: breakdown({ amount: p.price, clips: p.clips }, r), partner: r.commissionPct == null ? null : breakdown({ amount: p.price, clips: p.clips, partner: true }, r) }));
}

// Real paid orders in a window: live mode only, refunded orders excluded. Test-mode orders never count.
function fromOrders(orders = [], env = {}, { since = 0 } = {}) {
  const r = rates(env);
  const tot = { orders: 0, clips: 0, amount: 0, fee: 0, commission: 0, engine: 0, net: 0 };
  for (const o of orders) {
    if (!o || !o.livemode || o.refundedAt || !Number.isFinite(o.amount) || !o.clips) continue;
    if (since && !(Date.parse(o.paidAt) >= since)) continue;
    const b = breakdown({ amount: o.amount, clips: o.clips, partner: !!o.partner }, r);
    tot.orders++; for (const k of ["clips", "amount", "fee", "commission", "engine", "net"]) tot[k] += b[k];
  }
  tot.costPerClip = tot.clips ? Math.round((tot.fee + tot.commission + tot.engine) / tot.clips) : 0;
  tot.netPerClip = tot.clips ? Math.round(tot.net / tot.clips) : 0;
  return tot;
}

const usd = (c) => `$${(c / 100).toFixed(2)}`;
function text(env = {}, orders = [], now = Date.now()) {
  const r = rates(env);
  const lines = ["Per clip (direct sale):"];
  for (const p of packages(env)) lines.push(`- ${p.name}: cost ${usd(p.direct.costPerClip)}, keep ${usd(p.direct.netPerClip)}${p.partner ? ` (via partner: keep ${usd(p.partner.netPerClip)})` : ""}`);
  if (r.commissionPct == null) lines.push("Partner commission not set (PARTNER_COMMISSION_PCT).");
  const w = fromOrders(orders, env, { since: now - 30 * 864e5 });
  lines.push(w.orders ? `Last 30 days: ${w.orders} paid order(s), ${w.clips} clips, kept ${usd(w.net)} (${usd(w.netPerClip)}/clip, cost ${usd(w.costPerClip)}/clip)` : "Last 30 days: no paid live orders yet.");
  return lines.join("\n");
}

module.exports = { rates, stripeFee, breakdown, packages, fromOrders, text, usd };
