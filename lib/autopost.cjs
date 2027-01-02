// Traffic autopilot: clips from the owner's streams become scheduled posts in TakeKash Social automatically.
// 5 posts a day per account at proven or default times (Central), every caption carries the free-clips call to action and
// the "comment CLIPS" hook. The Mac's social bridge posts them (TikTok + YouTube Shorts); the owner can edit or
// cancel any post in Admin Hub → Social before it goes out. Store "social": post:<id>, content:<contentId> -> post id.
const brand = require("./brand.cjs");
const social = require("./social.cjs");
const VE = require("./views-engine.cjs");

const SLOTS = [[9, 7], [11, 37], [17, 7], [20, 17], [22, 37]];   // Central time: morning, lunch, after school/work, prime time, late night
const HORIZON_DAYS = 6;                                // media links are valid 7 days; never schedule past that
const GAMES = [
  [/brawlhalla/i, "Brawlhalla", "#brawlhalla #brawlhallaclips #platformfighter"],
  [/\barc[ _-]?(raiders?|pvp|pve)(?![a-z])/i, "ARC Raiders", "#arcraiders #arcraidersclips #extractionshooter"],
  [/warzone|wz\b/i, "Warzone", "#warzone #callofduty #warzoneclips #cod"],
  [/apex/i, "Apex Legends", "#apexlegends #apex #apexclips"],
  [/\bnba|\b2k2\d/i, "NBA 2K27", "#nba2k27 #2k27 #2kcommunity"],
  [/mw4|modern warfare/i, "Modern Warfare 4", "#mw4 #modernwarfare4 #callofduty"],
  [/\bschedule[ _-]?(1|i)\b/i, "Schedule 1", "#schedule1 #schedule1game #xbox"],
  [/2k|nba/i, "NBA 2K27", "#nba2k27 #2k27 #2kcommunity"],
];
function game(title) { for (const [re, name, tags] of GAMES) if (re.test(title || "")) return { name, tags }; return { name: "", tags: "#gaming #twitch" }; }

// UTC time of hh:mm Central on the Central calendar day of `day` (DST-correct via Intl).
function centralAt(day, hh, mm) {
  const guess = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hh + 6, mm);
  const off = (t) => { const s = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "longOffset" }).formatToParts(new Date(t)).find((x) => x.type === "timeZoneName").value;
    const m = s.match(/GMT([+-])(\d{2}):(\d{2})/); return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : -360; };
  return new Date(guess - (off(guess) + 360) * 60e3);
}
function slots(now = new Date()) {
  const out = [];
  for (let d = 0; d <= HORIZON_DAYS; d++) {
    const day = new Date(now.getTime() + d * 864e5);
    for (const [h, m] of SLOTS) { const t = centralAt(day, h, m); if (t > new Date(now.getTime() + 20 * 60e3) && t - now < HORIZON_DAYS * 864e5) out.push(t); }
  }
  return out.sort((a, b) => a - b);
}

function caption(clip, n) {
  const g = game(clip.title);
  const hooks = ["Free clips from YOUR stream: link in bio 🔗", "Want your streams clipped like this? First 3 free, link in bio", "Clipped by our own AI. Get 3 free from your stream: link in bio"];
  const line = g.name ? `${g.name} on stream 🎮` : "Straight from the stream 🎮";
  return `${line}\n\n${hooks[n % hooks.length]}\nComment CLIPS and I'll send 3 free 👀\n\n${g.tags} #twitchclips #takekashgaming`;
}
function title(clip) { const g = game(clip.title); return `${g.name ? g.name + " " : ""}moment from the TakeKash Gaming stream #shorts`.slice(0, 100); }

