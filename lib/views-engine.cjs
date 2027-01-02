// Views engine: picks the topic, hook, title, hashtags, account and post time for every clip, then learns from
// real views which choices win. Built to push the average post toward 25K views by doing what short-form
// algorithms reward: a strong first line (hook), a searchable title, a tight hashtag mix (broad + mid + niche),
// posting when the topic's audience is online, more accounts posting daily, and doubling down on what works.
//
// Learning loop: every scheduled post gets meta:<postId> {topic, hook, hour, account}. Views come back from the
// free YouTube analytics snapshots (social.attachStats) and from the posting bridge (post.stats.<platform>Views).
// choose() is epsilon-greedy: 80% of the time it uses the best-performing option (needs 3+ samples), 20% it tries
// another so new ideas still get tested. Nothing here posts by itself; it only fills the schedule.

// Topic profiles. Hooks are first lines (what stops the scroll); {g} = topic name. Tags: 1 broad, 2 mid, 2 niche.
const TOPICS = {
  warzone: { re: /warzone|wz\b|resurgence|verdansk|urzikstan/i, name: "Warzone",
    hooks: ["This {g} lobby didn't see it coming 😳", "How I won this {g} fight 1v3", "Wait for the end… 💀", "{g} players will feel this one", "The cleanest {g} play you'll see today"],
    title: "{g} {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#warzone", "#callofduty"], ["#warzoneclips", "#wzclips", "#resurgence"]], hours: [[12, 7], [17, 37], [21, 7], [9, 7], [23, 7]] },
  mw4: { re: /mw4|modern warfare/i, name: "MW4",
    hooks: ["MW4 is different when this happens 😳", "This MW4 play is illegal 💀", "Wait for it… MW4 edition", "Rate this MW4 clutch 1–10"],
    title: "Modern Warfare 4 {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#mw4", "#callofduty"], ["#modernwarfare4", "#mw4clips", "#codclips"]], hours: [[12, 7], [17, 37], [21, 7], [9, 7], [23, 7]] },
  apex: { re: /apex/i, name: "Apex",
    hooks: ["This Apex third party went wrong 😳", "Apex players: was this fair? 💀", "Wait for the end… Apex edition", "The Apex clutch nobody expected"],
    title: "Apex Legends {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#apexlegends", "#apex"], ["#apexclips", "#apexlegendsclips", "#apexmoments"]], hours: [[13, 7], [18, 7], [21, 37], [9, 37], [23, 37]] },
  nba2k: { re: /2k|nba/i, name: "NBA 2K27",
    hooks: ["Is this the best 2K27 move right now? 🏀", "2K27 players hate this one trick", "This 2K27 game ended crazy 😳", "Rate this 2K27 play 1–10"],
    title: "NBA 2K27 {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#nba2k27", "#2k27"], ["#2kcommunity", "#nba2k", "#2kclips"]], hours: [[15, 7], [19, 7], [22, 7], [11, 7], [23, 37]] },
  gta: { re: /gta|grand theft/i, name: "GTA",
    hooks: ["GTA chaos you didn't ask for 😂", "Only in GTA… 💀", "This GTA moment went too far", "Wait for it… GTA edition"],
    title: "GTA {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#gta", "#gta6"], ["#gtaclips", "#gtaonline", "#gtafunny"]], hours: [[14, 7], [19, 37], [22, 7], [10, 7], [23, 37]] },
  schedule1: { re: /\bschedule[ _-]?(1|i)\b/i, name: "Schedule 1",
    hooks: ["I had one job in {g} 😳", "{g} got out of hand fast 💀", "Watch what this customer does", "Day one in {g} went left"],
    title: "Schedule 1 {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#schedule1", "#xbox"], ["#schedule1game", "#schedule1gameplay", "#schedule1clips"]], hours: [[12, 7], [18, 7], [21, 7], [9, 7], [15, 7]] },
  arcraiders: { re: /\barc[ _-]?(raiders?|pvp|pve)(?![a-z])/i, name: "ARC Raiders",
    hooks: ["This {g} raid went left fast 😳", "I almost made it out… {g} edition", "He thought he had me 💀", "Wait for the extraction"],
    title: "ARC Raiders {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#arcraiders", "#extractionshooter"], ["#arcraidersclips", "#arcraidersgameplay", "#arcraiderspvp"]], hours: [[12, 7], [17, 37], [21, 7], [9, 7], [23, 7]] },
  brawlhalla: { re: /brawlhalla/i, name: "Brawlhalla",
    hooks: ["He never touched the ground 😳", "{g} got heated fast", "Wait for the last hit 💀", "Rate this {g} finish 1–10"],
    title: "Brawlhalla {kind} | TakeKash Gaming #shorts", tags: [["#gaming"], ["#brawlhalla", "#platformfighter"], ["#brawlhallaclips", "#brawlhallagameplay"]], hours: [[12, 7], [17, 37], [21, 7], [9, 7], [23, 7]] },
  podcast: { re: /podcast|interview|episode|ep\.?\s?\d|news/i, name: "Podcast",
    hooks: ["He really said this on camera 😳", "This take is going to start arguments", "Nobody talks about this enough", "Listen to the end…"],
    title: "{kind} | Podcast clip #shorts", tags: [["#podcast"], ["#podcastclips", "#interview"], ["#viral", "#storytime", "#realtalk"]], hours: [[7, 37], [12, 7], [20, 7], [17, 37], [22, 7]] },
  industry: { re: /take-two|rockstar games|piracy|game dev|game industry|gaming industry|publisher|acquisition|shareholder|stock (price|market|shares?)|netflix games|\bai (in|cuts|ads)\b/i, name: "Gaming industry", brandTag: false,
    hooks: ["The game business just changed, here's why 📉", "Game devs won't like this take 🎮", "Wait for the stock reaction… 📉", "Why big game launches keep slipping 🤔", "This industry number is wild 😳"],
    title: "{kind} | Gaming business #shorts", tags: [["#gaming"], ["#gamingnews", "#gameindustry"], ["#videogames", "#gamingbusiness"]], hours: [[12, 7], [18, 7], [21, 7], [8, 7], [15, 7]] },
  commentary: { re: /\b(hip.?hop|rapper|lil durk|young thug|boosie|rick ross|lefty|big mike|suge|debate|outrage)\b/i, name: "Culture", brandTag: false,
    hooks: ["He really said this on camera 😳", "This take is going to start arguments", "Did they go too far? Watch to the end 💀", "Nobody agrees on this one 👀"],
    title: "{kind} | Culture commentary #shorts", tags: [["#commentary"], ["#hiphop", "#culture"], ["#realtalk", "#debate"]], hours: [[13, 7], [19, 37], [21, 37], [9, 7], [16, 7]] },
  default: { re: /.*/, name: "Gaming",
    hooks: ["Wait for the end… 💀", "Nobody expected this 😳", "Rate this play 1–10", "This is why I stream"],
    title: "{kind} from the TakeKash Gaming stream #shorts", tags: [["#gaming"], ["#twitch", "#twitchclips"], ["#gamingclips", "#streamer", "#clips"]], hours: [[11, 37], [17, 7], [20, 17], [9, 7], [22, 37]] },
};
// Gaming profiles win over culture commentary, so a Warzone clip with a culture word still posts as Warzone.
// One stream can hold several games under one "Schedule 1" title, so a game named in the clip beats the stream's title.
const ORDER = ["industry", "arcraiders", "brawlhalla", "warzone", "mw4", "apex", "schedule1", "nba2k", "gta", "commentary", "podcast"];
// Clips whose title names someone's legal trouble are held for owner review and never auto-scheduled.
const LEGAL_RE = /\b(charged with|charges against|allegations?|accused|accusations?|lawsuit|sued|indicted|indictment|convicted|assault and battery|retrial)\b/i;
const KINDS = [[/clutch|1v[2-4]|win/i, "clutch"], [/fail|funny|lol|rage/i, "funny moment"], [/snipe|sniper|headshot/i, "sniper shot"], [/.*/, "highlight"]];
const CTA = "Want your streams clipped like this? 3 free, link in bio 🔗\nComment CLIPS 👀";
const EXPLORE = 0.2, MIN_SAMPLES = 3, POSTS_PER_DAY = 5;   // 5 posts a day per account, each at a proven or default hour

