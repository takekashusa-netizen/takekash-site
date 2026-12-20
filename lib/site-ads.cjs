// Self-serve website ads. A brand subscribes at $50 a month (5,000 views a month; older one-time packs still count) -> gets a personal setup link -> builds the ad with a
// live preview -> it goes live automatically (owner can approve early or reject) -> a personal report page
// counts views and clicks -> at the paid views it ends and the brand gets its final report.
// Store "site-ads": ad:<id> -> record. Everything here is plain logic so it can be tested without a server.
const crypto = require("crypto");

const SLOTS = ["deals_top", "watch_top", "guides_top", "strip"];
const SLOT_NAMES = { deals_top: "Top of Gear deals (/deals)", watch_top: "Top of Watch (/watch)", guides_top: "Top of every guide (/guides)", strip: "\"Keep going\" strip on every content page" };
const AUTO_LIVE_MS = 2 * 3600e3;          // a submitted ad goes live on its own after 2 hours unless the owner rejects it
const LIMITS = { title: 60, text: 120 };
const PACK_VIEWS = 5000;

const b64u = (s) => Buffer.from(s).toString("base64url");
function key(secret) { return crypto.createHmac("sha256", String(secret)).update("takekash-site-ads-v1").digest(); }
// Tokens: {a: adId, r: role ("buyer"|"owner"), x: expiry}. Buyer links last a year; owner decision links 14 days.
function sign(adId, role, secret, now = Date.now()) {
  const body = b64u(JSON.stringify({ a: adId, r: role, x: now + (role === "owner" ? 14 : 365) * 864e5 }));
  return `${body}.${crypto.createHmac("sha256", key(secret)).update(body).digest("base64url")}`;
}
function verify(token, secret, now = Date.now()) {
  if (typeof token !== "string" || token.length > 400 || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const expect = crypto.createHmac("sha256", key(secret)).update(body).digest("base64url");
  const a = Buffer.from(mac || ""), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return p.x > now && p.a && p.r ? { id: p.a, role: p.r } : null; } catch { return null; }
}

