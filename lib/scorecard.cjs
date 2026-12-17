// Weekly membership scorecard: active members, annual share, new and cancelled in the last 7 days.
// Reads Stripe subscriptions whose price's product has metadata.plan = member | premium. Needs STRIPE_SECRET_KEY;
// without it the section says membership billing isn't connected yet. Read-only: it never creates or changes anything.
const PLANS = new Set(["member", "premium"]);
async function stripeList(path, key, fetchImpl) {
  const out = []; let after = "";
  for (let i = 0; i < 10; i++) {
    const r = await fetchImpl(`https://api.stripe.com/v1/${path}${path.includes("?") ? "&" : "?"}limit=100&expand[]=data.items.data.price.product${after ? "&starting_after=" + after : ""}`, { headers: { Authorization: "Bearer " + key } });
    if (!r.ok) throw new Error("stripe " + r.status);
    const d = await r.json(); out.push(...d.data);
    if (!d.has_more) break; after = d.data[d.data.length - 1].id;
  }
  return out;
}
const planOf = (sub) => {
  const it = (sub.items && sub.items.data && sub.items.data[0]) || null, pr = it && it.price, prod = pr && pr.product;
  const plan = prod && prod.metadata && prod.metadata.plan;
  return PLANS.has(plan) ? { plan, interval: pr.recurring && pr.recurring.interval } : null;
};
function summarize(subs, now = Date.now(), days = 7) {
  const from = (now - days * 864e5) / 1000, s = { active: 0, annual: 0, monthly: 0, premium: 0, newThisWeek: 0, cancelledThisWeek: 0 };
  for (const sub of subs) {
    const p = planOf(sub); if (!p) continue;
    if (["active", "trialing", "past_due"].includes(sub.status)) {
      s.active++; if (p.interval === "year") s.annual++; else s.monthly++; if (p.plan === "premium") s.premium++;
    }
    if (sub.created >= from) s.newThisWeek++;
    if (sub.canceled_at && sub.canceled_at >= from) s.cancelledThisWeek++;
  }
  s.annualShare = s.active ? Math.round((s.annual / s.active) * 100) : 0;
  return s;
}
async function build(env = {}, fetchImpl = fetch, now = Date.now()) {
  if (!env.STRIPE_SECRET_KEY) return { connected: false };
  try { return { connected: true, ...summarize(await stripeList("subscriptions?status=all", env.STRIPE_SECRET_KEY, fetchImpl), now) }; }
  catch (e) { return { connected: false, error: String(e.message || e) }; }
}
function html(s) {
  if (!s.connected) return "<h3>Membership scorecard</h3><p>Not connected yet: add the Stripe key in Railway and this fills in next Monday.</p>";
  return `<h3>Membership scorecard</h3><p>Active members: <b>${s.active}</b> (${s.premium} Premium). Annual share: <b>${s.annualShare}%</b> (${s.annual} annual, ${s.monthly} monthly). New this week: <b>${s.newThisWeek}</b>. Cancelled this week: <b>${s.cancelledThisWeek}</b>.</p>`;
}
module.exports = { summarize, build, html };
