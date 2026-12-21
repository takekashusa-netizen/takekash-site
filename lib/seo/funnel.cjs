// Daily funnel counters in Netlify Blobs ("funnel"): day:YYYY-MM-DD -> {event: count}.
// Counts are approximate under heavy concurrency (read-modify-write); fine for spotting trends.
const EVENTS = ["trial_run", "trial_limit_hit", "locked_feature", "unlock_click", "checkout_started", "purchase",
                "signin_requested", "paid_run", "clip_request", "clip_confirmed", "clip_delivered", "clip_failed", "kit_made", "page_seo", "page_kit", "page_home", "page_ebooks", "ad_trial_signup", "offer_click", "page_pros", "pros_buy_click", "pros_request", "pros_delivered",
                ...ENGINE_EVENTS(), ...SOURCES().flatMap((x) => [`src_${x}`, `order_src_${x}`])];
// The engine (Shop / Gear deals / Watch / Guides), website ad slots and affiliate clicks. Fixed lists so the store can't grow unbounded.
function ENGINE_EVENTS() {
  const from = ["shop", "deals", "watch", "guides", "creators", "business"], to = ["shop", "deals", "watch", "guides", "gear_deals", "takekash", "creators", "business", "learn"];
  const slots = ["deals_top", "watch_top", "guides_top", "strip"];
  return [...from.flatMap((f) => to.map((x) => `eco_${f}_to_${x}`)),
    ...slots.flatMap((s) => [`ad_view_${s}`, `ad_click_${s}`, `adsense_view_${s}`]),
    "aff_click_deals", "aff_click_guides", "brand_kit_request", "site_ad_request", "build_request", "kit_optin", "kit_box_view", "kit_box_click", "go_click",
    "page_shop", "page_deals", "page_watch", "page_brands", "page_guides", "page_creators", "page_business",
    // the link-in-bio page (/links): which door each visitor picks
    "page_links", ...LINK_DOORS().map((d) => `links_to_${d}`), "links_kit_signup"];
}
// Where a visitor came from (?ref= or utm_source on any page link): first touch, counted per visit and per order.
function LINK_DOORS() { return ["clips", "twitch", "watch", "kit", "blog", "clips_club", "brands", "business"]; }
function SOURCES() { return ["youtube", "tiktok", "instagram", "facebook", "x", "threads", "email", "twitch", "linkedin", "abm",
  "search", "paid_search", "press", "partner", "outreach", "other"]; }
// Growth tree: content is the trunk; every channel branch is measured by the sources that feed it.
function TREE() { return { content: ["youtube", "tiktok", "instagram", "facebook", "x", "threads", "twitch"], seo: ["search"], sem: ["paid_search"],
  media: ["press"], influencer_affiliate_referral: ["partner"], email: ["email"], outreach: ["outreach"], abm: ["abm", "linkedin"] }; }
const ALIASES = { yt: "youtube", youtube: "youtube", shorts: "youtube", tt: "tiktok", tiktok: "tiktok", ig: "instagram",
  instagram: "instagram", fb: "facebook", facebook: "facebook", x: "x", twitter: "x", threads: "threads", th: "threads", email: "email", newsletter: "email",
  mailerlite: "email", twitch: "twitch", li: "linkedin", linkedin: "linkedin", abm: "abm",
  search: "search", organic: "search", google: "search", gads: "paid_search", ads: "paid_search", cpc: "paid_search", ppc: "paid_search",
  press: "press", pr: "press", media: "press", partner: "partner", ref: "partner", affiliate: "partner",
  outreach: "outreach", cold: "outreach", cold_email: "outreach", kit_email: "email", kit_guide: "email" };
function source(raw) {
  const k = String(raw || "").trim().toLowerCase().slice(0, 40);
  return k ? (ALIASES[k] || "other") : null;
}
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

async function track(store, event, n = 1) {
  if (!EVENTS.includes(event)) return false;
  try {
    const key = `day:${day()}`;
    const rec = (await store.get(key, { type: "json" })) || {};
    rec[event] = (rec[event] || 0) + n;
    await store.setJSON(key, rec);
    return true;
  } catch (e) { console.error("funnel track failed", e); return false; }  // tracking never breaks a request
}

async function report(store, days = 14) {
  const rows = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = day(Date.now() - i * 864e5);
    rows.push({ day: d, ...((await store.get(`day:${d}`, { type: "json" })) || {}) });
  }
  const totals = {};
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (k !== "day") totals[k] = (totals[k] || 0) + v;
  const rate = (a, b) => (totals[b] ? Math.round((100 * (totals[a] || 0)) / totals[b]) : null);
  return { days, rows, totals, rates: {
    trial_to_limit: rate("trial_limit_hit", "trial_run"), unlock_click_rate: rate("unlock_click", "trial_run"),
    click_to_checkout: rate("checkout_started", "unlock_click"), checkout_to_purchase: rate("purchase", "checkout_started"),
  }, sources: Object.fromEntries(SOURCES().map((x) => [x, { visits: totals[`src_${x}`] || 0, orders: totals[`order_src_${x}`] || 0 }])),
  tree: Object.fromEntries(Object.entries(TREE()).map(([k, xs]) => [k, xs.reduce((a, x) => ({ visits: a.visits + (totals[`src_${x}`] || 0), orders: a.orders + (totals[`order_src_${x}`] || 0) }), { visits: 0, orders: 0 })])) };
}
module.exports = { ENGINE_EVENTS, LINK_DOORS, EVENTS, SOURCES, TREE, source, track, report };
