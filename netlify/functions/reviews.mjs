// GET  /api/reviews                    approved reviews (public: stars, one line, display name)
// POST /api/reviews {t, stars, quote, name, share}   customer's review (t = link from the review email)
// GET  /api/reviews/approve?t=         owner's one-click approve link (from the owner email)
import { getStore } from "@netlify/blobs";
import crypto from "crypto";
import R from "../../lib/reviews.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import RL from "../../lib/ratelimit.cjs";
const json = (s, b, cache = "no-store") => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": cache } });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export default async (req, context) => {
  const env = process.env, url = new URL(req.url), store = getStore("reviews");
  await access.ensureSigningSecret(getStore("keys"));
  const secret = env.SEO_TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET, site = (env.SITE_URL && !/netlify\.app/.test(env.SITE_URL) ? env.SITE_URL : "https://takekash.com").replace(/\/$/, "");
  if (url.pathname.endsWith("/approve")) {
    const p = R.verify(url.searchParams.get("t"), secret, "approve");
    const r = p && (await store.get(`rev:${p.id}`, { type: "json" }));
    if (!r) return new Response("This link isn't valid.", { status: 404 });
    r.approved = true; await store.setJSON(`rev:${r.id}`, r);
    return new Response(`<p style="font-family:sans-serif">Approved. It shows on <a href="${site}/clip-studio#reviews">/clip-studio</a> now.</p>`, { headers: { "Content-Type": "text/html" } });
  }
  if (req.method === "GET") {
    const out = [];
    for (const b of (await store.list({ prefix: "rev:" })).blobs) { const r = await store.get(b.key, { type: "json" }); if (r && r.approved && r.share && r.quote) out.push(R.publicView(r)); }
    out.sort((a, b) => (b.at > a.at ? 1 : -1));
    return json(200, { reviews: out.slice(0, 12) }, "public, max-age=300");
  }
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  if (!(await RL.hit(getStore("ratelimit"), "reviews", RL.ipOf(req, context), 20, 3600e3))) return json(429, { error: "Too many tries." });
  let b; try { b = await req.json(); } catch { return json(400, { error: "Bad request" }); }
  const p = R.verify(b && b.t, secret, "ask");
  if (!p) return json(404, { error: "This link isn't valid." });
  const v = R.clean(b);
  const id = crypto.createHash("sha256").update(String(p.jid)).digest("hex").slice(0, 16);
  const rec = { id, jid: p.jid, email: p.e, ...v, at: new Date().toISOString(), approved: false };
  await store.setJSON(`rev:${id}`, rec);
  try {
    const ok = `${site}/api/reviews/approve?t=${R.sign({ id }, secret, "approve")}`;
    await mail.send(env, { to: access.ownerEmail(env), subject: `REVIEW: ${"★".repeat(v.stars)} from ${p.e}`, replyTo: p.e,
      html: `<p><b>${"★".repeat(v.stars)}${"☆".repeat(5 - v.stars)}</b></p><p>"${esc(v.quote || "(no comment)")}"</p><p>Name to show: ${esc(v.name || "(none)")} · Share allowed: ${v.share ? "yes" : "no"}</p>${v.share && v.quote ? `<p><a href="${ok}">Approve for the site →</a></p>` : ""}` });
  } catch (e) { console.error("review owner mail", e); }
  return json(200, { ok: true, followUp: v.stars <= 3 });
};
export const config = { path: ["/api/reviews", "/api/reviews/approve"] };
