// TakeKash ABM (account-based marketing): named target accounts for "TakeKash for Events & Speakers".
// Each account gets its own link (takekash.com/events?acct=<slug>): the page greets them by name and speaks to their
// segment's goals; visits and "send a talk" clicks are counted per account for the Command Center (Outreach -> Accounts).
// Tone rule for every message: agree with their goal, show the work, never argue or hard-sell.
const STAGES = ["target", "engaged", "pilot", "client", "paused"];
const SEGMENTS = {
  bureau: {
    label: "Speaker bureaus",
    headline: "Your speakers' best minutes, ready for every feed.",
    sub: "Bookers decide from video, and bureaus already ask speakers for short vertical clips. We turn each recorded keynote into 15–45 second clips with captions, so every roster profile stays current without another shoot.",
    opener: "You're right that bookers decide on the video. Your roster already has the footage. If it helps, we'll cut 3 clips from one speaker's recorded talk, free, so you can judge the result yourself.",
  },
  organizer: {
    label: "Conferences & event organizers",
    headline: "The event ends. The sessions keep working.",
    sub: "Most of an event's video views come after the live date. We turn every recorded session into short, captioned clips within days, ready for your channels, your speakers and your sponsors.",
    opener: "Agreed: the session recordings are worth more after the event than during it. If useful, send one session and we'll return 3 captioned clips, free, so your team can see the fit.",
  },
  sponsor: {
    label: "Brands that sponsor speakers",
    headline: "You paid for the stage. Keep the reach.",
    sub: "Sponsoring a speaker buys one room for one hour. Short clips from that talk keep your brand in front of the audience for months, at a fraction of a new production.",
    opener: "Makes sense to want more than one room out of a sponsorship. Send one sponsored talk and we'll return 3 brand-safe clips, free, so you can see what months of reach looks like.",
  },
  creator: {
    label: "Creators & influencers",
    headline: "Your long videos, already cut for every feed.",
    sub: "You already make the long content. We turn streams, podcasts and videos into short, captioned clips, and your partner link earns on every package your audience orders.",
    opener: "Love what you're building with the long-form. If it's useful, send one video and we'll return 3 clips free; if you like them, your own partner link is at takekash.com/partners.",
  },
};
// Seeded from public 2026 rankings (largest / most-cited speaker bureaus) and organizers named for publishing session
// content. Tier 1 = published demand for speaker clips or demo video. Contacts are added by the owner, never scraped.
const SEED = [
  ["speakers-bureau-of-canada", "Speakers Bureau of Canada", "bureau", 1, "Requires 5-10 vertical social clips (15-45 s) per speaker each year"],
  ["premiere-speakers-bureau", "Premiere Speakers Bureau", "bureau", 1, "CEO speaks publicly on demo videos and sizzle reels"],
  ["bigspeak", "BigSpeak", "bureau", 1, "Largest business speakers bureau; publishes demo-reel guidance"],
  ["washington-speakers-bureau", "Washington Speakers Bureau", "bureau", 1, "Largest corporate-speaking talent agency, 45+ years"],
  ["all-american-entertainment", "All American Entertainment", "bureau", 1, "Represented over half the Fortune 500; tens of thousands of bookings"],
  ["harry-walker-agency", "Harry Walker Agency", "bureau", 2, "Among the oldest and largest bureaus (since 1946)"],
  ["keppler-speakers", "Keppler Speakers", "bureau", 2, "Named among the largest established bureaus"],
  ["leading-authorities", "Leading Authorities", "bureau", 2, "Named among the largest established bureaus"],
  ["american-program-bureau", "American Program Bureau", "bureau", 2, "One of the world's largest speakers bureaus"],
  ["executive-speakers-bureau", "Executive Speakers Bureau", "bureau", 2, "Top-ranked bureau with a large roster"],
  ["speakers-com", "Speakers.com", "bureau", 2, "Ranked top bureau in 2026 lists"],
  ["vaynerspeakers", "VaynerSpeakers", "bureau", 2, "Social-first speaker agency"],
  ["brightsight-group", "The BrightSight Group", "bureau", 3, "Established bureau in 2026 rankings"],
  ["speakers-corner", "Speakers Corner", "bureau", 3, "Established bureau in 2026 rankings"],
  ["chatfield-group", "The Chatfield Group", "bureau", 3, "Established bureau in 2026 rankings"],
  ["brighton-speakers-bureau", "Brighton Speakers Bureau", "bureau", 3, "Established bureau in 2026 rankings"],
  ["ai4", "Ai4", "organizer", 1, "Publishes selected sessions on public platforms"],
  ["retcon", "RETCON", "organizer", 2, "Publishes selected sessions on public platforms"],
  ["techcrunch-events", "TechCrunch Events", "organizer", 2, "Large tech event organizer focused on sponsor ROI"],
  ["unt-kuehne-speaker-series", "UNT Kuehne Speaker Series", "organizer", 1, "Texas speaker series selling sponsorships (spring 2026: Bret Baier)"],
  ["tamu-fw-voices-that-innovate", "Texas A&M-Fort Worth Voices That Innovate", "organizer", 1, "New Texas four-part speaker series, presented by PNC Bank"],
  ["uah-distinguished-lecture-series", "UAH Distinguished Lecture Series", "organizer", 2, "Three events a year, funded entirely by corporate sponsors"],
  ["ncsu-human-factor-series", "NC State Human Factor Speaker Series", "organizer", 2, "Growing speaker series selling season-long presenting rights"],
  ["penn-state-forum", "Penn State Forum Speaker Series", "organizer", 3, "University speaker series modeled on the National Press Club"],
  ["forrester-b2b-summit", "Forrester B2B Summit", "organizer", 2, "Major B2B conference with sponsor case-study sessions"],
  ["saastr-annual", "SaaStr Annual", "organizer", 2, "Largest pure-play B2B SaaS conference, 10,000+ attendees"],
  ["marketingprofs-b2b-forum", "MarketingProfs B2B Forum", "organizer", 2, "Sells session recordings on demand to members"],
  ["hubspot-inbound", "HubSpot INBOUND", "organizer", 3, "Large marketing conference (Boston, Sept 2026)"],
  ["pnc-bank", "PNC Bank", "sponsor", 1, "Presenting sponsor of the Texas A&M-Fort Worth speaker series"],
  ["ryan-llc", "Ryan", "sponsor", 1, "Presenting sponsor of the UNT Kuehne Speaker Series"],
  ["redstone-federal-credit-union", "Redstone Federal Credit Union", "sponsor", 2, "Presenting sponsor of the UAH Distinguished Lecture Series"],
  ["adobe", "Adobe", "sponsor", 3, "Title sponsor of Forrester B2B Summit 2026"],
].map(([slug, name, segment, tier, why]) => ({ slug, name, segment, tier, why, stage: "target", visits: 0, ctas: 0 }));

