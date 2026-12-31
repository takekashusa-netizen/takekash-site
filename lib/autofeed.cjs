// Auto-post everywhere: one piece of content becomes a post on every connected network, each with its own SEO words
// (lib/playbook.cjs). Sources: the clip queue, stream clips and anything on the Social calendar, blog posts,
// takekash.com/post and POST /api/autopost.
//  - Ids are fixed per network and video, so running twice never posts twice, and a post you cancel stays cancelled.
//  - 5 posting times a day per network (Central); the same clip lands on every network within about half an hour.
//  - TikTok goes through the Social calendar: the Mac bridge uploads it to the TikTok inbox.
const crypto = require("crypto");
const Q = require("./xqueue.cjs");
const PB = require("./playbook.cjs");
const social = require("./social.cjs");
const VE = require("./views-engine.cjs");
const { centralAt } = require("./autopost.cjs");

const SLOTS = [[9, 0], [12, 0], [15, 0], [18, 0], [20, 30]];
const OFFSET = { instagram: 0, youtube: 5, x: 10, facebook: 15, threads: 20, linkedin: 25 };
const TEXT_NETWORKS = ["x", "threads", "linkedin", "facebook"];   // can post without a video
const DAY = 864e5, TIKTOK_AHEAD = DAY;
const sha = (s) => crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 8);
const CLIP_URL = /^https:\/\/(?:www\.)?takekash\.com\/clips\/([^/?#]+\.mp4)$/;
const OWN_URL = /^https:\/\/(?:www\.)?takekash\.com\/shorts\/[^/?#]+\.mp4$/;
const fileKey = (url) => { const m = String(url || "").match(CLIP_URL); return m ? m[1].toLowerCase() : url ? `u-${sha(url)}` : ""; };
const idFor = (net, key) => `af-${net}-${String(key).replace(/\.mp4$/i, "").replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 36)}-${sha(key)}`;

async function connected(store, env) {
  const out = [];
  for (const pl of Object.keys(Q.PLAT)) if ((await Q.authStatus(store, env, pl)).connected) out.push(pl);
  return out;
}
// The next posting time on this network that is free, at or after `from`.
function nextFree(net, from, taken) {
  for (let d = -1; d < 400; d++) {
    const day = new Date(from + d * DAY);
    for (const [h, m] of SLOTS) { const t = centralAt(day, h, m + (OFFSET[net] || 0)).getTime(); if (t >= from && !taken.has(t)) return t; }
  }
  return from;
}
const takenBy = (items, net) => new Set(items.filter((i) => i.platform === net && ["scheduled", "posting", "posted", "off"].includes(i.status)).map((i) => Date.parse(i.at)));

// content: {key?, title, category?, video?, link?, at?, text?}
async function fanout(store, env, content, { now = new Date(), networks, items } = {}) {
  const res = { queued: [], skipped: [], held: false };
  const title = String(content.title || "").trim(), video = String(content.video || "");
  if (!title && !video) return res;
  if (VE.LEGAL_RE.test(`${title} ${content.text || ""}`)) {   // legal claims about a named person wait for the owner
    await store.setJSON(`review:${sha(content.key || video || title)}`, { title, at: now.toISOString(), why: "legal wording" });
    res.held = true; return res;
  }
  const key = content.key || fileKey(video) || sha(title);
  const all = items || await Q.list(store), rules = await PB.load(store);
  const category = PB.detect({ ...content, file: fileKey(video) });
  for (const net of networks || await connected(store, env)) {
    if (!video && !TEXT_NETWORKS.includes(net)) continue;
    const id = idFor(net, key);
    const dupe = all.some((i) => i.id === id || (video && i.platform === net && fileKey(i.mediaUrl) === fileKey(video)));
    if (dupe || PB.rules(category, net, rules).off) { res.skipped.push(net); continue; }
    const want = Math.max(now.getTime() + 5 * 60e3, content.at ? Date.parse(content.at) + (OFFSET[net] || 0) * 60e3 : 0);
    const taken = takenBy(all, net);
    // Our own series (videos in shorts/) keeps its day: when the backlog holds that minute, it goes out half an hour later.
    let own = 0; if (content.at && OWN_URL.test(video)) for (own = want; taken.has(own); own += 30 * 60e3);
    const at = own || (content.at && !taken.has(want) ? want : nextFree(net, want, taken));
    const words = video ? null : PB.compose(net, { ...content, category, key, plain: true }, rules);
    await Q.seed(store, [{ id, platform: net, at: new Date(at).toISOString(), label: title.slice(0, 80), title, category, link: content.link || "", mediaUrl: video, ...(own ? { fixed: true } : {}),
      text: video ? (content.text || title) : words.text }]);
    all.push({ id, platform: net, mediaUrl: video, at: new Date(at).toISOString(), status: "scheduled" });
    res.queued.push({ network: net, at: new Date(at).toISOString() });
  }
  return res;
}

// Run every few minutes: give every video that is queued anywhere (or on the Social calendar) its missing networks.
async function mirror(store, env, now = new Date()) {
  const nets = await connected(store, env), sum = { queued: 0, tiktok: 0 };
  const items = await Q.list(store), calendar = await social.list(store);
  const videos = new Map();
  const note = (url, title, category, at, extra = {}) => {
    const k = fileKey(url); if (!k || !/^https:\/\//.test(url)) return;
    const v = videos.get(k) || { video: url, title: "", category: "", at: null, ...extra };
    v.title ||= title; v.category ||= category;
    const t = Date.parse(at); if (t > now.getTime() && (!v.at || t < Date.parse(v.at))) v.at = new Date(t).toISOString();
    videos.set(k, v);
  };
  for (const i of items) if (i.mediaUrl && ["scheduled", "posted", "off"].includes(i.status)) note(i.mediaUrl, i.title || i.label, i.category, i.at);
  // Calendar videos (stream clips and anything added in Admin Hub) that are still ahead of us.
  for (const p of calendar) if (p.mediaUrl && p.status === "scheduled" && !String(p.contentId || "").startsWith("af-tt-") && Date.parse(p.scheduledAt) > now.getTime())
    note(p.mediaUrl, p.title, "", p.scheduledAt, { calendar: p.id });

  for (const v of videos.values()) {
    const r = await fanout(store, env, v, { now, networks: nets, items });
    sum.queued += r.queued.length;
  }
  // YouTube now goes through this queue, so the Mac bridge must not upload the same calendar clip a second time.
  const queued = nets.includes("youtube") ? await Q.list(store) : [];
  if (nets.includes("youtube")) for (const p of calendar) {
    if (p.status !== "scheduled" || !p.platforms.includes("youtube") || !p.mediaUrl || (p.results || {}).youtube || Date.parse(p.scheduledAt) <= now.getTime()) continue;
    if (!queued.some((i) => i.platform === "youtube" && fileKey(i.mediaUrl) === fileKey(p.mediaUrl))) continue;
    const rest = p.platforms.filter((k) => k !== "youtube");
    p.platforms = rest.length ? rest : ["tiktok"]; await store.setJSON(`post:${p.id}`, p);
  }
  // TikTok: one calendar entry per queued video, only a day ahead (TikTok holds about 5 unposted inbox drafts).
  const rules = await PB.load(store);
  const have = new Set(calendar.filter((p) => p.platforms.includes("tiktok") && p.mediaUrl).map((p) => fileKey(p.mediaUrl)));
  for (const [k, v] of videos) {
    if (v.calendar || have.has(k) || !v.at || Date.parse(v.at) - now.getTime() > TIKTOK_AHEAD || VE.LEGAL_RE.test(v.title)) continue;
    const words = PB.compose("tiktok", { key: k, title: v.title, category: v.category, file: k }, rules); if (words.off) continue;
    const contentId = `af-tt-${sha(k)}`;
    if (await store.get(`content:${contentId}`, { type: "json" })) continue;
    const { post } = await social.upsert(store, { platforms: ["tiktok"], caption: words.text, title: words.title, mediaUrl: v.video, contentId, scheduledAt: v.at, schedule: true, quiet: true }, now);
    await store.setJSON(`content:${contentId}`, { id: post.id, at: now.toISOString() });
    have.add(k); sum.tiktok++;
  }
  return sum;
}
module.exports = { SLOTS, OFFSET, fanout, mirror, connected, nextFree, fileKey, idFor };
