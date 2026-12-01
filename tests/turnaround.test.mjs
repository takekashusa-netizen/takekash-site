// node tests/turnaround.test.mjs — turnaround: minutes from request to delivery, median and 90th percentile
import turnaround from "../lib/turnaround.cjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const job = (reqAt, delAt) => ({ id: "j" + reqAt, events: [{ s: "requested", at: reqAt }, { s: "queued", at: reqAt }, ...(delAt ? [{ s: "delivered", at: delAt }] : [])] });
ok(turnaround.minutes(job("2026-12-01T10:00:00Z", "2026-12-01T10:42:00Z")) === 42, "42 minutes from request to delivery");
ok(turnaround.minutes(job("2026-12-01T10:00:00Z", null)) === null, "no delivery yet: no measurement");
ok(turnaround.minutes({ events: [{ s: "delivered", at: "2026-12-01T10:00:00Z" }] }) === null, "missing request: no measurement");
const s = turnaround.summary([{ min: 10, at: "1" }, { min: 20, at: "2" }, { min: 30, at: "3" }, { min: 40, at: "4" }, { min: 100, at: "5" }]);
ok(s.n === 5 && s.medianMin === 30 && s.p90Min === 100, "median and p90 of recorded jobs");
ok(turnaround.summary([]).n === 0 && turnaround.summary([]).medianMin === null, "no jobs: empty summary");
const mem = new Map(); const store = { setJSON: async (k, v) => mem.set(k, v), list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }), get: async (k) => mem.get(k) ?? null };
const m = await turnaround.record(store, job("2026-12-01T10:00:00Z", "2026-12-01T10:15:00Z"));
ok(m === 15 && (await turnaround.load(store)).length === 1, "delivered job recorded once in the store");
console.log(`\n${pass} checks passed`);
// public view: hidden until five measured deliveries, never a guess
const few = [1, 2, 3, 4].map((m) => ({ min: m * 10, at: String(m) }));
ok(turnaround.publicView(few).shown === false && turnaround.publicView(few).needed === 1, "public view hidden with four measured deliveries");
const enough = [...few, { min: 90, at: "5" }];
const pv = turnaround.publicView(enough);
ok(pv.shown === true && pv.n === 5 && pv.medianMin === 30, "public view shows the median from five deliveries");
ok(turnaround.publicView([]).shown === false, "public view hidden with none");
console.log(`\n${pass} checks passed (with public view)`);