function topicOf(text) { if (/\bnba|\b2k2\d/i.test(text || "") && !TOPICS.industry.re.test(text)) return "nba2k"; for (const k of ORDER) if (TOPICS[k].re.test(text || "")) return k; return "default"; }
function kindOf(text) { for (const [re, k] of KINDS) if (re.test(text || "")) return k; return "highlight"; }
const fill = (s, t) => s.replace(/\{g\}/g, TOPICS[t].name);

// Average views per option from learned samples. samples: [{topic, hook, hour, account, views}]
function scores(samples, key, filter = () => true) {
  const agg = {};
  for (const s of samples) if (filter(s) && Number.isFinite(s.views)) { const k = String(s[key]); (agg[k] ||= { n: 0, sum: 0 }); agg[k].n++; agg[k].sum += s.views; }
  for (const k in agg) agg[k].avg = agg[k].sum / agg[k].n;
  return agg;
}
// Epsilon-greedy pick of an index in [0, n): best proven option, or explore. rand is injectable for tests.
function choose(n, agg, rand = Math.random) {
  const proven = Object.entries(agg).filter(([k, v]) => v.n >= MIN_SAMPLES && Number(k) < n).sort((a, b) => b[1].avg - a[1].avg);
  if (proven.length && rand() >= EXPLORE) return Number(proven[0][0]);
  const untried = [...Array(n).keys()].filter((i) => !agg[i] || agg[i].n < MIN_SAMPLES);
  const pool = untried.length ? untried : [...Array(n).keys()];
  return pool[Math.floor(rand() * pool.length) % pool.length];
}

