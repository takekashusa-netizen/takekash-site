// POST /api/clip-job-done  — signed callback from the clip engine (GitHub Actions HMAC, or legacy Railway Ed25519).
// Verified against Railway's Ed25519 public key (pinned in Blobs on first fetch).
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import T from "../../lib/timeline.cjs";
import turnaround from "../../lib/turnaround.cjs";
import mail from "../../lib/mail.cjs";
import funnel from "../../lib/seo/funnel.cjs";
import D from "../../lib/seo/delivery.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Delivery email for professionals (takekash.com/pros): approval-first, no creator upsells, one clear next step.
export function proDeliveryHtml({ delivered, url, download, site = "https://takekash.com" }) {
  const from = String(url).startsWith("upload://") ? "your video" : `<a href="${esc(url)}">your video</a>`;
  return `<p>Your ${delivered} free clip${delivered === 1 ? " is" : "s are"} ready from ${from}. Each one was checked by a person before it reached you:</p>` +
    `<p><a href="${esc(download)}"><b>Review your clips →</b></a></p><p>The link works for 7 days. Nothing has been posted anywhere. They're yours to approve, share with your compliance reviewer, or post.</p>` +
    `<p>Want this for every video you record? The Clip Agent turns each new video into clips on a steady schedule, sent to you to approve first. It's $100 a month, set up within 72 hours, cancel anytime:</p>` +
    `<p><a href="${site}/pros#plan"><b>Start the Clip Agent →</b></a></p><p>Questions, or want the clips cut differently? Just reply to this email.</p><p>GtaxZombies, TakeKash</p>`;
}

const sendEmail = (env, to, subject, html) => mail.send(env, { to, subject, html });   // one mail layer: own relay | Resend | log

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const raw = await req.text();
  if (raw.length > 8192) return json(413, { error: "too large" });
  let body; try { body = JSON.parse(raw); } catch { return json(400, { error: "bad json" }); }
  const env = process.env, store = getStore("clip-requests");
  let p, r;
  if (typeof body.mac === "string") {               // free GitHub Actions engine: per-job HMAC key
    const jid = D.peekJid(body);
    r = jid ? await store.get(`req:${jid}`, { type: "json" }) : null;
    p = r ? D.verifyMacCallback(r.cbk, body) : null;
    if (!p || p.jid !== jid) return json(401, { error: "invalid signature" });
  } else {                                          // legacy Railway engine: Ed25519
    p = D.verifyCallback(await D.railwayPub(getStore("keys")), body);
    if (!p) return json(401, { error: "invalid signature" });
    r = await store.get(`req:${p.jid}`, { type: "json" });
  }
  if (!r) return json(404, { error: "unknown job" });
  await store.delete(`running:${p.jid}`).catch(() => {});   // engine finished: release its claim
  if (r.status !== "processing") return json(200, { ok: true, already: r.status });   // idempotent: retries are harmless

  const delivered = Math.max(0, Math.min(Number(p.delivered) || 0, r.reserved || 0));
  await D.refund(getStore("clip-quota"), r.slots || [], (r.reserved || 0) - delivered);   // pay only for clips delivered
  Object.assign(r, { status: p.status === "done" && p.download ? "delivered" : "failed", delivered, finishedAt: new Date().toISOString() });
  if (r.status === "delivered") Object.assign(r, { download: p.download, downloadExp: Date.now() + 7 * 864e5 - 36e5 });   // shown in the customer portal
  T.step(r, r.status, `${delivered} clip(s)`);
  if (r.status === "delivered") await turnaround.record(getStore("turnaround"), r).catch((e) => console.error("turnaround", e));
  await store.setJSON(`req:${p.jid}`, r);
  await funnel.track(getStore("funnel"), r.status === "delivered" ? "clip_delivered" : "clip_failed");

  try {
    if (r.status === "delivered" && r.seg === "pro") {   // professionals: approval-first wording and the next step
      const site = (process.env.SITE_URL && !/netlify\.app/.test(process.env.SITE_URL) ? process.env.SITE_URL : "https://takekash.com").replace(/\/$/, "");
      await sendEmail(env, r.email, `Your ${delivered} free clip${delivered === 1 ? "" : "s"} are ready to review`, proDeliveryHtml({ delivered, url: r.url, download: p.download, site }));
      await funnel.track(getStore("funnel"), "pros_delivered");
      try { await sendEmail(env, access.ownerEmail(env), `PRO LEAD: clips delivered to ${r.email}`,
        `<p>${delivered} free clip(s) were delivered to ${esc(r.email)} from <a href="${esc(r.url)}">${esc(r.url)}</a>.</p><p>Follow up personally in 2 days if they haven't replied or started the Clip Agent ($100/mo). They came from /pros${r.source ? ` via ${esc(r.source)}` : ""}.</p>`); }
      catch (e) { console.error("pro delivered alert failed", e); }
    } else if (r.status === "delivered") {
      await sendEmail(env, r.email, `Your ${delivered} clip${delivered === 1 ? "" : "s"} are ready`,
        `<p>Your clips from ${String(r.url).startsWith("upload://") ? "your video" : `<a href="${esc(r.url)}">this stream</a>`} are ready:</p><p><a href="${esc(p.download)}"><b>Download your clips →</b></a></p><p>The link works for 7 days. Need titles, captions and hashtags? Use <a href="${process.env.SITE_URL || "https://takekash.netlify.app"}/seo">SEO Studio</a> or the <a href="${process.env.SITE_URL || "https://takekash.netlify.app"}/kit">Upload Kit</a>.</p><p>Know a creator who needs clips? Get your link at <a href="${process.env.SITE_URL || "https://takekash.netlify.app"}/partners?ref=email">takekash.com/partners</a>: you both get 3 extra clips.</p><p>— TakeKash</p>`);
    } else {
      await sendEmail(env, r.email, "We couldn't make clips from that stream",
        `<p>We couldn't find clip-worthy moments in ${String(r.url).startsWith("upload://") ? "your video" : `<a href="${esc(r.url)}">this stream</a>`}, or it couldn't be downloaded. Nothing was taken from your clip allowance.</p><p>Reply to this email and we'll take a look by hand.</p><p>— TakeKash</p>`);
      await sendEmail(env, access.ownerEmail(env), "Clip job failed", `<p>Request ${esc(p.jid)} for ${esc(r.email)} failed. Stream: ${esc(r.url)}</p>`);
    }
  } catch (e) { console.error("delivery email failed", e); return json(500, { error: "email failed" }); }   // 500 => engine retries
  const after = await store.get(`req:${p.jid}`, { type: "json" });
  if (after) await store.setJSON(`req:${p.jid}`, T.step(after, "delivery_email"));
  return json(200, { ok: true });
};

export const config = { path: "/api/clip-job-done" };