const SLUG = /^[a-z0-9-]{2,60}$/;
const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Adds every seed account not seeded before (new research reaches live stores), never overwrites edits.
async function ensure(store) {
  const meta = (await store.get("meta:seeded", { type: "json" })) || { slugs: [] }, have = new Set(meta.slugs);
  const todo = SEED.filter((a) => !have.has(a.slug)); if (!todo.length) return false;
  for (const a of todo) if (!(await store.get(`acct:${a.slug}`, { type: "json" }))) await store.setJSON(`acct:${a.slug}`, { ...a, added: new Date().toISOString() });
  await store.setJSON("meta:seeded", { slugs: [...have, ...todo.map((a) => a.slug)] });
  return true;
}
async function list(store) {
  await ensure(store);
  const out = [];
  for (const { key } of (await store.list({ prefix: "acct:" })).blobs) { const a = await store.get(key, { type: "json" }); if (a) out.push(a); }
  return out.sort((a, b) => a.tier - b.tier || (b.visits || 0) - (a.visits || 0) || a.name.localeCompare(b.name));
}
async function get(store, slug) {
  if (!SLUG.test(String(slug || ""))) return null;
  await ensure(store);
  return store.get(`acct:${slug}`, { type: "json" });
}
function publicView(a) {                                   // what the account's own link may show (no internal notes)
  const seg = SEGMENTS[a && a.segment] || SEGMENTS.organizer;
  return a ? { name: a.name, segment: a.segment, headline: seg.headline, sub: seg.sub } : { name: null, segment: null, headline: seg.headline, sub: seg.sub };
}
async function count(store, slug, kind, now = new Date()) {
  const a = await get(store, slug); if (!a) return null;
  if (kind === "visit") a.visits = (a.visits || 0) + 1; else if (kind === "cta") a.ctas = (a.ctas || 0) + 1; else return null;
  a.lastSeen = now.toISOString();
  if (a.stage === "target") a.stage = "engaged";
  await store.setJSON(`acct:${slug}`, a);
  return a;
}
async function upsert(store, input) {
  const slug = SLUG.test(String(input.slug || "")) ? input.slug : slugify(input.name);
  if (!slug || !input.name && !(await get(store, slug))) throw new Error("name required");
  const prev = (await get(store, slug)) || { slug, visits: 0, ctas: 0, stage: "target", added: new Date().toISOString() };
  const next = { ...prev, slug,
    name: String(input.name || prev.name).slice(0, 120),
    segment: SEGMENTS[input.segment] ? input.segment : prev.segment || "organizer",
    tier: [1, 2, 3].includes(Number(input.tier)) ? Number(input.tier) : prev.tier || 2,
    stage: STAGES.includes(input.stage) ? input.stage : prev.stage,
    why: input.why !== undefined ? String(input.why).slice(0, 300) : prev.why || "",
    contact: input.contact !== undefined ? String(input.contact).slice(0, 200) : prev.contact || "",
    notes: input.notes !== undefined ? String(input.notes).slice(0, 2000) : prev.notes || "" };
  await store.setJSON(`acct:${slug}`, next);
  return next;
}
module.exports = { STAGES, SEGMENTS, SEED, ensure, list, get, publicView, count, upsert, slugify };
