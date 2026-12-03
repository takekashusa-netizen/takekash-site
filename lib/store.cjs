// TakeKash Store: done-for-you clip packages sold on takekash.com (replaces selling through Fiverr).
// Prices live server-side only; the browser sends a package id, never an amount.
// Prices match the live Fiverr gig today; pricing decision D1 (MASTER_LEDGER) may change them here, in one place.
const crypto = require("crypto");

const PACKAGES = {
  basic:    { sku: "basic",    name: "Basic: 5 clips",     clips: 5,  price: 2500, blurb: "5 captioned 9:16 clips from up to 30 min, scoring 80+. Titles and hashtags included." },
  standard: { sku: "standard", name: "Standard: 12 clips", clips: 12, price: 5000, blurb: "12 hook-first clips from up to 75 min, scoring 85+, with thumbnails, titles and hashtags." },
  premium:  { sku: "premium",  name: "Premium: 25 clips",  clips: 25, price: 9000, blurb: "Up to 25 clips from up to 2.5 hours, only 90+ scored clips, with a 14-day performance report." },
};
const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;
// Same host list as netlify/functions/clip-request.mjs and the engine (any filmed content).
const VIDEO_HOSTS = /^(www\.|m\.|clips\.|player\.|web\.|[a-z0-9-]+\.)?(twitch\.tv|kick\.com|youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch|instagram\.com|tiktok\.com|x\.com|twitter\.com|rumble\.com|dailymotion\.com|linkedin\.com|loom\.com|zoom\.us|streamable\.com|drive\.google\.com|dropbox\.com|dl\.dropboxusercontent\.com)$/i;

function key() {
  const base = process.env.SEO_TOKEN_SECRET || process.env.STRIPE_WEBHOOK_SECRET;
  if (!base) throw new Error("No signing secret (call access.ensureSigningSecret first)");
  return crypto.createHmac("sha256", base).update("store-order-v1").digest();
}
// Proves the stream link comes from the buyer's own thanks page / receipt email.
const orderToken = (sid) => crypto.createHmac("sha256", key()).update(String(sid)).digest("base64url").slice(0, 32);
function checkToken(sid, t) {
  if (typeof t !== "string" || !SESSION_RE.test(String(sid))) return false;
  const want = orderToken(sid);
  return t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want));
}
function validStreamUrl(url) {
  try { const u = new URL(String(url || "").trim()); return u.protocol === "https:" && VIDEO_HOSTS.test(u.hostname) ? u.toString() : null; }
  catch { return null; }
}
const publicOrder = (o) => o && ({ id: o.sid.slice(-10), package: PACKAGES[o.sku] ? PACKAGES[o.sku].name : o.sku, clips: o.clips, status: o.status, url: o.url || null, paidAt: o.paidAt, jobId: o.jobId || null });

module.exports = { PACKAGES, SESSION_RE, orderToken, checkToken, validStreamUrl, publicOrder };
