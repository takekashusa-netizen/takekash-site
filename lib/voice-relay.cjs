// Our own relay for Ringer's web voice line: callers on takekash.com/talk reach the voice bot on the owner's Mac
// with no tunnel service, no phone number and no exposed home IP. The Mac dials OUT to takekash.com and keeps one
// control socket open; each caller gets a fresh "leg" socket from the Mac, and the server pipes the two together.
// Pairing: the Mac makes its own secret, sends it once over HTTPS, and stays locked out until the owner taps an
// approve link in email. After that every socket proves itself with an HMAC of a fresh challenge.
const crypto = require("crypto");
const MAX_CALLS = 3, LEG_WAIT_MS = 15000, QUEUE_CAP = 400;
const hmac = (secret, msg) => crypto.createHmac("sha256", String(secret)).update(String(msg)).digest("hex");
function same(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
const validId = (s) => typeof s === "string" && /^[a-z0-9-]{8,64}$/.test(s);
const validSecret = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
function ownerSecret(env) { return env.SEO_TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET || ""; }
function approveToken(env, agent, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ a: agent, x: now + 7 * 864e5 })).toString("base64url");
  return `${body}.${hmac(ownerSecret(env), "voice-approve:" + body)}`;
}
function readApprove(env, token, now = Date.now()) {
  if (typeof token !== "string" || token.length > 300 || !token.includes(".") || !ownerSecret(env)) return null;
  const [body, mac] = token.split(".");
  if (!same(mac, hmac(ownerSecret(env), "voice-approve:" + body))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.x > now && validId(p.a) ? p.a : null; } catch { return null; }
}
module.exports = { hmac, same, validId, validSecret, approveToken, readApprove, MAX_CALLS, LEG_WAIT_MS, QUEUE_CAP };