function idFor(sessionId) { return "ad_" + crypto.createHash("sha256").update(String(sessionId)).digest("hex").slice(0, 16); }
function httpsUrl(u) { try { const x = new URL(String(u || "").trim()); return x.protocol === "https:" && x.hostname.includes(".") ? x.href : null; } catch { return null; } }
function pickSlot(text) {
  const t = String(text || "").toLowerCase();
  if (/deal|gear/.test(t)) return "deals_top";
  if (/watch|stream/.test(t)) return "watch_top";
  if (/guide/.test(t)) return "guides_top";
  return "strip";
}
// Views a purchase buys: the checkout link carries them (5,000 monthly, 60,000 yearly); old one-time links default to 5,000.
function viewsOf(s) { const v = Number(s && s.metadata && s.metadata.views); return Number.isFinite(v) && v > 0 && v <= 1e6 ? v : PACK_VIEWS; }
function fromSession(s, now = Date.now()) {
  const f = {}; for (const c of s.custom_fields || []) f[(c.label && c.label.custom) || c.key] = (c.text && c.text.value) || (c.dropdown && c.dropdown.value) || "";
  const linkField = Object.keys(f).find((k) => /link/i.test(k)), pageField = Object.keys(f).find((k) => /page/i.test(k));
  const cd = s.customer_details || {};
  const business = (cd.business_name || cd.name || "").trim().slice(0, 80);
  return { id: idFor(s.id), session: s.id, subscription: s.subscription || null, email: cd.email || "", business, contact: (cd.name || "").trim().slice(0, 80),
    status: "setup", views: 0, clicks: 0, purchasedViews: viewsOf(s), perRenewal: viewsOf(s), createdAt: now,
    draft: { title: business ? `${business}` : "", text: "", url: httpsUrl(f[linkField]) || "", image: "", slot: pickSlot(f[pageField]) } };
}
// Validate what the brand typed. Returns {creative} or {error}.
function cleanCreative(b) {
  const title = String(b.title || "").replace(/\s+/g, " ").trim(), text = String(b.text || "").replace(/\s+/g, " ").trim();
  const url = httpsUrl(b.url), image = b.image ? httpsUrl(b.image) : "", slot = SLOTS.includes(b.slot) ? b.slot : null;
  if (!title || title.length > LIMITS.title) return { error: `Headline is required, up to ${LIMITS.title} characters.` };
  if (!text || text.length > LIMITS.text) return { error: `Ad text is required, up to ${LIMITS.text} characters.` };
  if (!url) return { error: "Your link must start with https://" };
  if (b.image && !image) return { error: "Image link must start with https://" };
  if (!slot) return { error: "Pick where the ad shows." };
  return { creative: { title, text, url, image: image || "", slot } };
}
function isLive(ad, now = Date.now()) {
  if (ad.status === "live") return true;
  return ad.status === "pending" && now - (ad.submittedAt || 0) >= AUTO_LIVE_MS;
}
// What the public site needs to render an ad. Nothing about the buyer.
function publicAd(ad) { const c = ad.creative; return { id: ad.id, slot: c.slot, title: c.title, text: c.text, url: c.url, image: c.image || "" }; }
function forBuyer(ad, now = Date.now()) {
  const live = isLive(ad, now);
  return { business: ad.business, status: ad.status === "pending" && live ? "live" : ad.status, views: ad.views, clicks: ad.clicks,
    purchasedViews: ad.purchasedViews, ctr: ad.views ? Math.round((ad.clicks / ad.views) * 1000) / 10 : 0,
    creative: ad.creative || null, draft: ad.draft, slotName: ad.creative ? SLOT_NAMES[ad.creative.slot] : SLOT_NAMES[ad.draft.slot],
    slots: SLOT_NAMES, limits: LIMITS, startedAt: ad.liveAt || (ad.status === "pending" && live ? ad.submittedAt + AUTO_LIVE_MS : null), endedAt: ad.endedAt || null };
}
// Count a view or click. Returns true when this view finished the pack.
function count(ad, type, now = Date.now()) {
  if (!isLive(ad, now)) return false;
  if (ad.status === "pending") { ad.status = "live"; ad.liveAt = ad.submittedAt + AUTO_LIVE_MS; }
  if (type === "click") { ad.clicks += 1; return false; }
  ad.views += 1;
  if (ad.views >= ad.purchasedViews) { ad.status = "done"; ad.endedAt = now; return true; }
  return false;
}
// Monthly plan: each paid renewal adds a month of views. A finished ad with a saved creative goes back live on its own;
// one that was rejected or never set up stays where it is. Same invoice twice never adds twice.
function refill(ad, invoiceId, now = Date.now()) {
  ad.refills = ad.refills || [];
  if (ad.refills.includes(invoiceId)) return false;
  ad.refills.push(invoiceId); ad.refills = ad.refills.slice(-24);
  ad.purchasedViews = (ad.purchasedViews || 0) + (ad.perRenewal || PACK_VIEWS);
  if (ad.status === "done" && ad.creative) { ad.status = "live"; ad.liveAt = now; ad.endedAt = null; }
  return true;
}
const RENEW = "https://buy.stripe.com/7sY14nd8Cea68VR10xdMI0D";   // monthly plan
const secretOf = (env) => env.SEO_TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET;
const siteOf = (env) => (env.SITE_URL && !/netlify\.app/.test(env.SITE_URL) ? env.SITE_URL : "https://takekash.com").replace(/\/$/, "");
function links(env, ad) {
  const b = sign(ad.id, "buyer", secretOf(env)), o = sign(ad.id, "owner", secretOf(env)), s = siteOf(env);
  return { setup: `${s}/ads/setup?t=${b}`, report: `${s}/ads/report?t=${b}`, approve: `${s}/api/site-ads/decide?d=approve&t=${o}`,
    reject: `${s}/api/site-ads/decide?d=reject&t=${o}`, renew: RENEW, brands: `${s}/brands`, slotName: SLOT_NAMES[(ad.creative || ad.draft).slot] };
}
module.exports = { refill, links, secretOf, SLOTS, SLOT_NAMES, LIMITS, PACK_VIEWS, AUTO_LIVE_MS, sign, verify, idFor, fromSession, cleanCreative, isLive, publicAd, forBuyer, count, httpsUrl };