// Build the post copy for one clip.
function compose(clip, samples = [], rand = Math.random) {
  const text = `${clip.title || ""} ${clip.game || ""}`;
  const t = topicOf(text), P = TOPICS[t];
  const hook = choose(P.hooks.length, scores(samples, "hook", (s) => s.topic === t), rand);
  const tags = [...P.tags[0], ...P.tags[1], ...P.tags[2].slice(0, 2), ...(P.brandTag === false ? [] : ["#takekashgaming"])];
  const caption = `${fill(P.hooks[hook], t)}\n\n${CTA}\n\n${tags.join(" ")}`;
  const title = fill(P.title, t).replace("{kind}", kindOf(text)).replace(/\s+/g, " ").trim().slice(0, 100);
  return { topic: t, hook, caption, title, review: LEGAL_RE.test(text) };
}

// Best hours for a topic: learned hours with 3+ samples first, then the profile's defaults (5 a day).
function hoursFor(topic, samples) {
  const agg = scores(samples, "hour", (s) => s.topic === topic);
  const learned = Object.entries(agg).filter(([, v]) => v.n >= MIN_SAMPLES).sort((a, b) => b[1].avg - a[1].avg).map(([h]) => Number(h));
  const def = TOPICS[topic].hours;
  const out = [];
  for (const h of learned) { const d = def.find(([dh]) => dh === h); out.push(d || [h, 7]); }
  for (const d of def) if (!out.some(([h]) => h === d[0])) out.push(d);
  return out.slice(0, POSTS_PER_DAY);
}

// Turn posts (with stats + meta) into learning samples.
function samplesFrom(posts, metas) {
  const out = [];
  for (const p of posts) {
    const m = metas[p.id]; if (!m) continue;
    const st = p.stats || {};
    const v = Math.max(0, ...["youtubeViews", "tiktokViews", "instagramViews"].map((k) => Number(st[k]) || 0));
    // Zero-view and not-yet-measured posts are skipped: an unsynced source reads as 0, which is not a real result.
    if (p.status === "posted" && v > 0) out.push({ ...m, views: v });
  }
  return out;
}
// The best-performing topic (highest average views, proven topics first) and the single top post:
// new clips on the leading topic go out first, and the top post's hook/hour/topic are reported as the template to copy.
function leader(samples) {
  const agg = scores(samples, "topic"), all = Object.entries(agg).sort((a, b) => (b[1].n >= MIN_SAMPLES) - (a[1].n >= MIN_SAMPLES) || b[1].avg - a[1].avg);
  const top = samples.reduce((b, s) => (!b || s.views > b.views ? s : b), null);
  return { topic: all.length ? all[0][0] : null, top: top && TOPICS[top.topic] ? { topic: top.topic, hook: fill(TOPICS[top.topic].hooks[top.hook] || "", top.topic), hour: top.hour, views: top.views, tags: [...TOPICS[top.topic].tags.flat()] } : null };
}
function summary(samples) {
  const avg = samples.length ? Math.round(samples.reduce((a, s) => a + s.views, 0) / samples.length) : 0;
  const byTopic = scores(samples, "topic"), byAccount = scores(samples, "account");
  return { posts: samples.length, avgViews: avg, goal: 25000, onTrack: avg >= 25000,
    topics: Object.fromEntries(Object.entries(byTopic).map(([k, v]) => [k, Math.round(v.avg)])),
    accounts: Object.fromEntries(Object.entries(byAccount).map(([k, v]) => [k, Math.round(v.avg)])), leader: leader(samples) };
}
module.exports = { TOPICS, CTA, EXPLORE, MIN_SAMPLES, POSTS_PER_DAY, leader, LEGAL_RE, topicOf, kindOf, scores, choose, compose, hoursFor, samplesFrom, summary };
