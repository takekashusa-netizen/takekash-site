// TakeKash SEO playbook: one piece of content in, a different title, caption and tags for each network AND category.
// Each network searches differently, so each gets its own shape:
//   YouTube   searchable title (<=100) + description with keywords, link and 3 hashtags, plus up to 500 characters of tags
//   Instagram keyword first line (Instagram searches captions), question, 5 hashtags at most
//   TikTok    one search phrase line, question, 5 hashtags, no link
//   Facebook  headline, question, link, 3 hashtags
//   X         short, 2 hashtags, NO link (X charges far more for a post with a link)
//   Threads   conversation starter, 1 topic tag
//   LinkedIn  plain headline, link, 3 hashtags
// The owner edits the rules at takekash.com/post (stored as "playbook" in the social store); edits apply to every
// post that has not gone out yet, because captions are written at the moment of sending.
const VE = require("./views-engine.cjs");
const SEO = require("./seo/engine.cjs");

const NETWORKS = ["youtube", "instagram", "tiktok", "facebook", "x", "threads", "linkedin"];
const SITE = "https://takekash.com";

const BASE = {
  interview: { label: "Street interviews", phrase: "Street Interview", brand: "takekash",
    tags: ["streetinterview", "hiphop", "realtalk", "interview", "podcastclips"], keywords: ["street interview", "hip hop interview", "real talk", "interview clips", "hip hop culture"],
    questions: ["Who you got on this one?", "Was he right or wrong?", "Agree or disagree?", "What would you have said?"], cta: "Follow for more of this series." },
  warzone: { label: "Warzone", phrase: "Warzone Clip", brand: "takekashgaming",
    tags: ["warzone", "callofduty", "warzoneclips", "wzclips", "gaming"], keywords: ["warzone", "warzone clips", "call of duty", "warzone highlights", "resurgence", "battle royale"],
    questions: ["Would you have survived that?", "Rate this play 1-10.", "What would you have done?"], cta: "Follow for daily Warzone clips." },
  mw4: { label: "Modern Warfare 4", phrase: "MW4 Gameplay", brand: "takekashgaming",
    tags: ["mw4", "callofduty", "modernwarfare4", "mw4clips", "gaming"], keywords: ["mw4", "modern warfare 4", "mw4 gameplay", "call of duty", "mw4 multiplayer"],
    questions: ["Rate this 1-10.", "Best MW4 play today?", "Would you have hit that?"], cta: "Follow for daily MW4 clips." },
  apex: { label: "Apex Legends", phrase: "Apex Legends Clip", brand: "takekashgaming",
    tags: ["apexlegends", "apex", "apexclips", "apexmoments", "gaming"], keywords: ["apex legends", "apex clips", "apex ranked", "apex highlights", "battle royale"],
    questions: ["Was that fair?", "Who's your main?", "Rate this fight 1-10."], cta: "Follow for daily Apex clips." },
  nba2k: { label: "NBA 2K27", phrase: "NBA 2K27 Highlight", brand: "takekashgaming",
    tags: ["nba2k27", "2k27", "2kcommunity", "nba2k", "2kclips"], keywords: ["nba 2k27", "2k27", "2k highlights", "2k park", "basketball game"],
    questions: ["Rate that bucket 1-10.", "Could you guard that?", "What's your 2K27 build?"], cta: "Follow for daily 2K27 highlights." },
  arcraiders: { label: "ARC Raiders", phrase: "ARC Raiders Gameplay", brand: "takekashgaming",
    tags: ["arcraiders", "arcraidersclips", "arcraidersgameplay", "extractionshooter", "gaming"], keywords: ["arc raiders", "arc raiders gameplay", "arc raiders pvp", "arc raiders clips", "extraction shooter"],
    questions: ["Would you have extracted?", "Shoot or talk it out?", "Fight or run?", "Rate this raid 1-10."], cta: "Follow for more ARC Raiders raids." },
  brawlhalla: { label: "Brawlhalla", phrase: "Brawlhalla Gameplay", brand: "takekashgaming",
    tags: ["brawlhalla", "brawlhallaclips", "brawlhallagameplay", "platformfighter", "gaming"], keywords: ["brawlhalla", "brawlhalla gameplay", "brawlhalla clips", "platform fighter"],
    questions: ["Who is your main?", "Clean or lucky?", "Rate this 1-10."], cta: "Follow for more Brawlhalla clips." },
  gta: { label: "GTA", phrase: "GTA Moment", brand: "takekashgaming",
    tags: ["gta", "gta6", "gtaonline", "gtaclips", "gaming"], keywords: ["gta", "gta online", "gta 6", "grand theft auto", "gta clips"],
    questions: ["Only in GTA, right?", "Rate the chaos 1-10.", "What's the wildest thing you've seen in GTA?"], cta: "Follow for more GTA clips." },
  schedule1: { label: "Schedule 1", phrase: "Schedule 1 Gameplay", brand: "takekashgaming",
    tags: ["schedule1", "schedule1game", "schedule1gameplay", "xbox", "gaming"], keywords: ["schedule 1", "schedule 1 gameplay", "schedule 1 xbox", "schedule 1 tips", "schedule 1 walkthrough", "schedule i game"],
    questions: ["What would you have done?", "How far are you in Schedule 1?", "Who's your worst customer in this game?", "Was that smart or lucky?"], cta: "Follow for the whole story, day one to the top." },
  gaming: { label: "Gaming", phrase: "Stream Highlight", brand: "takekashgaming",
    tags: ["gaming", "twitchclips", "gamingclips", "streamer", "clips"], keywords: ["gaming clips", "stream highlights", "twitch clips", "gaming", "takekash gaming"],
    questions: ["Rate this play 1-10.", "Did you see that coming?", "What would you have done?"], cta: "Follow for daily stream highlights." },
};
// The other categories reuse the SEO Studio word lists, so the two never drift apart.
for (const [k, c] of Object.entries(SEO.CATS)) if (!BASE[k]) BASE[k] = { label: c.label, phrase: c.label.split(" & ")[0], brand: "takekash",
  tags: c.hash.slice(0, 5), keywords: c.broad.slice(0, 6), questions: ["What do you think?", "Agree or disagree?"], cta: c.cta };

