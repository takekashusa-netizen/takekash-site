// KashTown: a living neighborhood where every Kash Bot is a resident. Pure and deterministic: the same bots at the same minute make the same town.
// A bot's real state drives its life: working = on the clock at its job, blocked = waiting at the Garage, offline = lights off at home,
// done = treating itself at the Diner, idle = living the day's routine on the real Central clock (sleep, breakfast, work, lunch, errands, park, porch).
const TZ = "America/Los_Angeles"; // KashTown sits in Rancho Cucamonga, CA
const MAP = { w: 120, h: 92 };
const PLACES = [
  { id: "workshop", name: "The Workshop", x: 52, y: 22, blurb: "Builders and runners keep the lights on here." },
  { id: "townhall", name: "Town Hall", x: 68, y: 22, blurb: "Monday 9 AM town meeting. The owner's office is upstairs." },
  { id: "diner", name: "Gold Diner", x: 52, y: 33, blurb: "Breakfast, lunch and good news." },
  { id: "store", name: "Corner Store", x: 68, y: 33, blurb: "Everybody stops by after work." },
  { id: "garage", name: "The Garage", x: 52, y: 48, blurb: "Where blocked bots wait on a fix." },
  { id: "post", name: "Post Office", x: 68, y: 48, blurb: "Every post goes out from here." },
  { id: "library", name: "Library", x: 52, y: 60, blurb: "Reports, research and quiet." },
  { id: "park", name: "Black Oak Park", x: 68, y: 61, blurb: "Evening strolls and the Saturday block party." },
  { id: "studio", name: "Clip Studio", x: 52, y: 74, blurb: "Scanning, cutting and reviewing clips." },
  { id: "newsroom", name: "The Newsroom", x: 68, y: 74, blurb: "Blog posts and announcements." },
];
const PLACE = Object.fromEntries(PLACES.map((p) => [p.id, p]));
const LOT_X = [6, 18, 30, 42, 78, 90, 102, 114], LOT_Y = [16, 30, 50, 64, 78];
const STREETS = ["Obsidian Court", "Gold Avenue", "Gold Avenue", "Onyx Street", "Kash Street"];
const LOTS = []; LOT_Y.forEach((y, r) => LOT_X.forEach((x, c) => LOTS.push({ n: LOTS.length + 1, x, y, address: `${(c + 1) * 10 + r} ${STREETS[r]}` })));
const NAMES = ["Marcus", "Dre", "Tasha", "Jamal", "Keisha", "Andre", "Imani", "Terrence", "Monique", "Darius", "Aaliyah", "Malik", "Nia", "Isaiah", "Jasmine", "Cedric", "Brianna", "Reggie", "Simone", "Tyrone",
  "Latoya", "Xavier", "Ebony", "Calvin", "Danielle", "Omar", "Renee", "Devin", "Camille", "Elijah", "Tiana", "Marcellus", "Gloria", "Wesley", "Alicia", "Booker", "Nadia", "Roscoe", "Lena", "Otis"];