// Schedule new clips into free slots across every posting account; returns { scheduled, skipped, full }.
// The views engine picks topic, hook, title, hashtags and topic-specific hours, and learns from real views.
// Accounts: store "social" key config:accounts (["takekashgaming", ...]); each account gets its own 5 slots a day.
async function accounts(store) {
  const a = await store.get("config:accounts", { type: "json" }).catch(() => null);
  const list = (Array.isArray(a) ? a : []).map((x) => String(x).replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40)).filter(Boolean);
  return list.length ? [...new Set(list.map(brand.account))] : ["takekashgaming"];
}
async function learning(store, channels) {
  const posts = social.attachStats(await social.list(store), channels || []);
  const metas = {};
  for (const { key } of (await store.list({ prefix: "meta:" })).blobs) { const v = await store.get(key, { type: "json" }); if (v) metas[key.slice(5)] = v; }
  return { posts, samples: VE.samplesFrom(posts, metas) };
}
function topicSlots(now, hours) {
  const out = [];
  for (let d = 0; d <= HORIZON_DAYS; d++) {
    const day = new Date(now.getTime() + d * 864e5);
    for (const [h, m] of hours) { const t = centralAt(day, h, m); if (t > new Date(now.getTime() + 20 * 60e3) && t - now < HORIZON_DAYS * 864e5) out.push(t); }
  }
  return out.sort((a, b) => a - b);
}
async function schedule(store, clips, now = new Date(), { channels, rand = Math.random } = {}) {
  const accts = await accounts(store);
  const { posts, samples } = await learning(store, channels);
  const taken = new Set(posts.filter((p) => ["scheduled", "due"].includes(p.status) && p.scheduledAt).map((p) => `${brand.account(p.account)}|${p.scheduledAt}`));
  const load = Object.fromEntries(accts.map((a) => [a, posts.filter((p) => brand.account(p.account) === a && ["scheduled", "due"].includes(p.status)).length]));
  const res = { scheduled: [], skipped: 0, full: 0, held: 0 };
  // Lead with the winner: clips on the best-performing topic take the earliest slots.
  const lead = VE.leader(samples).topic;
  const ordered = clips.slice(0, 60).map((c, i) => ({ c, i, w: lead && VE.topicOf(`${c.title || ""} ${c.game || ""}`) === lead ? 0 : 1 })).sort((a, b) => a.w - b.w || a.i - b.i).map((x) => x.c);
  for (const c of ordered) {
    const cid = String(c.contentId || "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 120);
    if (!cid || !/^https:\/\//.test(c.mediaUrl || "") || (await store.get(`content:${cid}`, { type: "json" }))) { res.skipped++; continue; }
    const v = VE.compose(c, samples, rand);
    if (v.review) { await store.setJSON(`review:${cid}`, { title: v.title, topic: v.topic, at: now.toISOString() }); res.held++; continue; }
    const hours = VE.hoursFor(v.topic, samples);
    let pick = null;
    for (const a of [...accts].sort((x, y) => load[x] - load[y])) {
      const t = topicSlots(now, hours).find((t) => !taken.has(`${a}|${t.toISOString()}`));
      if (t && (!pick || t < pick.t)) pick = { a, t };
    }
    if (!pick) { res.full++; continue; }
    const { post } = await social.upsert(store, { platforms: ["tiktok", "youtube"], caption: v.caption, title: v.title, mediaUrl: c.mediaUrl,
      account: pick.a, contentId: cid, scheduledAt: pick.t.toISOString(), schedule: true }, now);
    await store.setJSON(`content:${cid}`, { id: post.id, at: now.toISOString() });
    await store.setJSON(`meta:${post.id}`, { topic: v.topic, hook: v.hook, hour: Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(pick.t)), account: pick.a });
    taken.add(`${pick.a}|${pick.t.toISOString()}`); load[pick.a]++;
    res.scheduled.push({ id: post.id, at: post.scheduledAt, account: pick.a, topic: v.topic });
  }
  return res;
}
module.exports = { SLOTS, HORIZON_DAYS, game, slots, caption, title, schedule, centralAt, accounts, learning };
