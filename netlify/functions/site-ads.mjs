// Self-serve website ads (see lib/site-ads.cjs).
//   GET  /api/site-ads/active            public: live ads for the site (cached 60s)
//   GET  /api/site-ads/me?t=             buyer: their ad, status and numbers
//   POST /api/site-ads/setup {t,...}     buyer: save the ad (goes live in 2h unless the owner rejects)
//   GET  /api/site-ads/decide?t=&d=      owner: approve now / reject (link from the review email)
//   POST /api/site-ads/event {id,type}   public: count a view or click (rate limited, once per visitor per ad per hour)
import { getStore } from "@netlify/blobs";
import ads from "../../lib/site-ads.cjs";
import adMail from "../../lib/site-ad-mail.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import RL from "../../lib/ratelimit.cjs";

const json = (s, b, extra = {}) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
const page = (s, msg) => new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Arial;background:#0E1114;color:#F4F5F2;padding:40px;text-align:center"><h2>${msg}</h2><p><a style="color:#ff8a78" href="/">takekash.com</a></p>`, { status: s, headers: { "Content-Type": "text/html; charset=utf-8" } });
const secret = ads.secretOf, links = ads.links;
const when = (t) => new Date(t).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" }) + " CT";
const send = (env, to, m, replyTo) => mail.send(env, { to, subject: m.subject, html: m.html, replyTo: replyTo || env.REPLY_TO || access.ownerEmail(env) });
async function goLive(env, store, ad) {          // first moment an ad is live: tell the brand, once
  if (ad.liveMailed) return;
  ad.liveMailed = true; if (ad.status === "pending") { ad.status = "live"; ad.liveAt = ad.liveAt || Date.now(); }
  await store.setJSON(`ad:${ad.id}`, ad);
  if (ad.email) await send(env, ad.email, adMail.live(ad, links(env, ad))).catch((e) => console.error("ad live mail", e));
}
let cache = { at: 0, list: [] };

export default async (req, context) => {
  const env = process.env, url = new URL(req.url), store = getStore("site-ads"), route = url.pathname.split("/").pop();
  await access.ensureSigningSecret(getStore("keys"));

  if (route === "active" && req.method === "GET") {
    if (Date.now() - cache.at > 60e3) {
      const list = [];
      const { blobs } = await store.list({ prefix: "ad:" });
      for (const b of blobs) { const ad = await store.get(b.key, { type: "json" }); if (ad && ad.creative && ads.isLive(ad)) { list.push(ads.publicAd(ad)); if (!ad.liveMailed) await goLive(env, store, ad); } }
      cache = { at: Date.now(), list };
    }
    return json(200, { active: cache.list }, { "Cache-Control": "public, max-age=60" });
  }

  if (route === "event" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json(400, { error: "bad request" }); }
    if (!/^ad_[0-9a-f]{16}$/.test(String(b.id)) || !["view", "click"].includes(b.type)) return json(400, { error: "bad request" });
    const who = RL.ipOf(req, context);
    if (!(await RL.hit(getStore("ratelimit"), `adev:${b.id}:${b.type}`, who, 1, 3600e3))) return json(200, { ok: true, counted: false });   // 1 per visitor per hour
    const ad = await store.get(`ad:${b.id}`, { type: "json" }); if (!ad) return json(404, { error: "no ad" });
    const wasPending = ad.status === "pending";
    const finished = ads.count(ad, b.type);
    await store.setJSON(`ad:${ad.id}`, ad);
    if (wasPending && ad.status !== "pending") await goLive(env, store, ad);
    if (finished) {
      cache.at = 0;
      const m = adMail.finalReport(ad, links(env, ad));
      if (ad.email) await send(env, ad.email, m).catch((e) => console.error("final report mail", e));
      await send(env, access.ownerEmail(env), { subject: `Ad finished: ${ad.business} (${ad.views} views, ${ad.clicks} clicks)`, html: m.html }, ad.email).catch(() => {});
    }
    return json(200, { ok: true, counted: true });
  }

  // Buyer and owner routes need a signed link.
  const tok = ads.verify(url.searchParams.get("t") || "", secret(env));
  if (route === "decide" && req.method === "GET") {
    if (!tok || tok.role !== "owner") return page(403, "This link is invalid or expired.");
    const ad = await store.get(`ad:${tok.id}`, { type: "json" }); if (!ad || !ad.creative) return page(404, "Ad not found.");
    if (url.searchParams.get("d") === "reject") { ad.status = "rejected"; await store.setJSON(`ad:${ad.id}`, ad); cache.at = 0; return page(200, `Rejected. ${ad.business}'s ad is off the site. Reply to their email to sort it out.`); }
    ad.status = "live"; ad.liveAt = Date.now(); await store.setJSON(`ad:${ad.id}`, ad); cache.at = 0;
    await goLive(env, store, ad);
    return page(200, `Approved. ${ad.business}'s ad is live and they've been emailed.`);
  }
  if (!tok || tok.role !== "buyer") return json(403, { error: "This link is invalid or expired. Reply to your booking email and we'll send a new one." });
  const ad = await store.get(`ad:${tok.id}`, { type: "json" }); if (!ad) return json(404, { error: "Ad not found." });

  if (route === "me" && req.method === "GET") return json(200, ads.forBuyer(ad));

  if (route === "setup" && req.method === "POST") {
    if (!(await RL.hit(getStore("ratelimit"), "adsetup", tok.id, 30, 3600e3))) return json(429, { error: "Too many saves. Try again in a bit." });
    if (["done", "rejected"].includes(ad.status)) return json(409, { error: "This campaign is closed. Reply to your email to run another." });
    let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
    const r = ads.cleanCreative(b); if (r.error) return json(400, { error: r.error });
    const first = !ad.creative;
    ad.creative = r.creative; ad.draft = { ...r.creative };
    if (ad.status === "setup") { ad.status = "pending"; ad.submittedAt = Date.now(); }
    await store.setJSON(`ad:${ad.id}`, ad); cache.at = 0;
    const L = links(env, ad);
    if (first) {
      const liveAt = when(ad.submittedAt + ads.AUTO_LIVE_MS);
      if (ad.email) await send(env, ad.email, adMail.submitted(ad, L, liveAt)).catch((e) => console.error("ad submitted mail", e));
      await send(env, access.ownerEmail(env), adMail.ownerReview(ad, L), ad.email).catch((e) => console.error("ad review mail", e));
    }
    return json(200, ads.forBuyer(ad));
  }
  return json(405, { error: "Method not allowed" });
};
export const config = { path: ["/api/site-ads/active", "/api/site-ads/me", "/api/site-ads/setup", "/api/site-ads/decide", "/api/site-ads/event"] };
