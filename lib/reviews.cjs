// Proof collector: 2 days after a delivery, ask the customer for stars + one line + permission to share.
// Owner approves each review with one click before it can appear on the site. Store "reviews": rev:<id>.
const crypto = require("crypto");
const b64u = (s) => Buffer.from(s).toString("base64url");
const key = (secret, use) => crypto.createHmac("sha256", String(secret)).update("takekash-reviews-v1:" + use).digest();
function sign(payload, secret, use, ttlDays = 30, now = Date.now()) {
  const body = b64u(JSON.stringify({ ...payload, x: now + ttlDays * 864e5 }));
  return `${body}.${crypto.createHmac("sha256", key(secret, use)).update(body).digest("base64url")}`;
}
function verify(token, secret, use, now = Date.now()) {
  if (typeof token !== "string" || token.length > 600 || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const a = Buffer.from(mac || ""), b = Buffer.from(crypto.createHmac("sha256", key(secret, use)).update(body).digest("base64url"));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return p.x > now ? p : null; } catch { return null; }
}
// delivered 44h–96h ago, not yet asked, not the owner's own test jobs
function shouldAsk(r, ownerEmail, now = Date.now()) {
  if (!r || r.status !== "delivered" || r.reviewAskedAt || !r.email || r.email === ownerEmail) return false;
  const t = Date.parse(r.finishedAt || ""); return t > 0 && now - t >= 44 * 3600e3 && now - t <= 96 * 3600e3;
}
function clean(input) {
  const stars = Math.max(1, Math.min(5, Math.round(Number(input && input.stars) || 0)));
  const quote = String((input && input.quote) || "").replace(/\s+/g, " ").trim().slice(0, 280);
  const name = String((input && input.name) || "").replace(/[^\p{L}\p{N} ._@'-]/gu, "").trim().slice(0, 40);
  return { stars, quote, name, share: !!(input && input.share === true) };
}
const publicView = (r) => ({ stars: r.stars, quote: r.quote, name: r.name || "A TakeKash customer", at: r.at });
module.exports = { sign, verify, shouldAsk, clean, publicView };
