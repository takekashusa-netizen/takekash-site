// Traffic autopilot: clips from the owner's streams become scheduled posts in TakeKash Social automatically.
// 3 posts a day at good evening/lunch times (Central), every caption carries the free-clips call to action and
// the "comment CLIPS" hook. The Mac's social bridge posts them (TikTok + YouTube Shorts); the owner can edit or
// cancel any post in Admin Hub → Social before it goes out. Store "social": post:<id>, content:<contentId> -> post id.
const social = require("./social.cjs");

const SLOTS = [[11, 37], [17, 7], [20, 17]];          // Central time: lunch, after school/work, prime time
const HORIZON_DAYS = 6;                                // media links are valid 7 days; never schedule past that
const GAMES = [
  [/warzone|wz\b/i, "Warzone", "#warzone #callofduty #warzoneclips #cod"],
  [/apex/i, "Apex Legends", "#apexlegends #apex #apexclips"],
  [/2k|nba/i, "NBA 2K27", "#nba2k27 #2k27 #2kcommunity"],
  [/mw4|modern warfare/i, "Modern Warfare 4", "#mw4 #modernwarfare4 #callofduty"],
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
  return `${line}\n\n${hooks[n % hooks.length]}\nComment CLIPS and I'll send 3 free 👀\n\n${g.tags} #twitchclips #gtaxzombies`;
}
function title(clip) { const g = game(clip.title); return `${g.name ? g.name + " " : ""}moment from the GtaxZombies stream #shorts`.slice(0, 100); }

// Schedule new clips into free slots; returns { scheduled, skipped, full }.
async function schedule(store, clips, now = new Date()) {
  const taken = new Set((await social.list(store)).filter((p) => ["scheduled", "due"].includes(p.status) && p.scheduledAt).map((p) => p.scheduledAt));
  const free = slots(now).filter((t) => !taken.has(t.toISOString()));
  const res = { scheduled: [], skipped: 0, full: 0 };
  let i = 0;
  for (const c of clips.slice(0, 60)) {
    const cid = String(c.contentId || "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 120);
    if (!cid || !/^https:\/\//.test(c.mediaUrl || "") || (await store.get(`content:${cid}`, { type: "json" }))) { res.skipped++; continue; }
    const at = free[i]; if (!at) { res.full++; continue; }
    const { post } = await social.upsert(store, { platforms: ["tiktok", "youtube"], caption: caption(c, i), title: title(c), mediaUrl: c.mediaUrl,
      account: "gtaxzombies", contentId: cid, scheduledAt: at.toISOString(), schedule: true }, now);
    await store.setJSON(`content:${cid}`, { id: post.id, at: now.toISOString() });
    res.scheduled.push({ id: post.id, at: post.scheduledAt }); i++;
  }
  return res;
}
module.exports = { SLOTS, HORIZON_DAYS, game, slots, caption, title, schedule, centralAt };
