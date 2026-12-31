// Every buyer gets their own custom job: a private client page with a welcome written for their plan, a short brief
// built for what they bought, and a personal plan made from their answers. Owner gets the brief to work from.
// Clip Club subscribers also get their monthly clips granted automatically (bonus clips, lib/partner-grants.cjs).
// Store "clients": client:<id> -> record, sub:<subscriptionId> -> id. Plain logic, testable without a server.
const crypto = require("crypto");

// What each product promises. Clip lengths and stream hours match the published Clip Club limits.
const OFFERS = {
  // The clip tool plans: clips are added to the account every month. "Unlimited" is granted as 1,000 a month.
  "TakeKash Creator": { family: "clips", clips: 50, monthly: true },
  "TakeKash Pro": { family: "clips", clips: 1000, monthly: true },
  "Clip Club Starter": { family: "club", clips: 4, maxLen: 45, hours: 2 },
  "Clip Club Starter Yearly": { family: "club", clips: 4, maxLen: 45, hours: 2 },
  "Clip Club Grind": { family: "club", clips: 10, maxLen: 60, hours: 4 },
  "Clip Club Pro": { family: "club", clips: 20, maxLen: 60, hours: 6 },
  "TakeKash Business Agent (Starter)": { family: "agent" },
  // Every service for a year; the brief starts with clips (the biggest monthly delivery), agents are set up after.
  "TakeKash All-Access Annual": { family: "clips", clips: 40, allAccess: true },
  "TakeKash Site Plan": { family: "agent" },
  // Clips for businesses and podcasts (takekash.com/pros). Cut by hand from the videos they pick, so nothing is auto-granted.
  "Business Clips Starter Pack": { family: "business", count: "5 clips" },
  "Business Clips Monthly": { family: "business", count: "10 to 20 clips a month" },
};
function offerFor(link) {
  if (OFFERS[link.name]) return { ...OFFERS[link.name] };
  if (link.kind === "overlay") return { family: "overlay" };
  if (link.kind === "website") return { family: "website" };
  if (link.kind === "agent") return { family: "agent" };
  if (["pack", "plan", "bundle"].includes(link.kind)) return { family: "clips" };
  return { family: "addon" };
}

// The brief: only questions that change the work for this product.
const Q = {
  channel: { label: "Your channel or main link", type: "url", ph: "https://twitch.tv/yourname" },
  platforms: { label: "Where the clips go", type: "multi", options: ["TikTok", "YouTube Shorts", "Instagram Reels", "X", "Facebook", "LinkedIn"] },
  content: { label: "What you stream or record", type: "text", ph: "Warzone, Apex, podcast, church service, webinars..." },
  vibe: { label: "The moments you want", type: "multi", options: ["Clutch plays", "Funny moments", "Rage / reactions", "Hot takes", "Tips and how-tos", "Wholesome / community"] },
  captions: { label: "Caption style", type: "one", options: ["Big bold word-by-word", "Clean subtitles", "No captions"] },
  avoid: { label: "Anything to avoid", type: "text", ph: "Swearing, a certain segment, sponsor reads..." },
  brandname: { label: "Channel or brand name on the overlay", type: "text", ph: "TakeKash Gaming" },
  colors: { label: "Colors", type: "text", ph: "Black, red and white" },
  theme: { label: "Theme or vibe", type: "text", ph: "Zombie apocalypse, clean esports, cozy..." },
  overlayPlatform: { label: "Where you stream", type: "multi", options: ["Twitch", "Kick", "YouTube", "TikTok Live"] },
  examples: { label: "A link to a look you like (optional)", type: "url", ph: "https://..." },
  business: { label: "Business name", type: "text", ph: "Acme Realty" },
  job: { label: "What the agent should take off your plate", type: "multi", options: ["Document intake and sorting", "Clips from meetings, events or webinars", "Lead outreach", "Social content"] },
  tools: { label: "Tools you already use", type: "text", ph: "Gmail, Google Drive, Zoom, a CRM..." },
  volume: { label: "How much per week", type: "text", ph: "About 40 documents, 2 webinars..." },
  win: { label: "What a great first month looks like", type: "text", ph: "Every intake sorted same day..." },
  approver: { label: "Who approves clips before they post (name and email; add your compliance reviewer if you have one)", type: "text", ph: "Jane Smith jane@firm.com; compliance@firm.com" },
  site: { label: "Your current website or Google listing (optional)", type: "url", ph: "https://..." },
  videos: { label: "Link to your videos or the one to start with", type: "url", ph: "https://youtube.com/@yourshow" },
  notes: { label: "Anything else we should know", type: "text", ph: "" },
  age: { label: "I'm 18 or older, or I'm the parent or guardian who bought this and will manage it", type: "confirm" },
};
const BRIEF = {
  club: ["channel", "platforms", "content", "vibe", "captions", "avoid", "age"],
  clips: ["channel", "platforms", "content", "vibe", "captions", "avoid"],
  overlay: ["brandname", "overlayPlatform", "colors", "theme", "examples"],
  agent: ["business", "job", "tools", "volume", "platforms", "approver", "win"],
  addon: ["channel", "notes"],
  business: ["business", "videos", "platforms", "captions", "approver", "avoid", "notes"],
  website: ["business", "site", "notes"],
};

