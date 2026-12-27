// The public side of KashTown. Kash Bot reports hold free text (task names, account names, errors, customer work), so nothing typed
// by a bot is ever passed through: this builds new records from a fixed list of titles and wording, plus status and timing only.
// A bot that is not on the list still shows up, as an unnamed "Crew Member". To name a new bot in public, add it here.
const h32 = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const KNOWN = {
  "auto-poster": ["Auto Poster", "Checks the post queue every 15 minutes.", "Working the post queue"],
  "workflow-runner": ["Workflow Runner", "Runs the site's own automations on schedule.", "Running automations"],
  "site-fixer": ["Site Fixer", "Checks the business every 3 hours and opens fixes.", "Working through fixes"],
  "clip-scout": ["Clip Scout", "Scans streams for the highlight moments.", "Scanning for highlights"],
  "review-sheets": ["Review Sheets", "Lines up clips to be checked by eye.", "Lining up clips"],
  "blog-writer": ["Blog Writer", "Writes new articles twice a week.", "Writing an article"],
  operator: ["Operator", "Works the daily business checklist.", "Working the daily checklist"],
  "connector-guard": ["Connector Guard", "Checks every morning that each connected app still works.", "Checking connections"],
  "outreach-writer": ["Outreach Writer", "Writes outreach drafts for approval on weekdays.", "Writing outreach drafts"],
  "reply-triage": ["Reply Triage", "Sorts replies and drafts answers on weekdays.", "Sorting replies"],
  "tool-scout": ["Tool Scout", "Researches new tools every week.", "Researching new tools"],
  "business-review": ["Business Review", "Audits the business every Monday.", "Auditing the week"],
  "growth-reporter": ["Growth Reporter", "Writes the numbers brief.", "Reading the numbers"],
  "backup-keeper": ["Backup Keeper", "Keeps the nightly backups.", "Backing up"],
  scout: ["Scout", "Finds businesses the crew can help.", "Looking for leads"],
  ringer: ["Ringer", "Answers calls and messages.", "Answering"],
  builder: ["Builder", "Writes websites from a short brief.", "Building a site"],
  herald: ["Herald", "Writes social posts for approval.", "Writing posts"],
  oracle: ["Oracle", "Answers questions from company documents.", "Looking up answers"],
  kash: ["Kash", "Runs the crew.", "Running a mission"],
  runner: ["Runner", "Handles routine browser chores.", "Running chores"],
};
const STATES = ["working", "idle", "blocked", "done"];
function sanitize(bots) {
  return (Array.isArray(bots) ? bots : []).map((b) => {
    const known = Object.hasOwn(KNOWN, b.id), [who, job, busy] = known ? KNOWN[b.id] : ["Crew Member", "Keeps TakeKash running.", "On a job"];
    const status = STATES.includes(b.status) ? b.status : "idle";
    return { id: known ? b.id : "crew-" + h32("public" + b.id).toString(36), who, job, status, online: !!b.online, minutesAgo: Math.max(0, Math.round(Number(b.minutesAgo) || 0)),
      doing: status === "working" ? busy : status === "blocked" ? "Waiting on a fix" : "",
      trail: (Array.isArray(b.trail) ? b.trail : []).filter((t) => Number.isFinite(Date.parse(t.at))).map((t) => ({ at: new Date(t.at).toISOString(), msg: "finished a step" })) };
  });
}
module.exports = { sanitize, KNOWN };
