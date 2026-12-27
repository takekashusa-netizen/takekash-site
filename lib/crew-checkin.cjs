// Cloud crew check-ins. The scheduled Claude tasks cannot call this site, so each one keeps a tiny status file on the repo's
// "crew-status" branch (crew/<id>.json = {"status":"working|done|blocked|idle","at":"<UTC time>"}). That branch never deploys, needs no
// secret here, and only people with write access to the repo can change it. We read status and time only; wording comes from town-public.
const { KNOWN } = require("./town-public.cjs"), { ROSTER } = require("./crew-roster.cjs");
// Second route: the same file through the repo API, used only when the first address does not answer. If both fail, the last known state stays.
const ALT = (id) => `https://api.github.com/repos/takekashusa-netizen/takekash-site/contents/crew/${id}.json?ref=crew-status`;
const BASE = "https://raw.githubusercontent.com/takekashusa-netizen/takekash-site/crew-status/crew/";
// everyMin = longest normal gap between runs, so a task that misses its run shows as offline instead of looking fine.
const CREW = Object.fromEntries(ROSTER.filter((r) => r.lane === "cloud").map((r) => [r.id, r.everyMin]));
const H = 3600e3, STATES = ["working", "done", "blocked", "idle"];

// A run that never signs off is stuck, not busy; a finished run goes back on call after two hours.
function settle(raw, now = Date.now()) {
  const at = Date.parse(raw && raw.at);
  if (!raw || !STATES.includes(raw.status) || !Number.isFinite(at) || at > now + 5 * 60e3) return null;
  const age = now - at, status = raw.status === "working" && age > 3 * H ? "blocked" : raw.status === "done" && age > 2 * H ? "idle" : raw.status;
  return { status, at: new Date(at) };
}
async function sync(store, kashbots, { f = fetch, now = Date.now() } = {}) {
  const out = { updated: 0, missing: [] };
  await Promise.all(Object.keys(CREW).map(async (id) => {
    const read = async (u, headers = {}) => { try { const r = await f(u, { headers, signal: AbortSignal.timeout(10000) }); return r.ok ? settle(JSON.parse((await r.text()).slice(0, 500)), now) : null; } catch { return null; } };
    const s = await read(`${BASE}${id}.json`) || await read(ALT(id), { Accept: "application/vnd.github.raw+json", "User-Agent": "takekash-site" });
    if (s) out[id] = s; else out.missing.push(id);
  }));
  for (const id of Object.keys(CREW)) {       // one at a time: they share one index record
    const s = out[id]; delete out[id]; if (!s) continue;
    const old = await store.get("bd-" + id, { type: "json" });
    if (old && (Date.parse(old.at) > +s.at || (Date.parse(old.at) === +s.at && old.status === s.status))) continue;
    const [who, job, busy] = KNOWN[id], fresh = !old || Date.parse(old.at) !== +s.at;
    await kashbots.report(store, { who, job, everyMin: CREW[id], status: s.status, doing: s.status === "working" ? busy : s.status === "blocked" ? "Last run did not finish" : "On call until the next run",
      step: fresh && s.status === "done" ? "Finished a run" : fresh && s.status === "working" ? "Started a run" : "" }, { now: s.at });
    out.updated++;
  }
  return out;
}
module.exports = { sync, settle, CREW, BASE, ALT };
