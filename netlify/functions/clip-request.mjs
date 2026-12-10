// POST /api/clip-request { url, email }  — done-for-you clip order from the homepage.
// Saves the request (Netlify Blobs "clip-requests"), emails the owner the order, and confirms to the customer.
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import T from "../../lib/timeline.cjs";
import portal from "../../lib/portal.cjs";
import mail from "../../lib/mail.cjs";
import crypto from "crypto";
import partners from "../../lib/partners.cjs";
import funnel from "../../lib/seo/funnel.cjs";
import D from "../../lib/seo/delivery.cjs";

// HMAC of the request id with the site's existing signing secret: proves the click came from the emailed link.
export function confirmToken(id) {
  const base = process.env.SEO_TOKEN_SECRET || process.env.STRIPE_WEBHOOK_SECRET;
  if (!base) throw new Error("no signing secret configured");   // never fall back to a guessable key
  const key = crypto.createHmac("sha256", base).update("clip-confirm-v1").digest();
  return crypto.createHmac("sha256", key).update(String(id)).digest("base64url").slice(0, 32);
}

import { validUpload } from "./upload-start.mjs";
const ORIGINS = new Set(["https://takekash.com", "https://www.takekash.com", "https://takekash.netlify.app", ...(process.env.SITE_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)]);
const cors = (req) => { const o = req.headers.get("origin"); return ORIGINS.has(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" } : {}; };
const json = (req, status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Any filmed content the cloud engine can fetch: streams, talks, meetings, sermons, webinars, classes.
// Keep in sync with HOST_RE in autoclip-pipeline worker/actions_customer_job.py (same list, same order).
const VIDEO_HOSTS = /^(www\.|m\.|clips\.|player\.|web\.|[a-z0-9-]+\.)?(twitch\.tv|kick\.com|youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch|instagram\.com|tiktok\.com|x\.com|twitter\.com|rumble\.com|dailymotion\.com|linkedin\.com|loom\.com|zoom\.us|streamable\.com|drive\.google\.com|dropbox\.com|dl\.dropboxusercontent\.com)$/i;

// Professional leads (takekash.com/pros) are high-value: the order is tagged so delivery and follow-up speak to them.
export function isPro({ seg, referer } = {}) {
  if (seg === "pro") return true;
  try { return /^\/pros(\/|$)/.test(new URL(String(referer || "")).pathname); } catch { return false; }
}

const sendEmail = (env, to, subject, html, replyTo) => mail.send(env, { to, subject, html, replyTo });   // one mail layer

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });
  await access.ensureSigningSecret(getStore("keys"));   // self-made key when no env secret is set
  let url, email, ut, src, acct, ref, kind, seg;
  try { ({ url, email, ut, src, acct, ref, kind, seg } = await req.json()); } catch { return json(req, 400, { error: "Invalid request." }); }
  email = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return json(req, 400, { error: "Enter a valid email." });
  if (String(url || "").startsWith("upload://")) {           // their own uploaded file (instant service)
    const key = validUpload(url, ut);
    if (!key) return json(req, 400, { error: "That upload expired. Upload the video again." });
    url = `upload://${key}`;
  } else {
    let host;
    try { const u = new URL(String(url || "").trim()); host = u.hostname; url = u.toString(); } catch { return json(req, 400, { error: "Paste a full stream link (starting with https://)." }); }
    if (!VIDEO_HOSTS.test(host)) return json(req, 400, { error: "Use a link from YouTube, Twitch, Kick, Vimeo, Facebook, LinkedIn, Loom, Zoom, TikTok, Google Drive or Dropbox, or upload the file." });
  }

  const env = process.env;
  const store = getStore("clip-requests");
  // max 3 requests per visitor per day
  const ipKey = "rl:" + crypto.createHash("sha256").update(String(context.ip || "x")).digest("hex").slice(0, 24);
  const now = Date.now(), rl = (await store.get(ipKey, { type: "json" })) || { start: now, n: 0 };
  if (now - rl.start > 864e5) { rl.start = now; rl.n = 0; }
  if (rl.n >= 3) return json(req, 429, { error: "You've sent 3 requests today. We'll get to them first." });
  rl.n += 1; await store.setJSON(ipKey, rl);

  // Nothing runs until the customer confirms from their own inbox (stops spam to other people's
  // emails and anyone burning someone else's free clips). The link opens a page; a button click
  // does the POST, so email scanners that pre-open links can't start a job.
  const id = crypto.randomBytes(10).toString("hex");
  await funnel.track(getStore("funnel"), "clip_request");
  const source = funnel.source(src);
  if (source) await funnel.track(getStore("funnel"), `order_src_${source}`);
  let partner = null;
  try { partner = ref ? await partners.credit(getStore("partners"), ref, { id, email }) : null; } catch (e) { console.error("partner credit failed", e); }
  const ct = D.contentTypeFor({ kind, referer: req.headers.get("referer") });
  const pro = isPro({ seg, referer: req.headers.get("referer") });   // came from /pros: busy professionals get a personal follow-up
  if (pro) await funnel.track(getStore("funnel"), "pros_request");
  await store.setJSON(`req:${id}`, T.step({ id, url, email, at: new Date().toISOString(), status: "awaiting_confirm", ...(source ? { source } : {}), ...(ct ? { ct } : {}), ...(pro ? { seg: "pro" } : {}),
    ...(/^[a-z0-9-]{2,60}$/.test(String(acct || "")) ? { acct } : {}), ...(partner ? { partner: partner.code } : {}) }, "requested"));
  try { await portal.indexJob(store, email, id); } catch (e) { console.error("portal index failed", e); }   // customer portal: jobs per email
  const origin = ORIGINS.has(req.headers.get("origin")) ? req.headers.get("origin") : (process.env.SITE_URL || "https://takekash.netlify.app");
  let link;
  try { link = `${origin}/confirm?id=${id}&t=${confirmToken(id)}`; }
  catch (e) { console.error(e); return json(req, 503, { error: "Requests are paused for a moment." }); }
  try {
    await sendEmail(env, email, "Confirm your clips from TakeKash",
      `<p>Tap to start your clips from:</p><p>${url.startsWith("upload://") ? `your uploaded file <b>${esc(url.split("/").pop())}</b>` : `<a href="${esc(url)}">${esc(url)}</a>`}</p><p><a href="${link}"><b>Confirm and start my clips →</b></a></p><p>Didn't request this? Ignore this email and nothing happens.</p><p>— TakeKash</p>`,
      env.REPLY_TO || access.ownerEmail(env));
    const rec = await store.get(`req:${id}`, { type: "json" }); if (rec) await store.setJSON(`req:${id}`, T.step(rec, "confirm_email"));
  } catch (e) {
    console.error("confirm email failed", e);
    return json(req, 502, { error: "We couldn't email you right now." });
  }
  if (pro) {   // owner hears about every professional lead right away (never blocks the customer)
    try { await sendEmail(env, access.ownerEmail(env), `PRO LEAD: free sample requested by ${email}`,
      `<p>A professional asked for 3 free clips from /pros.</p><p>Email: ${esc(email)}<br>Video: ${url.startsWith("upload://") ? "uploaded file" : `<a href="${esc(url)}">${esc(url)}</a>`}${source ? `<br>Source: ${esc(source)}` : ""}</p><p>Their clips start once they confirm from their inbox. You'll get another email when the clips are delivered, so you can follow up personally.</p>`); }
    catch (e) { console.error("pro lead alert failed", e); }
  }
  return json(req, 200, { ok: true, message: "Check your email and tap Confirm to start your clips." });
};

export const config = { path: "/api/clip-request" };
