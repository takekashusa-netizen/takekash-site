// Cloud crew check-ins. The scheduled Claude tasks cannot call this site, so each one keeps a tiny status file on the repo's
// "crew-status" branch (crew/<id>.json = {"status":"working|done|blocked|idle","at":"<UTC time>"}). That branch never deploys, needs no
// secret here, and only people with write access to the repo can change it. We read status and time only; wording comes from town-public.
const { KNOWN } = require("./town-public.cjs");
const BASE = "https://raw.githubusercontent.com/takekashusa-netizen/takekash-site/crew-status/crew/";
// everyMin = longest normal gap between runs, so a task that misses its run shows as offline instead of looking fine.
const CREW = { "connector-guard": 1440, operator: 1440, "outreach-writer": 4320, "reply-triage": 4320, "blog-writer": 5760, "tool-scout": 10080, "business-review": 10080 };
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
    try {
      const r = await f(`${BASE}${id}.json`, { signal: AbortSignal.timeout(10000) });
      const s = r.ok ? settle(JSON.parse((await r.text()).slice(0, 500)), now) : null;
      if (!s) { out.missing.push(id); return; }
      out[id] = s;
    } catch { out.missing.push(id); }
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
module.exports = { sync, settle, CREW, BASE };
