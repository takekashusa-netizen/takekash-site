// The one list of Kash Bots: name, label, job, who it hands work to, and its alternate route. KashTown, the public feed, the check-ins
// and the hand-off sweep all read this file, so a bot is named and wired in one place. tests/crew-roster.test.mjs refuses a bot with
// no label, no link or no alternate route. Everything here is shown to the public: no accounts, addresses, clients or tool names.
// watch: a quiet or stuck bot opens a task. demand: runs only when there is work, so quiet is normal.
// alt.auto: true = happens by itself today. false = a person has to do it.
const LANES = {
  site: { name: "Site crew", where: "Runs inside takekash.com, day and night." },
  cloud: { name: "Cloud crew", where: "Runs on a schedule in the cloud. Works with every computer off." },
  mac: { name: "Mac crew", where: "Runs on the TakeKash Mac, mostly when there are clips to make." },
  beacon: { name: "The Beacon's Seven", where: "Started by hand on the Mac. They do not report to the town yet." },
};
const b = (lane, title, job, busy, when, feeds, alt, x = {}) => ({ id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), lane, title, job, busy, when, feeds, alt, ...x });
const alt = (by, how, auto = true) => ({ by, how, auto });
const COVER = alt("site-fixer", "A missed or stuck run becomes a repair task. If it is not fixed in about a day, the owner is told.");
const RERUN = alt("connector-guard", "A missed or stuck run is started again the next morning, unless its next run is already due that day.");
const HAND = alt("you", "The job is done by hand until the bot is back.", false);
const ROSTER = [
  b("site", "Auto Poster", "Checks the post queue every 15 minutes.", "Working the post queue", "Every 15 minutes", ["reply-triage", "business-review"], alt("site-fixer", "Posts stay safe in the queue. A stuck one becomes a repair task."), { watch: 1 }),
  b("site", "Workflow Runner", "Runs the site's own automations on schedule.", "Running automations", "Every 5 minutes", ["auto-poster", "site-fixer"], alt("site-fixer", "If it goes quiet, a repair task opens."), { watch: 1 }),
  b("site", "Site Fixer", "Checks the business every 3 hours and opens fixes.", "Working through fixes", "Every 3 hours", ["operator", "business-review"], alt("outside-watch", "A check that runs outside the site reports when the site is down or out of date.")),
  b("site", "Backup Keeper", "Copies the site's data every day, locked, and opens each copy again to prove it can be restored.", "Checking the newest copy", "Daily", ["site-fixer"], alt("site-fixer", "A failed copy is tried again every 15 minutes. If it still fails, the owner is told. About 30 days of copies are kept."), { watch: 1 }),
  b("cloud", "Connector Guard", "Checks every morning that each connected app still works.", "Checking connections", "Daily", ["operator", "outreach-writer", "reply-triage", "blog-writer"], alt("site-fixer", "If it misses a day, a repair task opens."), { watch: 1, everyMin: 1440 }),
  b("cloud", "Operator", "Works the daily business checklist.", "Working the daily checklist", "Daily", ["business-review"], COVER, { watch: 1, everyMin: 1440 }),
  b("cloud", "Outreach Writer", "Writes outreach drafts for approval on weekdays.", "Writing outreach drafts", "Weekdays", ["reply-triage", "business-review"], RERUN, { watch: 1, everyMin: 4320 }),
  b("cloud", "Reply Triage", "Sorts replies and drafts answers on weekdays.", "Sorting replies", "Weekdays", ["business-review"], RERUN, { watch: 1, everyMin: 4320 }),
  b("cloud", "Blog Writer", "Writes new articles twice a week.", "Writing an article", "Tuesday and Friday", ["auto-poster"], RERUN, { watch: 1, everyMin: 5760 }),
  b("cloud", "Tool Scout", "Researches new tools every week.", "Researching new tools", "Weekly", ["clip-cutter"], RERUN, { watch: 1, everyMin: 10080 }),
  b("cloud", "Business Review", "Audits the business every Monday.", "Auditing the week", "Monday", ["you"], RERUN, { watch: 1, everyMin: 10080 }),
  b("mac", "Dead Space Scout", "Finds the silent stretches in a stream so they are skipped.", "Scanning for silence", "When there is a stream to clip", ["clip-cutter"], alt("cloud-clip-engine", "The cloud engine skips silent parts of past streams too."), { demand: 1 }),
  b("mac", "Clip Cutter", "Finds the best moments in a stream and cuts them into clips.", "Cutting clips", "When there is a stream to clip", ["clip-reviewer"], alt("cloud-clip-engine", "A cloud engine clips past streams daily, without the Mac."), { demand: 1 }),
  b("mac", "Clip Reviewer", "Lines up finished clips to be checked by eye.", "Lining up clips", "After clips are cut", ["clip-uploader"], alt("you", "Clips can be checked straight from their folder.", false), { demand: 1 }),
  b("mac", "Clip Uploader", "Sends the next day's clips to the site.", "Uploading clips", "Hourly", ["auto-poster"], alt("site-fixer", "A clip that is not up 6 hours before it posts becomes a repair task."), { demand: 1 }),
  b("mac", "Keep Awake", "Keeps the Mac awake through long clip runs.", "Keeping the Mac awake", "While the Mac is on", ["clip-cutter", "clip-uploader"], alt("heartbeat", "If the Mac goes quiet for 3 hours, the site sends an alert."), { demand: 1 }),
  b("mac", "Heartbeat", "Tells the site the Mac is alive.", "Checking in", "While the Mac is on", ["site-fixer"], alt("clip-uploader", "Each upload check also proves the Mac is on."), { demand: 1 }),
  b("beacon", "Kash", "Runs the crew: splits one mission across the others.", "Running a mission", "When started", ["scout", "runner", "herald", "builder", "oracle"], HAND),
  b("beacon", "Scout", "Finds businesses the crew can help.", "Looking for leads", "When started", ["builder", "kash"], alt("operator", "The Operator finds leads every day from the cloud.")),
  b("beacon", "Runner", "Handles routine browser chores.", "Running chores", "When started", ["kash"], HAND),
  b("beacon", "Oracle", "Answers questions from company documents.", "Looking up answers", "When started", ["kash", "ringer"], HAND),
  b("beacon", "Herald", "Writes social posts for approval.", "Writing posts", "When started", ["auto-poster"], HAND),
  b("beacon", "Builder", "Writes websites from a short brief.", "Building a site", "When started", ["kash"], HAND),
  b("beacon", "Ringer", "Answers calls and messages.", "Answering", "When started", ["reply-triage"], HAND),
];
const HELPERS = { you: "The owner", "outside-watch": "Outside watch", "cloud-clip-engine": "Cloud clip engine" };   // links that are not residents
const BY = Object.fromEntries(ROSTER.map((x) => [x.id, x]));
const MAC_ON_MS = 3 * 3600e3;

