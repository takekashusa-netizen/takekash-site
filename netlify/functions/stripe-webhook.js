// EditFlow Pro fulfillment — Stripe webhook (no npm dependencies).
//
// Fires on checkout.session.completed. Only acts on sessions created from a
// Stripe PAYMENT LINK (the EditFlow Pro link), so checkouts from the TakeKash
// clip tool (created through the API) are ignored.
//
// Netlify → Site configuration → Environment variables:
//   STRIPE_WEBHOOK_SECRET   whsec_... from the Stripe webhook endpoint
//   (email goes through lib/mail.cjs: the Gmail sender outbox; no Resend key needed)
//   OWNER_EMAIL             where YOU get the "new customer" alert
//   REPLY_TO                (optional) where buyer replies go; defaults to OWNER_EMAIL
//   APP_ACCESS_URL          (optional) link to the app; also derives the Starter Pack link (<url>/starter-pack/). If unset, the buyer is told access follows personally
//   PACK_URL                (optional) override the Starter Pack link
//   PORTAL_URL              (optional) Stripe customer-portal link; if unset the email says to reply to cancel
//   EDITFLOW_PAYMENT_LINK_ID plink_... of the EditFlow Pro link; without it no sale is treated as EditFlow

const crypto = require("crypto");
const { connectLambda, getStore } = require("@netlify/blobs");
const seoAccess = require("../../lib/seo/access.cjs");
const funnel = require("../../lib/seo/funnel.cjs");

const refunds = require("../../lib/refunds.cjs");
const LINKS = require("../../lib/store-links.cjs");
const CLIENTS = require("../../lib/clients.cjs");
const CLIENT_MAIL = require("../../lib/client-mail.cjs");
const GRANTS = require("../../lib/partner-grants.cjs");
const SITE_ADS = require("../../lib/site-ads.cjs");
const SITE_AD_MAIL = require("../../lib/site-ad-mail.cjs");