const b64u = (s) => Buffer.from(s).toString("base64url");
const key = (secret) => crypto.createHmac("sha256", String(secret)).update("takekash-clients-v1").digest();
function sign(id, secret, now = Date.now()) {
  const body = b64u(JSON.stringify({ c: id, x: now + 400 * 864e5 }));
  return `${body}.${crypto.createHmac("sha256", key(secret)).update(body).digest("base64url")}`;
}
function verify(token, secret, now = Date.now()) {
  if (typeof token !== "string" || token.length > 300 || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const a = Buffer.from(mac || ""), b = Buffer.from(crypto.createHmac("sha256", key(secret)).update(body).digest("base64url"));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return p.x > now && p.c ? p.c : null; } catch { return null; }
}
const idFor = (sessionId) => "cl_" + crypto.createHash("sha256").update(String(sessionId)).digest("hex").slice(0, 16);
const firstName = (n) => (String(n || "").trim().split(/\s+/)[0] || "there").slice(0, 30);
const monthOf = (t) => new Date(t).toISOString().slice(0, 7);

function fromSession(s, link, now = Date.now()) {
  const cd = s.customer_details || {};
  return { id: idFor(s.id), session: s.id, email: String(cd.email || "").trim().toLowerCase(), name: String(cd.name || "").slice(0, 80),
    business: String(cd.business_name || "").slice(0, 80), product: link.name, kind: link.kind, offer: offerFor(link),
    subscription: s.subscription || null, active: true, createdAt: now, brief: null, briefAt: null, grants: [] };
}

function cleanBrief(family, input) {
  const out = {}, errors = [];
  for (const k of BRIEF[family] || []) {
    const q = Q[k], v = input && input[k];
    if (q.type === "confirm") out[k] = v === true;
    else if (q.type === "multi") out[k] = (Array.isArray(v) ? v : []).filter((x) => q.options.includes(x)).slice(0, q.options.length);
    else if (q.type === "one") out[k] = q.options.includes(v) ? v : "";
    else if (q.type === "url") { const s = String(v || "").trim(); if (s) { try { const u = new URL(s); if (!/^https?:$/.test(u.protocol)) throw 0; out[k] = u.href.slice(0, 300); } catch { errors.push(`${q.label} needs to be a full link starting with https://`); } } else out[k] = ""; }
    else out[k] = String(v || "").replace(/\s+/g, " ").trim().slice(0, 300);
  }
  if (["club", "clips"].includes(family) && !out.channel) errors.push("Add your channel link so we know where to pull your streams from.");
  if (family === "club" && !out.age) errors.push("Clip Club is for 18+, or a parent or guardian has to buy it and manage it. We don't take accounts from anyone under 13.");
  if (family === "business" && !out.videos) errors.push("Add a link to your videos so we know what to cut.");
  if (["agent", "website", "business"].includes(family) && !out.business) errors.push("Add your business name.");
  return { brief: out, errors };
}