// Second route for the Mac crew: the site hears from the Mac's uploader every hour. If a bot that works on demand has not reported but
// the Mac is on, it is ready.
function withMac(bots, { macAt, now = Date.now() } = {}) {
  const at = Date.parse(macAt || ""), on = Number.isFinite(at) && at <= now + 5 * 60e3 && now - at < MAC_ON_MS;
  if (!on) return bots;
  return bots.map((x) => (!x.online && BY[x.id] && BY[x.id].lane === "mac" && BY[x.id].demand ? { ...x, online: true, status: x.status === "blocked" ? "blocked" : "idle", minutesAgo: Math.max(0, Math.round((now - at) / 60e3)), via: "mac" } : x));
}
const STATE = { working: "Working", idle: "On call", blocked: "Stuck", done: "Finished" };
function board(bots) {
  const seen = Object.fromEntries(bots.map((x) => [x.id, x]));
  return ROSTER.map((r) => { const x = seen[r.id];
    return { id: r.id, title: r.title, lane: r.lane, job: r.job, when: r.when, feeds: r.feeds.map((id) => ({ id, name: nameOf(id) })), alt: { ...r.alt, name: nameOf(r.alt.by) },
      status: !x ? "none" : x.online ? x.status : "offline", state: !x ? "Not reporting yet" : x.online ? STATE[x.status] || "On call" : "Offline", minutesAgo: x ? x.minutesAgo : null }; });
}
const nameOf = (id) => (BY[id] ? BY[id].title : HELPERS[id] || id);
// Bots that need covering right now, as hand-off tasks. They close themselves when the bot is back.
function gaps(bots, { now = Date.now() } = {}) {
  const seen = Object.fromEntries(bots.map((x) => [x.id, x])), out = [];
  for (const r of ROSTER.filter((x) => x.watch)) {
    const x = seen[r.id]; if (x && x.online && x.status !== "blocked") continue;
    const cloud = r.lane === "cloud";
    out.push({ key: `bot:${r.id}`, title: `${r.title} is ${!x ? "not reporting" : x.online ? "stuck" : "offline"}`, owner: "claude", priority: 2,
      detail: `${r.job} ${x ? `Last heard from ${x.minutesAgo} minutes ago.` : "It has never reported."} Alternate route: ${r.alt.how}`,
      ...(cloud ? { due: new Date(now + 24 * 3600e3).toISOString() } : {}) });     // not fixed soon after this: the board hands it to the owner
  }
  return out;
}
module.exports = { ROSTER, LANES, HELPERS, BY, withMac, board, gaps, nameOf };