// Verification without a signing secret: re-read the event from Stripe by id (evt_...). Returns null when
// Stripe does not know the id (forged), throws on network or auth problems (500 so Stripe retries).
async function fetchEventFromStripe(id) {
  if (!/^evt_[A-Za-z0-9]{8,64}$/.test(String(id || ""))) return null;
  const key = process.env.STRIPE_SECRET_KEY; if (!key) throw new Error("no STRIPE_SECRET_KEY");
  const r = await fetch(`https://api.stripe.com/v1/events/${id}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`stripe ${r.status}`);
  return r.json();
}
const TOLERANCE_SECONDS = 300;

// Older orders have no pi: index; ask Stripe which checkout session the payment intent belongs to.
async function stripeSessionForPI(pi) {
  const key = process.env.STRIPE_SECRET_KEY; if (!key) return null;
  const r = await fetch(`https://api.stripe.com/v1/checkout/sessions?payment_intent=${encodeURIComponent(pi)}&limit=1`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`stripe ${r.status}`);
  const d = await r.json(); return (d.data && d.data[0] && d.data[0].id) || null;
}

function verifyStripeSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    })
  );
  const t = parts.t;
  // a header can carry several v1 signatures (secret rotation); collect them all
  const v1s = header
    .split(",")
    .map((kv) => kv.trim())
    .filter((kv) => kv.startsWith("v1="))
    .map((kv) => kv.slice(3));
  if (!t || v1s.length === 0) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(t));
  if (!Number.isFinite(age) || age > TOLERANCE_SECONDS) return false;

  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");
  return v1s.some((sig) => {
    const sigBuf = Buffer.from(sig, "hex");
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
  });
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// One mail layer for the whole site (Gmail sender / outbox); owner alerts go to the owner email even without OWNER_EMAIL set.
const mail = require("../../lib/mail.cjs");
async function sendEmail({ to, subject, html, replyTo }) {
  await mail.send(process.env, { to: to || seoAccess.ownerEmail(process.env), subject, html, replyTo: replyTo || undefined });
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Method not allowed" };

  const rawBody = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  const sig = event.headers["stripe-signature"] || event.headers["Stripe-Signature"];

  let evt;
  if (process.env.STRIPE_WEBHOOK_SECRET) {
    if (!verifyStripeSignature(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET)) {
      return { statusCode: 400, body: "Invalid signature" };
    }
    try { evt = JSON.parse(rawBody); } catch { return { statusCode: 400, body: "Bad JSON" }; }
  } else {
    // No signing secret on this host: never trust the request body. Take only the event id and fetch the
    // event from Stripe with our own secret key; a forged id simply is not found.
    let claimed; try { claimed = JSON.parse(rawBody); } catch { return { statusCode: 400, body: "Bad JSON" }; }
    try { evt = await fetchEventFromStripe(claimed && claimed.id); }
    catch (err) { console.error("stripe event fetch failed:", err.message); return { statusCode: 500, body: "verify failed" }; }
    if (!evt) return { statusCode: 400, body: "Unknown event" };
  }

  // SEO Studio entitlements live in Netlify Blobs ("seo-access").
  connectLambda(event);
  // Same signing key as the ebook pages (self-generated in the "keys" store when no env secret is set),
  // so download links emailed from here verify on /api/ebook-download.
  await seoAccess.ensureSigningSecret(getStore("keys"));
  const seoStore = getStore("seo-access"); // connectLambda gives no uncached URL, so default consistency here (writes are unaffected)

  // Subscription ended or changed: turn SEO Studio access off/on to match. 500 on failure so Stripe retries.
  if (evt.type === "customer.subscription.deleted" || evt.type === "customer.subscription.updated") {
    // Clip Club: monthly clips stop when the subscription ends, and resume if it comes back.
    try {
      const sub0 = evt.data.object, cs = getStore("clients"), ref = sub0 && sub0.id ? await cs.get(`sub:${sub0.id}`, { type: "json" }) : null;
      if (ref) { const c = await cs.get(`client:${ref.id}`, { type: "json" });
        const on = evt.type === "customer.subscription.updated" && ["active", "trialing", "past_due"].includes(sub0.status);
        if (c && c.active !== on) { c.active = on; await cs.setJSON(`client:${c.id}`, c); } }
    } catch (err) { console.error("client subscription sync failed", err); return { statusCode: 500, body: "client sync failed" }; }

    const sub = evt.data.object;
    const active = evt.type === "customer.subscription.updated" && ["active", "trialing", "past_due"].includes(sub.status);
    try { await seoAccess.setSubStatus(seoStore, sub.id, active); }
    catch (err) { console.error("SEO access update failed:", err); return { statusCode: 500, body: "access update failed" }; }
    return { statusCode: 200, body: "ok" };
  }

  // Refund: take back the partner credit for that order (owed -> reversed; already paid -> clawback owed).
  // Only full refunds reverse; a partial refund is left for the owner. 500 on failure so Stripe retries.
  if (evt.type === "charge.refunded") {
    const ch = evt.data.object;
    if (!ch.refunded) return { statusCode: 200, body: "partial refund: no change" };
    try { const r = await refunds.handle({ orders: getStore("orders"), partnerStore: getStore("partners"), quota: getStore("clip-quota"), charge: ch, lookupSession: (pi) => stripeSessionForPI(pi) });
      return { statusCode: 200, body: r.reversed ? "partner credit reversed" : "ok" }; }
    catch (err) { console.error("refund handling failed:", err); return { statusCode: 500, body: "refund handling failed" }; }
  }

  // Bank debits (ACH) finish checkout as "unpaid" and settle days later with
  // checkout.session.async_payment_succeeded. Act exactly once, when the money is actually in.
  // Monthly website ads: each paid renewal adds a month of views to that brand's ad. 500 -> Stripe retries.
  if (evt.type === "invoice.paid" && evt.data && evt.data.object && evt.data.object.billing_reason === "subscription_cycle") {
    const inv = evt.data.object, sub = inv.subscription || (inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.subscription);
    if (!sub) return { statusCode: 200, body: "ignored" };
    try {
      const store = getStore("site-ads"), id = await store.get(`sub:${sub}`);
      if (!id) return { statusCode: 200, body: "ignored" };
      const ad = await store.get(`ad:${id}`, { type: "json" });
      if (ad && SITE_ADS.refill(ad, inv.id)) await store.setJSON(`ad:${ad.id}`, ad);
      return { statusCode: 200, body: "refilled" };
    } catch (err) { console.error("site ad refill failed", err); return { statusCode: 500, body: "refill failed" }; }
  }
  if (evt.type !== "checkout.session.completed" && evt.type !== "checkout.session.async_payment_succeeded") return { statusCode: 200, body: "ignored" };

  const s = evt.data.object;
  if (s.payment_status === "unpaid") return { statusCode: 200, body: "awaiting bank payment" };

  // Ebook sale: email the buyer their signed download links (the thanks page also shows them).
  if (s.metadata && s.metadata.product === "ebook") {
    const E = require("../../lib/ebooks.cjs");
    const email = s.customer_details && s.customer_details.email, p = E.CATALOG[s.metadata.sku];
    if (!p || s.payment_status !== "paid") return { statusCode: 200, body: "ignored" };
    const site = process.env.SITE_URL || "https://takekash.com";
    const links = p.files.map((f) => `<li><a href="${site}/api/ebook-download?t=${E.signDownload(s.id, f)}">${esc(E.CATALOG[f].title)}</a></li>`).join("");
    try {
      if (email) await sendEmail({ to: email, replyTo: process.env.REPLY_TO || seoAccess.ownerEmail(process.env), subject: `Your download: ${p.title}`,
        html: `<p>Thanks for your purchase! Your ${p.files.length > 1 ? "ebooks are" : "ebook is"} ready:</p><ul>${links}</ul><p>Links work for 7 days (up to 10 downloads each). Lost them? Open <a href="${site}/ebooks/thanks?session_id=${s.id}">your purchase page</a> any time.</p><p style="color:#666;font-size:12px">${esc(E.LICENSE)}</p>` });
      await sendEmail({ to: seoAccess.ownerEmail(process.env), subject: `Ebook sale: ${p.short} (${email || "no email"})`, html: `<p>${esc(p.title)} sold to ${esc(email)} for $${(s.amount_total / 100).toFixed(2)}.</p>` });
    } catch (err) { console.error("ebook email failed", err); return { statusCode: 500, body: "email failed" }; }
    return { statusCode: 200, body: "ok" };
  }

  // Clip-tool (TakeKash) sale: created by /api/create-checkout-session, tagged metadata.product=takekash.
  // No buyer email is defined for it yet, so just alert the owner. Fail with 500 so Stripe retries.
  if (s.metadata && s.metadata.product === "takekash") {
    const who = (s.customer_details && s.customer_details.email) || "(no email)";
    // Unlock SEO Studio for this buyer. Fail with 500 so Stripe retries rather than leave a paid customer locked out.
    try { if (s.customer_details && s.customer_details.email) await seoAccess.grant(seoStore, s.customer_details.email, s.subscription, Date.now(), (s.amount_total || 0) >= 4900 ? "pro" : "creator"); await funnel.track(getStore("funnel"), "purchase"); }
    catch (err) { console.error("SEO access grant failed:", err); return { statusCode: 500, body: "access grant failed" }; }
    const amt = typeof s.amount_total === "number" ? `$${(s.amount_total / 100).toFixed(2)}` : "";
    try {
      await sendEmail({
        to: seoAccess.ownerEmail(process.env),
        subject: `New TakeKash subscriber: ${who}`,
        html: `<p><b>New TakeKash (clip tool) subscriber</b></p>
               <p>Email: ${esc(who)}<br>Amount: ${esc(amt)}<br>Subscription: ${esc(s.subscription)}<br>Session: ${esc(s.id)}</p>`,
      });
    } catch (err) {
      console.error("Owner alert (TakeKash) failed:", err);
      return { statusCode: 500, body: "owner alert failed" };
    }
    return { statusCode: 200, body: "ok" };
  }

  // Store payment links (Clip Club, agents, clip packs, bundles, overlays, website ads). These are NOT EditFlow:
  // without this, an unpinned EditFlow handler would email every one of these buyers EditFlow access by mistake.
  const link = s.payment_link && LINKS.STORE_LINKS[s.payment_link];
  if (link) {
    const email = (s.customer_details && s.customer_details.email) || "";
    const biz = (s.customer_details && s.customer_details.business_name) || "";
    const amt = typeof s.amount_total === "number" ? `$${(s.amount_total / 100).toFixed(2)}` : "";
    const fields = (s.custom_fields || []).map((f) => `${esc((f.label && f.label.custom) || f.key)}: ${esc((f.text && f.text.value) || (f.dropdown && f.dropdown.value) || (f.numeric && f.numeric.value) || "")}`).join("<br>");
    try {
      await sendEmail({ to: seoAccess.ownerEmail(process.env), subject: `SALE: ${link.name} ${amt} (${email || "no email"})`,
        html: `<p><b>${esc(link.name)}</b> ${esc(amt)}</p><p>Email: ${esc(email)}${biz ? `<br>Business: ${esc(biz)}` : ""}<br>Session: ${esc(s.id)}</p>${fields ? `<p>${fields}</p>` : ""}${link.kind === "site_ad" ? "<p>They got a personal setup link. You\'ll get a review email when they submit the ad; it goes live automatically 2 hours later unless you reject it.</p>" : "<p>They got a welcome by name and their own page with a brief built for this product. You'll get a CLIENT BRIEF email when they fill it in.</p>"}` });
    } catch (err) { console.error("Owner sale alert failed:", err); return { statusCode: 500, body: "owner alert failed" }; }
    try { await funnel.track(getStore("funnel"), "purchase"); } catch (e) {}
    if (link.kind === "site_ad") {
      // Create the brand's own ad record and send their personal setup + report links. 500 -> Stripe retries.
      try {
        const store = getStore("site-ads"), ad = SITE_ADS.fromSession(s);
        const existing = await store.get(`ad:${ad.id}`, { type: "json" });
        if (!existing) {
          await store.setJSON(`ad:${ad.id}`, ad);
          if (ad.subscription) await store.set(`sub:${ad.subscription}`, ad.id);
          if (ad.email) { const m = SITE_AD_MAIL.welcome(ad, SITE_ADS.links(process.env, ad));
            await sendEmail({ to: ad.email, replyTo: process.env.REPLY_TO || seoAccess.ownerEmail(process.env), subject: m.subject, html: m.html }); }
        }
      } catch (err) { console.error("site ad setup failed", err); return { statusCode: 500, body: "site ad setup failed" }; }
    }
    // Creator and Pro include SEO Studio. 500 -> Stripe retries rather than leave a paid customer locked out.
    if (link.seo && email) {
      try { await seoAccess.grant(seoStore, email, s.subscription, Date.now(), link.seo); }
      catch (err) { console.error("SEO access grant failed:", err); return { statusCode: 500, body: "access grant failed" }; }
    }
    if (link.kind !== "site_ad") {
      // Every other buyer gets their own custom job: a private page, a brief built for what they bought,
      // and (Clip Club) this month's clips on their account right away. 500 -> Stripe retries; all steps are idempotent.
      try {
        const store = getStore("clients"), c = CLIENTS.fromSession(s, link);
        const existing = await store.get(`client:${c.id}`, { type: "json" });
        if (!existing) {
          const due = CLIENTS.dueGrant(c);
          if (due && c.email) { await GRANTS.grant(getStore("clip-quota"), c.email, due.id, due.clips); c.grants.push(due.id); }
          await store.setJSON(`client:${c.id}`, c);
          if (c.subscription) await store.setJSON(`sub:${c.subscription}`, { id: c.id });
          if (c.email) { const m = CLIENT_MAIL.welcome({ ...c, ...CLIENTS.forClient(c) }, CLIENTS.pageLink(process.env, c));
            await sendEmail({ to: c.email, replyTo: process.env.REPLY_TO || seoAccess.ownerEmail(process.env), subject: m.subject, html: m.html }); }
        }
      } catch (err) { console.error("client setup failed", err); return { statusCode: 500, body: "client setup failed" }; }
    }
    return { statusCode: 200, body: `store sale: ${link.kind}` };
  }

  // EditFlow Pro only when this sale came from the one link pinned in EDITFLOW_PAYMENT_LINK_ID. Any other
  // unlisted link alerts the owner and sends the buyer nothing, so nobody gets another product's welcome.
  const pinned = process.env.EDITFLOW_PAYMENT_LINK_ID;
  if (!s.payment_link) return { statusCode: 200, body: "not a payment link" };
  if (!pinned || s.payment_link !== pinned) {
    const who = (s.customer_details && s.customer_details.email) || "(no email)";
    try {
      await sendEmail({ to: seoAccess.ownerEmail(process.env), subject: `ACTION NEEDED: sale from an unlisted checkout (${who})`,
        html: `<p>A payment came in from a checkout link that is not in lib/store-links.cjs, so the buyer got no welcome or page.</p><p>Email: ${esc(who)}<br>Link: ${esc(s.payment_link)}<br>Session: ${esc(s.id)}</p>` });
    } catch (err) { console.error("Unlisted sale alert failed:", err); return { statusCode: 500, body: "owner alert failed" }; }
    return { statusCode: 200, body: "unlisted payment link" };
  }

  const email = s.customer_details && s.customer_details.email;
  const name = (s.customer_details && s.customer_details.name) || "there";
  const amount = typeof s.amount_total === "number" ? `$${(s.amount_total / 100).toFixed(2)}` : "";

  // 1) Alert the owner first. If this fails, return 500 so Stripe retries — never lose a paying customer.
  try {
    await sendEmail({
      to: seoAccess.ownerEmail(process.env),
      subject: `New EditFlow Pro customer: ${email || "(no email)"}`,
      html: `<p><b>New EditFlow Pro subscriber</b></p>
             <p>Name: ${esc(name)}<br>Email: ${esc(email)}<br>Amount: ${esc(amount)}<br>
             Subscription: ${esc(s.subscription)}<br>Session: ${esc(s.id)}</p>`,
    });
  } catch (err) {
    console.error("Owner alert failed:", err);
    return { statusCode: 500, body: "owner alert failed" };
  }

  // 2) Confirm to the buyer. A failure here is logged, not retried (avoids duplicate owner alerts).
  if (email) {
    const appUrl = process.env.APP_ACCESS_URL;
    // Starter Pack lives at <app url>/starter-pack/ (override with PACK_URL if it ever moves)
    const packUrl = process.env.PACK_URL || (appUrl ? appUrl.replace(/\/?$/, "/") + "starter-pack/" : "");
    const access = appUrl
      ? `<p><a href="${esc(appUrl)}">Open EditFlow →</a></p>
         <p>Your <b>Starter Pack</b> is included: templates for finding clients, quotes, revisions, invoices and late payments, plus a quote calculator.<br>
         <a href="${esc(packUrl)}">Open the Starter Pack →</a></p>`
      : `<p>I'll send your access details personally within 24 hours.</p>`;
    // Always-true cancellation line: portal link if configured, otherwise "reply to cancel" (replies reach the owner).
    const portal = process.env.PORTAL_URL;
    const manage = portal
      ? `<p>Update your card or cancel anytime: <a href="${esc(portal)}">manage your subscription</a>.</p>`
      : `<p>To cancel or change your plan, just reply to this email.</p>`;
    try {
      await sendEmail({
        to: email,
        replyTo: process.env.REPLY_TO || seoAccess.ownerEmail(process.env),
        subject: "You're in — EditFlow Pro",
        html: `<p>Hey ${esc(name)},</p>
               <p>Thanks for subscribing to EditFlow Pro${amount ? ` (${esc(amount)}/mo)` : ""}. Your payment went through.</p>
               ${access}
               ${manage}
               <p>Reply to this email if anything looks off — I read every one.</p>`,
      });
    } catch (err) {
      console.error("Buyer email failed:", err);
    }
  }

  return { statusCode: 200, body: "ok" };
};
