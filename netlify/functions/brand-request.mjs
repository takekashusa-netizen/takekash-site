// POST /api/brand-request {name,email,company,product,type,budget,notes,website}
// Every brand gets a personal plan by email within seconds (built from the rate card around what they asked for),
// the owner gets the request + that plan, and it is kept in Blobs ("brand-requests").
import { getStore } from "@netlify/blobs";
import crypto from "crypto";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import RL from "../../lib/ratelimit.cjs";
import bp from "../../lib/brand-plan.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export function proposalEmail(r, p) {
  const first = esc(r.name.split(" ")[0]);
  const li = (a) => a.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join("");
  return { subject: `${r.company} × TakeKash Gaming: ${p.headline.replace(/ for .*$/, "")} plan`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;line-height:1.55">
<p>Hey ${first},</p><p>Thanks for reaching out about ${esc(r.company)}${r.product ? ` and <b>${esc(r.product)}</b>` : ""}. Based on what you told me (${esc(r.type.toLowerCase())}${r.budget && r.budget !== "Not sure yet" ? `, ${esc(r.budget)}` : ""}), here's the plan I'd put together for you:</p>
<div style="border:1px solid #e3e3e3;border-left:4px solid #E8452F;border-radius:8px;padding:12px 16px;margin:12px 0"><b style="font-size:17px">${esc(p.headline)}</b><ul style="padding-left:18px;margin:8px 0 0">${li(p.lines)}</ul>${p.extras.length ? `<p style="margin:8px 0 0;color:#555;font-size:14px">Add-ons: ${p.extras.map(esc).join(" ")}</p>` : ""}</div>
${r.notes ? `<p>You mentioned: <i>"${esc(r.notes)}"</i>. I'll build around that.</p>` : ""}
<p><b>Next:</b> I'll reply personally within 24 hours with current views, audience details and open dates for ${esc(r.company)}. If the timing or budget is different from what you picked, just reply and I'll reshape it.</p>
${p.siteAd ? `<p>Want to start today? A monthly website ad goes live within hours: <a href="${p.siteAdLink}">$50 a month for 5,000 views a month</a>, or <a href="https://buy.stripe.com/5kQaEX3y23vsc83fVrdMI0E">$500 a year</a> (12 months for the price of 10). You build the ad yourself with a live preview.</p>` : ""}
<p>TakeKash Gaming<br><a href="https://takekash.com/watch">takekash.com/watch</a></p>
<p style="color:#777;font-size:12px">Every sponsored post is clearly labeled #ad. Paid partnerships only; no product-only deals.</p></div>` };
}

export default async (req, context) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
  if (b.website) return json(200, { ok: true });
  const r = { name: clip(b.name, 80), email: clip(b.email, 254).toLowerCase(), company: clip(b.company, 80), product: clip(b.product, 100),
    type: clip(b.type, 40) || "Not sure yet", budget: clip(b.budget, 30) || "Not sure yet", notes: clip(b.notes, 800), at: Date.now() };
  if (!r.name || !r.company || !access.validEmail(r.email)) return json(400, { error: "Add your name, brand and a valid email." });
  if (!(await RL.hit(getStore("ratelimit"), "brandreq", RL.ipOf(req, context), 5, 3600e3))) return json(429, { error: "Too many requests. Try again in a bit." });
  const p = bp.plan(r), env = process.env;
  const id = "br_" + crypto.randomBytes(6).toString("hex");
  await getStore("brand-requests").setJSON(`req:${id}`, { id, ...r, plan: p.headline });
  const m = proposalEmail(r, p);
  try {
    await mail.send(env, { to: r.email, replyTo: env.REPLY_TO || access.ownerEmail(env), subject: m.subject, html: m.html });
    await mail.send(env, { to: access.ownerEmail(env), replyTo: r.email, subject: `🤝 Brand request: ${r.company} (${r.type}, ${r.budget})`,
      html: `<p><b>${esc(r.name)}</b> &lt;${esc(r.email)}&gt; from <b>${esc(r.company)}</b></p><p>Product: ${esc(r.product || "-")}<br>Wants: ${esc(r.type)}<br>Budget: ${esc(r.budget)}<br>Notes: ${esc(r.notes || "-")}</p><p>They were sent this plan (reply to them within 24h with real numbers and dates):</p>${m.html}` });
  } catch (e) { console.error("brand request mail failed", e); return json(502, { error: "We couldn't send your plan right now. Please try again in a minute." }); }
  return json(200, { ok: true, headline: p.headline });
};
export const config = { path: ["/api/brand-request"] };
