// Writes town/demo.json: a sample crew so /town still shows a town when the live feed is down. Built from the real roster, with made-up
// statuses. Run: node scripts/build-town-demo.mjs
import { createRequire } from "module"; import fs from "fs";
const req = createRequire(import.meta.url), T = req("../lib/kashtown.cjs"), R = req("../lib/crew-roster.cjs"), P = req("../lib/town-public.cjs");
const now = new Date("2026-12-21T06:30:00Z"), at = (m) => new Date(now - m * 60e3).toISOString();
const STATUS = { "auto-poster": "working", "workflow-runner": "working", "clip-cutter": "working", "blog-writer": "working", "clip-reviewer": "done", "reply-triage": "blocked" };
const bots = P.sanitize(R.ROSTER.filter((r) => r.lane !== "beacon").map((r, i) => ({ id: r.id, status: STATUS[r.id] || "idle", online: true, minutesAgo: 3 + i, trail: i % 2 ? [{ at: at(20 + i) }] : [{ at: at(5 + i) }, { at: at(60 + i) }] })));
fs.writeFileSync(new URL("../town/demo.json", import.meta.url), JSON.stringify({ ...T.snapshot(bots, { now }), jobs24: bots.reduce((n, b) => n + b.trail.length, 0), crew: R.board(bots), lanes: R.LANES, demo: true }));
console.log("town/demo.json written");