const TRAITS = {
  "early bird": "Up before the sun and already at the diner.",
  "night owl": "Does the best work after dark.",
  chatty: "Knows everybody's business, kindly.",
  quiet: "Says little, finishes everything.",
  gardener: "The front yard is the best on the block.",
  "grill master": "Runs the Saturday cookout.",
  "porch sitter": "Waves at every passer-by.",
  runner: "Laps the park before the day starts.",
  bookworm: "Lives at the library.",
  "sports fan": "Has the game on all evening.",
  handy: "Fixes the neighbors' things for free.",
  baker: "The street smells like fresh bread on Sundays.",
};
const TRAIT_KEYS = Object.keys(TRAITS);
const RANKS = [[0, "Recruit"], [3, "Private"], [8, "Corporal"], [15, "Sergeant"], [30, "Lieutenant"], [60, "Captain"]];
const rankOf = (kills) => RANKS.reduce((r, [n, name]) => (kills >= n ? name : r), "Recruit");
// The story under the town. Never spelled out: the outbreak feeds on neglect and pressure, and the block gets blamed for its own troubles.
const LORE = [
  ["The Quiet Siren", "The outbreak alarm sounded at 2 AM again. Nobody on the block remembers it being tested."],
  ["Old Lot, New Fence", "A fence went up around the empty lot on Kash Street overnight. Nobody signed for it."],
  ["The Mechanic's Ledger", "The Garage's ledger lists every blocked job. The numbers never match the official count."],
  ["Porch Light Rule", "The elders say keep a porch light on. The infection thins where the lights stay on."],
  ["Who Counts the Kills?", "The Task Force tallies kills at Town Hall. The block keeps its own count, and it is higher."],
  ["The Neighbor Who Faded", "A resident stopped answering. The lights went out, and the town called it a glitch."],
  ["Both Sides of the Fence", "Some of the horde walk like people the block used to know."],
  ["Hold the Block", "Whatever is coming, they hold the line together. The block keeps its own."],
];
const RUMORS = ["The zombies only come where the lights go out first.", "Funny how the outbreak never reaches the north end of town.", "Somebody should ask who benefits when the Garage stays full.", "Count the blocked jobs, then count who is blamed for them.", "The horde walks slower where neighbors stand together."];
const WEATHER = ["clear and cold", "cloudy", "light drizzle", "windy", "foggy", "clear and mild"];

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
function h32(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (arr, key) => arr[h32(key) % arr.length];

function clock(now, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hour12: false, weekday: "long", year: "numeric", month: "2-digit", day: "2-digit" });
  const o = Object.fromEntries(f.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(o.hour) % 24, minute = Number(o.minute);
  return { hour, minute, label: `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`, day: o.weekday, date: `${o.year}-${o.month}-${o.day}`, night: hour < 6 || hour >= 20 };
}

function jobPlace(b) {
  const t = `${b.who} ${b.job}`.toLowerCase();
  if (/post|social|queue|publish|announce/.test(t)) return "post";
  if (/fix|repair|health|monitor|watch|guard|backup/.test(t)) return "garage";
  if (/blog|write|news|content|seo|article/.test(t)) return "newsroom";
  if (/clip|video|vod|scan|edit|render|review sheet/.test(t)) return "studio";
  if (/report|research|analy|audit|stat/.test(t)) return "library";
  if (/build|code|deploy|workflow|runner|flow|automat|mail/.test(t)) return "workshop";
  return "townhall";
}

const SHIFT = { "early bird": 2, "night owl": -3 };
function phaseOf(hour, trait) {
  const h = (hour + (SHIFT[trait] || 0) + 24) % 24;
  if (h < 6) return "sleep"; if (h === 6) return "wake"; if (h === 7) return "breakfast"; if (h < 12) return "work"; if (h === 12) return "lunch";
  if (h < 17) return "work"; if (h === 17) return "errand"; if (h === 18) return "stroll"; if (h < 21) return "dinner"; if (h === 21) return "porch"; return "sleep";
}

function assignLots(bots) {
  const taken = new Map(), ids = bots.map((b) => b.id).sort();
  for (const id of ids) { let i = h32("lot" + id) % LOTS.length; while (taken.has(i)) i = (i + 1) % LOTS.length; taken.set(i, id); }
  return Object.fromEntries([...taken].map(([i, id]) => [id, LOTS[i]]));
}

