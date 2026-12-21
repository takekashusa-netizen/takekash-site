// Personal emails for every website-ad buyer. Each one names their brand, shows THEIR ad, and links to THEIR pages.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wrap = (inner) => `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;line-height:1.55">${inner}<p style="color:#777;font-size:12px;margin-top:28px">TakeKash Gaming · TakeKash · takekash.com</p></div>`;
const btn = (href, label) => `<p><a href="${esc(href)}" style="display:inline-block;background:#E8452F;color:#fff;text-decoration:none;font-weight:bold;border-radius:8px;padding:12px 18px">${esc(label)}</a></p>`;
// The ad exactly as it will look on the site (dark card, "SPONSORED" tag).
function preview(c, business) {
  if (!c) return "";
  return `<div style="background:#12161a;border:1px dashed #3a4249;border-radius:12px;padding:14px 16px;color:#F4F5F2;margin:14px 0">
<div style="font-size:10px;letter-spacing:2px;color:#7d868c;text-align:right">SPONSORED</div>
<div style="font-weight:bold;font-size:16px">${esc(c.title || business || "Your headline")}</div>
<div style="color:#AEB6BB;font-size:13px;margin-top:4px">${esc(c.text || "Your one line about the product goes here.")}</div>
${c.image ? `<img src="${esc(c.image)}" alt="" style="max-width:100%;border-radius:8px;margin-top:8px">` : ""}</div>`;
}
const hi = (ad) => esc(ad.contact ? ad.contact.split(" ")[0] : ad.business || "there");

function welcome(ad, links) {
  return { subject: `${ad.business || "Your brand"} × TakeKash Gaming: let's build your ad`,
    html: wrap(`<p>Hey ${hi(ad)},</p>
<p>Thanks for backing the channel${ad.business ? `, and welcome, <b>${esc(ad.business)}</b>` : ""}. Your pack is <b>${ad.purchasedViews.toLocaleString()} views</b> on takekash.com, in front of gamers and streamers shopping for gear and watching the stream.</p>
<p>I've set up a page just for your ad. Write your headline and one line, add an image if you have one, pick where it runs, and you'll see it exactly as viewers will before you hit save:</p>
${btn(links.setup, "Build my ad")}
<p>Here's where it starts${ad.draft.url ? `, already linked to <a href="${esc(ad.draft.url)}">${esc(ad.draft.url)}</a>` : ""}:</p>
${preview({ title: ad.draft.title }, ad.business)}
<p>Once it's live, your private report shows views and clicks in real time:<br><a href="${esc(links.report)}">${esc(links.report)}</a></p>
<p>Questions or want me to write it for you? Just reply to this email.</p><p>TakeKash Gaming</p>`) };
}
function submitted(ad, links, liveAt) {
  return { subject: `${ad.business || "Your"} ad is saved, live by ${liveAt}`,
    html: wrap(`<p>Hey ${hi(ad)},</p><p>Your ad is in. Here's exactly how it will look:</p>${preview(ad.creative, ad.business)}
<p>It runs on <b>${esc(links.slotName)}</b> and opens <a href="${esc(ad.creative.url)}">${esc(ad.creative.url)}</a>. It goes live by <b>${esc(liveAt)}</b> (usually sooner) and runs until it reaches ${ad.purchasedViews.toLocaleString()} views.</p>
<p>Want to change anything before then? Use the same page:</p>${btn(links.setup, "Edit my ad")}<p>Live report: <a href="${esc(links.report)}">${esc(links.report)}</a></p><p>TakeKash Gaming</p>`) };
}
function ownerReview(ad, links) {
  return { subject: `Ad to review: ${ad.business || ad.email} (auto-live in 2h)`,
    html: wrap(`<p><b>${esc(ad.business)}</b> &lt;${esc(ad.email)}&gt; submitted their website ad:</p>${preview(ad.creative, ad.business)}
<p>Slot: ${esc(links.slotName)}<br>Link: <a href="${esc(ad.creative.url)}">${esc(ad.creative.url)}</a></p>
<p>It goes live automatically in 2 hours. Approve now or stop it:</p>${btn(links.approve, "Approve now")}<p><a href="${esc(links.reject)}">Reject (keeps it off the site and tells me to follow up)</a></p>`) };
}
function live(ad, links) {
  return { subject: `You're live on takekash.com, ${ad.business || "and counting"}`,
    html: wrap(`<p>Hey ${hi(ad)},</p><p>Your ad is live right now:</p>${preview(ad.creative, ad.business)}
<p>Watch the views and clicks come in on your private report:</p>${btn(links.report, "See my live report")}<p>TakeKash Gaming</p>`) };
}
function finalReport(ad, links) {
  const ctr = ad.views ? ((ad.clicks / ad.views) * 100).toFixed(1) : "0.0";
  return { subject: `${ad.business || "Your"} campaign wrap-up: ${ad.views.toLocaleString()} views, ${ad.clicks} ${ad.clicks === 1 ? "click" : "clicks"}`,
    html: wrap(`<p>Hey ${hi(ad)},</p><p>Your campaign on takekash.com just finished. Thank you for sponsoring the channel.</p>
<table style="border-collapse:collapse;margin:10px 0"><tr><td style="padding:6px 14px 6px 0">Views</td><td><b>${ad.views.toLocaleString()}</b></td></tr><tr><td style="padding:6px 14px 6px 0">Clicks to your site</td><td><b>${ad.clicks}</b></td></tr><tr><td style="padding:6px 14px 6px 0">Click-through rate</td><td><b>${ctr}%</b></td></tr></table>
${preview(ad.creative, ad.business)}
<p>Full report: <a href="${esc(links.report)}">${esc(links.report)}</a></p>
<p>Want to keep it running? Another ${ad.purchasedViews.toLocaleString()} views is the same $50:</p>${btn(links.renew, "Run it again")}
<p>Or ask about a sponsored video or stream segment: <a href="${esc(links.brands)}">${esc(links.brands)}</a>. Just reply here.</p><p>TakeKash Gaming</p>`) };
}
module.exports = { welcome, submitted, ownerReview, live, finalReport, preview };