// The personal plan shown on their page and in emails, built only from what they bought and what they told us.
function plan(c) {
  const o = c.offer, b = c.brief || {}, lines = [];
  const list = (a) => (a && a.length ? a.join(", ") : "");
  if (o.family === "club") {
    lines.push(`${o.clips} clips a month, each up to ${o.maxLen} seconds`);
    lines.push(`We scan up to ${o.hours} hours of your streams a week${b.channel ? ` from ${b.channel}` : ""}`);
    if (b.content) lines.push(`Focused on ${b.content}`);
    if (b.vibe && b.vibe.length) lines.push(`Moments we hunt for: ${list(b.vibe)}`);
    if (b.captions) lines.push(b.captions === "No captions" ? "No captions, clean video" : `Captions: ${b.captions.toLowerCase()}`);
    if (b.platforms && b.platforms.length) lines.push(`Cut vertical (9:16) for ${list(b.platforms)}`);
    if (b.avoid) lines.push(`We'll skip: ${b.avoid}`);
  } else if (o.family === "clips") {
    lines.push(`Your ${c.product} order, cut by hand-checked AI`);
    if (b.content) lines.push(`From your ${b.content}`);
    if (b.vibe && b.vibe.length) lines.push(`Moments we hunt for: ${list(b.vibe)}`);
    if (b.captions) lines.push(b.captions === "No captions" ? "No captions" : `Captions: ${b.captions.toLowerCase()}`);
    if (b.platforms && b.platforms.length) lines.push(`Formatted for ${list(b.platforms)}`);
    if (b.avoid) lines.push(`We'll skip: ${b.avoid}`);
  } else if (o.family === "overlay") {
    lines.push(`A custom overlay and alerts pack${b.brandname ? ` for ${b.brandname}` : ""}`);
    if (b.theme) lines.push(`Theme: ${b.theme}`);
    if (b.colors) lines.push(`Colors: ${b.colors}`);
    if (b.overlayPlatform && b.overlayPlatform.length) lines.push(`Set up for ${list(b.overlayPlatform)} (OBS and StreamElements)`);
    if (b.examples) lines.push(`Inspired by the look you sent`);
  } else if (o.family === "agent") {
    lines.push(`An AI agent working for ${b.business || c.business || "your business"}`);
    if (b.job && b.job.length) lines.push(`Handling: ${list(b.job)}`);
    if (b.tools) lines.push(`Plugged into: ${b.tools}`);
    if (b.volume) lines.push(`Sized for: ${b.volume}`);
    if (b.platforms && b.platforms.length) lines.push(`Clips formatted for ${list(b.platforms)}`);
    if (b.approver) lines.push(`Every clip goes to ${b.approver} for approval before anything is posted`);
    if (b.win) lines.push(`First-month goal: ${b.win}`);
  } else if (o.family === "business") {
    lines.push(`${o.count} for ${b.business || c.business || "your business"}`);
    if (b.videos) lines.push(`Cut from: ${b.videos}`);
    if (b.captions) lines.push(b.captions === "No captions" ? "No captions" : `Captions: ${b.captions.toLowerCase()}`);
    if (b.platforms && b.platforms.length) lines.push(`Formatted for ${list(b.platforms)}`);
    lines.push(b.approver ? `Every clip goes to ${b.approver} for approval before anything is posted` : "Every clip comes to you for approval first");
    if (b.avoid) lines.push(`We'll skip: ${b.avoid}`);
    if (b.notes) lines.push(`Your notes: ${b.notes}`);
  } else if (o.family === "website") {
    lines.push(`A website for ${b.business || c.business || "your business"}, with hosting, updates and SSL`);
    if (b.site) lines.push(`Built from: ${b.site}`);
    if (b.notes) lines.push(`Your notes: ${b.notes}`);
  } else {
    lines.push(`${c.product}, added to your order`);
    if (b.notes) lines.push(`Your notes: ${b.notes}`);
  }
  return lines;
}

// Monthly clips for active Clip Club members: one idempotent grant per member per month.
function grantIdFor(c, now = Date.now()) { return `club:${c.id}:${monthOf(now)}`; }
function dueGrant(c, now = Date.now()) {
  if (!c || !c.active || !(c.offer.family === "club" || c.offer.monthly) || !c.offer.clips) return null;
  const id = grantIdFor(c, now);
  return (c.grants || []).includes(id) ? null : { id, clips: c.offer.clips };
}

function forClient(c) {
  return { id: c.id, firstName: firstName(c.name), business: c.business, product: c.product, family: c.offer.family, offer: c.offer,
    questions: (BRIEF[c.offer.family] || []).map((k) => ({ key: k, ...Q[k] })), brief: c.brief, briefAt: c.briefAt, plan: plan(c), active: c.active };
}

const secretOf = (env) => env.SEO_TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET;
const siteOf = (env) => (env.SITE_URL && !/netlify\.app/.test(env.SITE_URL) ? env.SITE_URL : "https://takekash.com").replace(/\/$/, "");
const pageLink = (env, c) => `${siteOf(env)}/client?t=${sign(c.id, secretOf(env))}`;

module.exports = { OFFERS, Q, BRIEF, offerFor, sign, verify, idFor, fromSession, cleanBrief, plan, dueGrant, grantIdFor, forClient, firstName, secretOf, siteOf, pageLink };