const CATEGORIES = Object.keys(BASE);
const clean = (s, n = 5000) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);
const slug = (t) => String(t || "").toLowerCase().replace(/^#+/, "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 40);
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
const pick = (list, seed) => (list && list.length ? list[seed % list.length] : "");

// Which category a clip belongs to. An explicit choice wins; "Part 1" style series from interviews are interviews.
function detect(content = {}) {
  if (content.category && BASE[content.category]) return content.category;
  const t = `${content.title || ""} ${content.text || ""} ${content.file || ""}`;
  if (/interview|street ?talk|real talk from the streets|called me out/i.test(t)) return "interview";
  const topic = VE.topicOf(t);
  if (["schedule1", "arcraiders", "brawlhalla", "warzone", "mw4", "apex", "nba2k", "gta", "podcast"].includes(topic)) return topic;
  let best = "gaming", score = 0;
  for (const [k, c] of Object.entries(SEO.CATS)) {
    if (k === "creator" || k === "gaming") continue;
    const n = (t.toLowerCase().match(new RegExp(`\\b(${c.kw})\\b`, "g")) || []).length;
    if (n > score && n > 1) { best = k; score = n; }
  }
  return best;
}

// Owner overrides, most general first: "*" -> "*.network" -> "category" -> "category.network".
// The YouTube channel is gaming only (owner, Jan 1 2027): every other category is off there and posts to the other networks.
// Our own gameplay goes public at its planned time; a gaming clip we cannot name uploads private for the owner.
const OWN_PLAY = new Set(["schedule1", "arcraiders", "brawlhalla", "warzone", "mw4", "apex", "nba2k"]);
const GAMES = new Set([...OWN_PLAY, "gta", "gaming"]);
function rules(category, network, overrides = {}) {
  const base = BASE[category] || BASE.gaming;
  const out = { ...base, hashtags: base.tags, link: SITE, off: network === "youtube" && !GAMES.has(category), privacy: network === "youtube" && !OWN_PLAY.has(category) ? "private" : "public" };
  for (const key of ["*", `*.${network}`, category, `${category}.${network}`]) {
    const o = overrides[key]; if (!o) continue;
    if (o.hashtags?.length) out.hashtags = o.hashtags;
    if (o.keywords?.length) out.keywords = o.keywords;
    if (o.cta != null && o.cta !== "") out.cta = o.cta;
    if (o.link != null) out.link = o.link;
    if (o.phrase) out.phrase = o.phrase;
    if (o.off != null) out.off = !!o.off;
    if (o.privacy) out.privacy = o.privacy;
  }
  return out;
}

// Keep only what an editor may store.
function cleanOverrides(raw) {
  const out = {};
  for (const [key, v] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
    const [cat, net] = key.split(".");
    if ((cat !== "*" && !BASE[cat]) || (net && !NETWORKS.includes(net)) || !v || typeof v !== "object") continue;
    const o = {};
    const words = (a, n) => (Array.isArray(a) ? a : String(a || "").split(/[,\n]/)).map((x) => clean(x, 60)).filter(Boolean).slice(0, n);
    if (v.hashtags != null) { const h = words(Array.isArray(v.hashtags) ? v.hashtags : String(v.hashtags).split(/[\s,]+/), 30).map(slug).filter(Boolean); if (h.length) o.hashtags = h; }
    if (v.keywords != null) { const k = words(v.keywords, 30); if (k.length) o.keywords = k; }
    if (v.cta != null && clean(v.cta, 200)) o.cta = clean(v.cta, 200);
    if (v.phrase != null && clean(v.phrase, 60)) o.phrase = clean(v.phrase, 60);
    if (v.link != null) { const l = clean(v.link, 200); if (l === "" || /^https:\/\/[^\s]+$/.test(l)) o.link = l; }
    if (v.off != null) o.off = !!v.off && v.off !== "false";
    if (["public", "private", "unlisted"].includes(v.privacy)) o.privacy = v.privacy;
    if (Object.keys(o).length) out[key] = o;
  }
  return out;
}

// The words of the clip itself: drop file endings, window numbers, old hashtags and "#shorts".
function coreTitle(content, category) {
  let t = clean(content.title, 200).split("\n")[0].replace(/#\S+/g, "").replace(/\.(final\.)?mp4$/i, "").replace(/\s+/g, " ").trim();
  if (!t || /_window\d|^window\d|^[\w-]*__/.test(t)) t = `${(BASE[category] || BASE.gaming).phrase} ${/(\d+)\D*$/.test(t) ? "#" + Number(t.match(/(\d+)\D*$/)[1]) : ""}`.trim();
  return t;
}
const cut = (s, max) => (s.length <= max ? s : s.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[\s,:;|-]+$/, "") + "…");
const tagLine = (r, n) => [...new Set([...r.hashtags.map(slug), slug(r.brand)].filter(Boolean))].slice(0, n).map((t) => "#" + t).join(" ");
// Hashtags with the brand tag guaranteed a place when there is room for two or more.
function hashtags(r, n) {
  const own = [...new Set(r.hashtags.map(slug).filter(Boolean))], brand = slug(r.brand);
  const list = n > 2 && brand && !own.slice(0, n).includes(brand) ? [...own.slice(0, n - 1), brand] : own.slice(0, n);
  return list.map((t) => "#" + t).join(" ");
}
const join = (...parts) => parts.filter((p) => p !== "" && p != null).join("\n\n");

// -> { title, text, tags, privacy, category, off }
function compose(network, content = {}, overrides = {}) {
  const category = detect(content), r = rules(category, network, overrides);
  const core = coreTitle(content, category), seed = hash(`${content.key || core}|${network}`);
  const question = pick(r.questions, seed), link = content.link || r.link;
  const has = core.toLowerCase().includes(r.phrase.toLowerCase());
  const headline = has ? core : `${core} | ${r.phrase}`;
  const out = { category, network, off: r.off, privacy: r.privacy, title: cut(headline, 100), text: "", tags: [] };
  if (content.plain) {   // a text post (an announcement, not a clip): the owner's words, the link and the tags
    const max = { x: 280, threads: 480, linkedin: 3000 }[network] || 5000;
    const tail = [content.link || (network === "x" ? "" : r.link), hashtags(r, network === "threads" ? 1 : network === "x" ? 2 : 3)].filter(Boolean).join("\n");
    const body = [core, content.text && content.text !== content.title ? content.text : ""].filter(Boolean).join("\n\n");
    out.title = cut(core, 100); out.text = join(cut(body, Math.max(40, max - tail.length - 6)), tail);
    return out;
  }
  if (network === "youtube") {
    const short = " #Shorts";
    out.title = (headline.length + short.length <= 100 ? headline : cut(core, 100 - short.length)) + short;
    out.text = join(headline, `${question}\n${r.cta}`, link, `More ${r.keywords.slice(0, 3).join(", ")} from TakeKash.`, hashtags(r, 3) + " #Shorts");
    out.tags = SEO.packYouTubeTags([...new Set([core.slice(0, 80), ...r.keywords, ...r.hashtags, r.brand, "shorts"].map((x) => String(x).replace(/[<>,]/g, "").trim()).filter(Boolean))], 480).tags;
  } else if (network === "instagram") {
    out.text = join(headline, question, r.cta, hashtags(r, 5));
  } else if (network === "tiktok") {
    out.text = join(`${headline}. ${question}`, hashtags(r, 5));
  } else if (network === "facebook") {
    out.title = cut(headline, 200);
    out.text = join(headline, `${question}\n${r.cta}`, link, hashtags(r, 3));
  } else if (network === "x") {
    const tags = hashtags(r, 2), room = 280 - tags.length - question.length - 6;
    out.text = join(cut(headline, Math.max(40, room)), `${question} ${tags}`);
  } else if (network === "threads") {
    out.text = cut(join(headline, question, "#" + slug(r.hashtags[0] || r.brand)), 480);
  } else if (network === "linkedin") {
    out.text = join(headline, r.cta, link, hashtags(r, 3));
  } else out.text = join(headline, tagLine(r, 3));
  return out;
}

const load = async (store) => (await store.get("playbook", { type: "json" })) || {};
async function save(store, raw) { const v = cleanOverrides(raw); await store.setJSON("playbook", v); return v; }

module.exports = { NETWORKS, CATEGORIES, BASE, detect, rules, compose, coreTitle, cleanOverrides, load, save };
