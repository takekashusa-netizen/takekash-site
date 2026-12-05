// Weekly growth report for the owner: growth tree (7 days), top sources, ABM accounts that engaged, partner rewards owed.
const funnel = require("./seo/funnel.cjs");
const abm = require("./abm.cjs");
const partners = require("./partners.cjs");
const turnaround = require("./turnaround.cjs");
const economics = require("./unit-economics.cjs");
const disk = require("./disk.cjs");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NAMES = { content: "Content (trunk)", seo: "SEO", sem: "SEM", media: "Media / PR", influencer_affiliate_referral: "Influencers, affiliates, referrals", email: "Email", outreach: "Cold outreach", abm: "ABM" };

async function build({ funnelStore, abmStore, partnerStore, turnaroundStore, orderStore, env = {}, diskInfo }, now = Date.now()) {
  const f = await funnel.report(funnelStore, 7);
  const accts = (await abm.list(abmStore)).filter((a) => a.lastSeen && now - Date.parse(a.lastSeen) < 7 * 864e5);
  const ps = await partners.list(partnerStore);
  const owed = ps.flatMap((p) => p.orders.filter((o) => /owed/.test(o.reward || "")).map((o) => ({ p, o })));
  const rows = Object.entries(NAMES).map(([k, n]) => `<tr><td>${esc(n)}</td><td>${(f.tree[k] || {}).visits || 0}</td><td>${(f.tree[k] || {}).orders || 0}</td></tr>`).join("");
  const top = Object.entries(f.sources).filter(([, v]) => v.visits).sort((a, b) => b[1].visits - a[1].visits).slice(0, 5);
  const ta = turnaround.summary(await turnaround.load(turnaroundStore || { list: async () => ({ blobs: [] }) }));
  const taRow = `<p><b>Turnaround (last ${ta.n} delivered):</b> ${ta.n ? `median ${ta.medianMin} min, 90% within ${ta.p90Min} min` : "no delivered jobs yet"}</p>`;
  const orders = [];
  if (orderStore) for (const { key } of (await orderStore.list({ prefix: "order:" })).blobs) { const o = await orderStore.get(key, { type: "json" }); if (o) orders.push(o); }
  const wk = economics.fromOrders(orders, env, { since: now - 7 * 864e5 });
  const econRow = `<p><b>Per clip (7 days):</b> ${wk.orders ? `${wk.orders} paid order(s), ${wk.clips} clips, kept ${economics.usd(wk.net)}: ${economics.usd(wk.netPerClip)} per clip after ${economics.usd(wk.costPerClip)} per clip in fees and commission` : "no paid live orders this week"}</p>`;
  // The engine: which door people used (Shop / Gear deals / Watch / Guides), plus affiliate, ad and brand activity.
  const T = f.totals, sum = (re) => Object.entries(T).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v, 0);
  const doors = ["shop", "deals", "watch", "guides"].map((d) => ({ d, views: T[`page_${d}`] || 0, into: sum(new RegExp(`^eco_[a-z]+_to_${d === "deals" ? "(deals|gear_deals)" : d}$`)) }));
  const best = doors.slice().sort((a, b) => b.into + b.views - (a.into + a.views))[0];
  const engineRow = `<p><b>The engine (7 days):</b> ${doors.map((x) => `${x.d} ${x.views} view(s), ${x.into} click(s) in`).join(" · ")}.<br>
Gear link clicks ${(T.aff_click_deals || 0) + (T.aff_click_guides || 0)} · website ad views ${sum(/^ad_view_/)}, clicks ${sum(/^ad_click_/)} · brand kit requests ${T.brand_kit_request || 0} · ad-slot requests ${T.site_ad_request || 0}.
${best && best.into + best.views ? `<br><b>Busiest door: ${best.d}.</b> Put this week's posts and outreach links there.` : ""}</p>`;
  const html = `<h2>TakeKash: last 7 days</h2>
<table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>Branch</th><th>Visits</th><th>Orders</th></tr>${rows}</table>
<p><b>Clip requests:</b> ${f.totals.clip_request || 0} · <b>confirmed:</b> ${f.totals.clip_confirmed || 0} · <b>delivered:</b> ${f.totals.clip_delivered || 0}</p>
<p><b>Top sources:</b> ${top.length ? top.map(([k, v]) => `${esc(k)} ${v.visits}`).join(", ") : "none tagged yet"}</p>
<p><b>Accounts that engaged:</b> ${accts.length ? accts.map((a) => `${esc(a.name)} (${a.visits} visit(s), ${a.ctas} talk(s))`).join("; ") : "none this week"}</p>
${engineRow}
${taRow}
${econRow}
${diskInfo !== undefined ? `<p><b>${esc(disk.line(diskInfo))}</b></p>` : ""}
<p><b>Partner rewards owed:</b> ${owed.length}${owed.length ? ": " + owed.map(({ p, o }) => `${esc(p.name || p.email)} (${esc(o.reward)})`).join("; ") : ""}</p>`;
  return { subject: `TakeKash weekly: ${Object.values(f.tree).reduce((a, b) => a + b.visits, 0)} tagged visits, ${f.totals.clip_request || 0} requests`, html, accts: accts.length, owed: owed.length };
}
module.exports = { build };
