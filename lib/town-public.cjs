// The public side of KashTown. Kash Bot reports hold free text (task names, account names, errors, customer work), so nothing typed
// by a bot is ever passed through: this builds new records from the roster's titles and wording, plus status and timing only.
// A bot that is not on the list still shows up, as an unnamed "Crew Member". To name a new bot, add it to lib/crew-roster.cjs.
const h32 = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const { ROSTER } = require("./crew-roster.cjs");
const KNOWN = Object.fromEntries(ROSTER.map((r) => [r.id, [r.title, r.job, r.busy]]));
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
