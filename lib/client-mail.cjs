// Emails for buyers' custom jobs. Written per product, addressed by name, and always pointing at their own page.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wrap = (body) => `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;line-height:1.55">${body}<p>TakeKash Gaming<br><a href="https://takekash.com/watch">takekash.com/watch</a></p></div>`;
const btn = (href, label) => `<p><a href="${esc(href)}" style="display:inline-block;background:#E8452F;color:#fff;text-decoration:none;font-weight:bold;border-radius:8px;padding:12px 18px">${esc(label)}</a></p>`;
const box = (title, lines) => `<div style="border:1px solid #e3e3e3;border-left:4px solid #E8452F;border-radius:8px;padding:12px 16px;margin:12px 0"><b>${esc(title)}</b><ul style="padding-left:18px;margin:8px 0 0">${lines.map((l) => `<li style="margin:3px 0">${esc(l)}</li>`).join("")}</ul></div>`;

const INTRO = {
  club: (c) => `Welcome to <b>${esc(c.product)}</b>. Your first ${c.offer.clips} clips are already on your account, and a fresh batch lands at the start of every month while you're a member.`,
  clips: (c) => `Thanks for ordering <b>${esc(c.product)}</b>. This is cut for you, not from a template, so I need two minutes of your input first.`,
  overlay: (c) => `Thanks for ordering the <b>${esc(c.product)}</b>. Every overlay is designed from scratch around your channel, so tell me about it and I'll start designing.`,
  agent: (c) => `Welcome aboard. Your <b>${esc(c.product)}</b> gets set up around how ${c.business ? esc(c.business) : "your business"} actually works, so the first step is a short brief.`,
  business: (c) => `Thank you for ordering <b>${esc(c.product)}</b>. The next step is to tell me which videos to use and who approves the clips.`,
  website: (c) => `Thanks for ordering your website. The first step is a short brief about ${c.business ? esc(c.business) : "your business"}.`,
  addon: (c) => `Thanks for adding <b>${esc(c.product)}</b>. It's attached to your account.`,
};

function welcome(c, link) {
  const first = esc(c.firstName || "there");
  return { subject: c.offer.family === "business" ? `${first}, your clips are booked` : c.offer.family === "club" ? `${first}, your Clip Club page is ready` : `${first}, let's build your ${c.product}`,
    html: wrap(`<p>Hey ${first},</p><p>${INTRO[c.offer.family](c)}</p>
<p>Everything for your order lives on your own page: your plan, a short brief (about 2 minutes), and the next steps.</p>
${btn(link, "Open my page")}
<p style="color:#555;font-size:14px">Keep this email: the button is your private link. Reply anytime and it comes straight to me.</p>`) };
}

function briefThanks(c, link) {
  const first = esc(c.firstName || "there");
  const next = { club: "Submit a stream any time from your page and your clips come back in about an hour. I'll also watch for your best moments each week.",
    clips: "I'll start on your clips now and email you as soon as they're ready.", overlay: "I'll send the first design for your feedback. Two rounds of changes are included.",
    business: "I'll start on your clips and email them to you to approve. Nothing is posted without your OK.", agent: "I'll set the agent up around this and send you a short walkthrough within 2 business days.", website: "I'll build your site from this. It goes live within 72 hours and I'll send you the link.", addon: "It's applied to your order." }[c.offer.family];
  return { subject: `Your plan, ${first}`, html: wrap(`<p>Hey ${first},</p><p>Got your brief. Here's the plan built from your answers:</p>${box(c.product, c.plan)}<p>${esc(next)}</p>${btn(link, "See my page")}<p style="color:#555;font-size:14px">Want something changed? Update your brief on your page or reply to this email.</p>`) };
}

function ownerBrief(c, link) {
  const rows = Object.entries(c.brief || {}).map(([k, v]) => `<tr><td style="padding:3px 8px;color:#555">${esc(k)}</td><td style="padding:3px 8px">${esc(Array.isArray(v) ? v.join(", ") : v)}</td></tr>`).join("");
  return { subject: `CLIENT BRIEF: ${c.name || c.email} · ${c.product}`, html: `<p><b>${esc(c.name || "")}</b> &lt;${esc(c.email)}&gt;${c.business ? ` · ${esc(c.business)}` : ""}</p>${box("Their plan", c.plan)}<table>${rows}</table><p><a href="${esc(link)}">Their page</a></p>` };
}

function monthly(c, link, clips) {
  const first = esc(c.firstName || "there");
  return { subject: `${first}, ${clips} fresh clips are on your account`, html: wrap(`<p>Hey ${first},</p><p>Your Clip Club clips for this month just landed: <b>${clips} clips</b>, each up to ${c.offer.maxLen} seconds. Unused clips stay on your account.</p>${btn(link, "Send a stream")}`) };
}

module.exports = { welcome, briefThanks, ownerBrief, monthly };