function snapshot(bots, { now = new Date(), env = {} } = {}) {
  const tz = env.TOWN_TZ || TZ, c = clock(now, tz);
  const list = Array.isArray(bots) ? bots.slice(0, 40) : [], lots = assignLots(list);
  const weather = pick(WEATHER, c.date);
  const meeting = c.day === "Monday" && c.hour === 9, party = c.day === "Saturday" && (c.hour === 18 || c.hour === 19);
  const event = meeting ? { id: "meeting", name: "Town meeting", place: "townhall" } : party ? { id: "party", name: "Block party", place: "park" } : null;
  const residents = list.map((b) => {
    const lot = lots[b.id], first = NAMES[h32("name" + b.id) % NAMES.length], trait = TRAIT_KEYS[h32("trait" + b.id) % TRAIT_KEYS.length];
    const phase = phaseOf(c.hour, trait), work = jobPlace(b), status = b.online ? b.status || "working" : "offline";
    const latest = b.trail && b.trail[0] ? clean(b.trail[0].msg, 200) : "";
    let at = "home", activity = "", mood = 72, energy = 80;
    const near = (id) => PLACE[id];
    if (!b.online) { at = "home"; activity = c.night ? "asleep, lights off" : "away, car's gone from the driveway"; mood = 40; energy = 50; }
    else if (status === "blocked") { at = "garage"; activity = "pinned down: waiting at the Garage for a fix while the zombies push in"; mood = 30; energy = 55; }
    else if (status === "done") { at = "diner"; activity = "assignment complete, outbreak contained: boots off at the Diner"; mood = 95; energy = 70; }
    else if (status === "working") { at = work; activity = `laced up and deployed to ${near(work).name} until the assignment is complete`; mood = c.night ? 62 : 78; energy = c.night ? 55 : 72; }
    else if (event && event.place) { at = event.place; activity = event.name === "Town meeting" ? "at the town meeting" : "at the block party"; mood = 88; energy = 75; }
    else {
      mood = 74;
      if (phase === "sleep") { at = "home"; activity = "asleep"; energy = 100; }
      else if (phase === "wake") { at = "home"; activity = "having coffee on the porch"; energy = 85; }
      else if (phase === "breakfast") { at = "diner"; activity = "eating breakfast at the Diner"; energy = 90; }
      else if (phase === "work") { at = work; activity = `on call at ${near(work).name}`; energy = Math.max(45, 90 - Math.abs(c.hour - 8) * 4); }
      else if (phase === "lunch") { at = h32("lunch" + b.id) % 2 ? "diner" : "store"; activity = at === "diner" ? "grabbing lunch at the Diner" : "grabbing lunch at the Corner Store"; energy = 60; }
      else if (phase === "errand") { at = trait === "bookworm" ? "library" : "store"; activity = at === "library" ? "returning a book at the Library" : "picking up groceries"; energy = 55; }
      else if (phase === "stroll") { at = "park"; activity = trait === "runner" ? "running laps at Black Oak Park" : "taking a stroll through Black Oak Park"; energy = 60; }
      else if (phase === "dinner") { at = "home"; activity = trait === "grill master" ? "firing up the grill" : "cooking dinner"; energy = 55; }
      else { at = "home"; activity = trait === "sports fan" ? "watching the game" : "sitting out on the porch"; energy = 40; }
    }
    const homePos = { x: lot.x, y: lot.y + 3 }, pl = at === "home" ? null : PLACE[at];
    const j = h32("pos" + b.id), ox = ((j % 9) - 4) * 0.7, oy = (((j >> 4) % 7) - 3) * 0.6;
    const x = at === "home" ? homePos.x : pl.x + ox, y = at === "home" ? homePos.y : pl.y + 4 + oy;
    const moodLabel = mood >= 85 ? "proud" : mood >= 65 ? "good" : mood >= 45 ? "tired" : "worried";
    const thought = !b.online ? "Quiet house. Waiting for the next check-in." : status === "blocked" ? (b.doing ? `Stuck on: ${clean(b.doing, 120)}` : "Stuck. Somebody call the mechanic.") : status === "done" ? "Job finished. That felt good." : b.doing ? `Working on: ${clean(b.doing, 120)}` : activity;
    return { id: b.id, first, name: `${first} (${b.who})`, title: b.who, job: b.job || "", address: lot.address, lot: lot.n, home: { x: lot.x, y: lot.y }, trait, quirk: TRAITS[trait],
      status, online: !!b.online, minutesAgo: b.minutesAgo ?? 0, doing: b.doing || "", at, place: at === "home" ? "Home" : PLACE[at].name, x, y, phase, activity, mood, moodLabel, energy, thought, latest, workplace: work };
  });
  const byLot = Object.fromEntries(residents.map((r) => [r.lot, r]));
  for (const r of residents) r.neighbors = [byLot[r.lot - 1], byLot[r.lot + 1]].filter((n) => n && Math.abs(n.home.y - r.home.y) < 1).map((n) => n.id);
  const log = [];
  for (const b of list) { const r = residents.find((x) => x.id === b.id); for (const t of (b.trail || []).slice(0, 5)) { const ms = Date.parse(t.at); if (Number.isFinite(ms) && now - ms < 864e5) log.push({ at: t.at, who: r.first, text: `${r.first} (${r.title}): ${clean(t.msg, 200)}` }); } }
  const nowIso = now.toISOString();
  const ch = h32("lore" + c.date) % LORE.length, lore = { chapter: ch + 1, of: LORE.length, title: LORE[ch][0], text: LORE[ch][1] };
  for (const r of residents) { r.fading = r.status === "blocked" && r.minutesAgo >= 30; if (r.fading) r.thought = "Something is wearing me down, and the block keeps getting blamed. Keep the porch light on."; }
  // Task Force: every job is an assignment, every finished step is a kill, officers on the same post form a squad, blocked work lets zombies through.
  for (const r of residents) { const b = list.find((x) => x.id === r.id); r.kills = (b.trail || []).length; r.rank = rankOf(r.kills); r.assignment = r.doing || r.job || "Standing by"; }
  const squads = {}; for (const r of residents) if (r.online && r.status !== "offline") (squads[r.workplace] ||= []).push(r);
  const squadList = Object.entries(squads).map(([pid, m]) => ({ id: pid, name: `${PLACE[pid].name} Squad`, members: m.map((x) => x.id), size: m.length })).sort((a, b) => b.size - a.size);
  const blocked = residents.filter((r) => r.status === "blocked").length, active = residents.filter((r) => r.status === "working").length;
  const outbreak = c.hour >= 21 || c.hour < 6, wave = Math.max(0, Math.min(40, (outbreak ? 6 : 1) + blocked * 5 - active * 2));
  const zombies = Array.from({ length: wave }, (_, i) => { const k = h32(c.date + c.hour + "z" + i), edge = k % 4, t = ((k >> 3) % 100) / 100, p = [[t * 120, 0], [120, t * 92], [t * 120, 92], [0, t * 92]][edge]; return { x: Math.round(p[0]), y: Math.round(p[1]), seed: k % 1000 }; });
  const defense = active * 3 + residents.filter((r) => r.status === "done").length;
  const contained = wave === 0 || wave <= defense;
  const threat = wave === 0 ? "quiet" : wave > defense + 8 ? "overrun" : wave > defense ? "under pressure" : "holding";
  const groups = {}; for (const r of residents) (groups[r.at] ||= []).push(r);
  for (const [pid, g] of Object.entries(groups)) if (pid !== "home" && g.length > 1) log.push({ at: nowIso, who: g[0].first, text: `${g.map((x) => x.first).join(" and ")} are together at ${PLACE[pid].name}. ${pid === "diner" ? "Coffee's on." : pid === "park" ? "Good evening for it." : "Talking shop."}` });
  for (const r of residents) if (r.at === "home" && r.neighbors.length && r.phase === "porch") log.push({ at: nowIso, who: r.first, text: `${r.first} waves to the neighbors from the porch.` });
  const gossip = residents.filter((r) => r.trait === "chatty" || r.trait === "porch sitter" || r.fading);
  for (const r of gossip.slice(0, 2)) log.push({ at: nowIso, who: r.first, text: `${r.first} on the porch: "${RUMORS[h32(r.id + c.date) % RUMORS.length]}"` });
  if (wave) log.push({ at: nowIso, who: "Task Force", text: `${wave} zombies at the edge of town. The Task Force is ${threat}.` });
  for (const q of squadList) if (q.size > 1) log.push({ at: nowIso, who: "Task Force", text: `${q.name}: ${q.members.map((id) => residents.find((x) => x.id === id).first).join(", ")} are in position.` });
  if (contained && wave && active) log.push({ at: nowIso, who: "Task Force", text: "Outbreak contained. The officers hold the line." });
  if (event) log.push({ at: nowIso, who: "Town", text: `${event.name} at ${PLACE[event.place].name}.` });
  log.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const online = residents.filter((r) => r.online);
  const rankCount = Object.fromEntries(RANKS.map(([, n]) => [n, residents.filter((r) => r.rank === n).length]));
  return { town: "KashTown", location: "Rancho Cucamonga, CA", lore, taskForce: { squads: squadList, zombies, wave, defense, threat, contained, kills: residents.reduce((a, r) => a + r.kills, 0), ranks: rankCount }, now: nowIso, clock: c, weather, event, map: MAP, places: PLACES, lots: LOTS.map((l) => ({ n: l.n, x: l.x, y: l.y, address: l.address })), residents, log: log.slice(0, 30),
    stats: { population: residents.length, online: online.length, working: residents.filter((r) => r.status === "working").length, blocked: residents.filter((r) => r.status === "blocked").length, vacant: LOTS.length - residents.length } };
}
module.exports = { snapshot, jobPlace, phaseOf, assignLots, clock, PLACES, LOTS, MAP, NAMES, TRAITS };
