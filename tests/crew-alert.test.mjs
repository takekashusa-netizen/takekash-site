// node tests/crew-alert.test.mjs — waiting-clip alert rule: 2h wait, once per job, clock resets when decided
import crewAlert from "../lib/crew-alert.cjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const H = 3600000, t0 = Date.parse("2026-11-30T12:00:00Z");
const job = { job: "stream1", status: "awaiting_approval", source: "a.mp4", clips: [{ status: "queued" }, { status: "held" }] };

let r = crewAlert.plan({ jobs: [job], now: t0 });
ok(r.alerts.length === 0 && r.nextSeen.stream1, "first sight starts the clock, no alert yet");
r = crewAlert.plan({ jobs: [job], seen: r.nextSeen, now: t0 + 1.5 * H });
ok(r.alerts.length === 0, "still inside the 2h window");
r = crewAlert.plan({ jobs: [job], seen: r.nextSeen, now: t0 + 2 * H });
ok(r.alerts.length === 1 && r.alerts[0].queued === 1 && r.alerts[0].waitedMin === 120, "alerts at 2h with queued-clip count");
const again = crewAlert.plan({ jobs: [job], seen: r.nextSeen, alerted: { stream1: "x" }, now: t0 + 5 * H });
ok(again.alerts.length === 0, "a job alerts only once");
const decided = crewAlert.plan({ jobs: [job], seen: r.nextSeen, decisions: { stream1: true }, now: t0 + 5 * H });
ok(decided.alerts.length === 0 && !decided.nextSeen.stream1, "a decided job is not waiting and its clock is cleared");
const done = crewAlert.plan({ jobs: [{ ...job, status: "rendered" }], seen: { stream1: new Date(t0).toISOString() }, now: t0 + 9 * H });
ok(done.alerts.length === 0 && !done.nextSeen.stream1, "a job no longer awaiting approval is forgotten");
const m = crewAlert.emailFor({ job: "stream1", source: "a.mp4", queued: 2, waitedMin: 130 }, { SITE_URL: "https://x.test" });
ok(/2 clips to review/.test(m.subject) && m.html.includes("https://x.test/admin/hub") && /Nothing is rendered or posted until you approve/.test(m.html), "email names the job and links the hub; approval reminder kept");
console.log(`\n${pass} checks passed`);
