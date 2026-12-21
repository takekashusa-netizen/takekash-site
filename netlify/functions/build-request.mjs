// POST /api/build-request {name,email,company,type,budget,timeline,notes,rush,website}
// Custom build intake (websites, bots, apps, AI tools, code fixes). The client gets a scoped monthly/annual plan by email
// within seconds; the owner gets the request + plan; the request is kept in Blobs ("build-requests").
import { getStore } from "@netlify/blobs";
import crypto from "crypto";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import RL from "../../lib/ratelimit.cjs";
import bp from "../../lib/build-plan.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export function planEmail(r, p) {
  const first = esc(r.name.split(" ")[0]);
  const li = p.lines.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join("");
  return { subject: `Your ${p.kind === "Not sure yet" ? "custom build" : p.kind.toLowerCase()} plan from TakeKash`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;line-height:1.55">
<p>Hey ${first},</p><p>Thanks for telling us what you need. Here's the plan we'd start from:</p>
<div style="border:1px solid #e3e3e3;border-left:4px solid #E8452F;border-radius:8px;padding:12px 16px;margin:12px 0"><b style="font-size:17px">${esc(p.headline)}</b>
<p style="margin:6px 0 0"><b>${esc(p.price)}</b> · ${esc(p.timeline)}</p><ul style="padding-left:18px;margin:8px 0 0">${li}</ul>
<p style="margin:8px 0 0;color:#555;font-size:14px">Hosting, backups and updates are part of the plan. Want everything TakeKash does? All-Access is $997 a year.</p></div>
${r.notes ? `<p>You wrote: <i>"${esc(r.notes)}"</i>. We'll scope the exact price around that.</p>` : ""}
${p.fitsBudget === false ? `<p>Your monthly budget is under this plan's price. Reply and we'll suggest a smaller first version that fits it.</p>` : ""}
<p><b>Next:</b> TakeKash Gaming replies personally within 24 hours with your plan and a start date. Have a sketch, a site you like or files? Just reply with them.</p>
<p>TakeKash<br><a href="https://takekash.com/build">takekash.com/build</a></p></div>` };
}

export default async (req, context) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
  if (b.website) return json(200, { ok: true });
  const r = { name: clip(b.name, 80), email: clip(b.email, 254).toLowerCase(), company: clip(b.company, 80), type: clip(b.type, 40) || "Not sure yet",
    budget: clip(b.budget, 30) || "Not sure yet", timeline: clip(b.timeline, 30) || "Flexible", notes: clip(b.notes, 1500), rush: b.rush === true || b.rush === "on", at: Date.now() };
  if (!r.name || !access.validEmail(r.email)) return json(400, { error: "Add your name and a valid email." });
  if (!r.notes || r.notes.length < 10) return json(400, { error: "Tell us in a sentence or two what you want built." });
  if (!(await RL.hit(getStore("ratelimit"), "buildreq", RL.ipOf(req, context), 5, 3600e3))) return json(429, { error: "Too many requests. Try again in a bit." });
  const p = bp.plan(r), env = process.env;
  const id = "bd_" + crypto.randomBytes(6).toString("hex");
  await getStore("build-requests").setJSON(`req:${id}`, { id, ...r, plan: p.headline, price: p.price });
  const m = planEmail(r, p);
  try {
    await mail.send(env, { to: r.email, replyTo: env.REPLY_TO || access.ownerEmail(env), subject: m.subject, html: m.html });
    await mail.send(env, { to: access.ownerEmail(env), replyTo: r.email, subject: `🛠️ Build request: ${r.type} (${r.budget}${r.rush ? ", RUSH" : ""}) from ${r.company || r.name}`,
      html: `<p><b>${esc(r.name)}</b> &lt;${esc(r.email)}&gt;${r.company ? ` · ${esc(r.company)}` : ""}</p><p>Wants: ${esc(r.type)}<br>Budget: ${esc(r.budget)}<br>Timeline: ${esc(r.timeline)}${r.rush ? " (rush)" : ""}</p><p>What they need:<br><i>${esc(r.notes)}</i></p><p>They were sent this plan. Reply within 24h with a fixed price; take 50% via a Stripe invoice before starting.</p>${m.html}` });
  } catch (e) { console.error("build request mail failed", e); return json(502, { error: "We couldn't send your plan right now. Please try again in a minute." }); }
  return json(200, { ok: true, headline: p.headline, price: p.price });
};
export const config = { path: ["/api/build-request"] };
