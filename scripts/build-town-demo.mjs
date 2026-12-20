// Writes town/demo.json: a fictional preview roster so /town shows a living town before anyone signs in. Run: node scripts/build-town-demo.mjs
import { createRequire } from "module"; import fs from "fs";
const T = createRequire(import.meta.url)("../lib/kashtown.cjs");
const now = new Date("2026-12-21T06:30:00Z"), at = (m) => new Date(now - m * 60e3).toISOString();
const bot = (who, job, status, doing, minutesAgo, steps = []) => ({ id: who.toLowerCase().replace(/[^a-z0-9]+/g, "-"), who, job, status, doing, online: minutesAgo < 90, minutesAgo, trail: steps.map((s, i) => ({ at: at(minutesAgo + i * 20), msg: s })) });
const bots = [
  bot("Auto Poster", "Posts the day's clips on schedule from our own queue", "working", "Posting clip 3 of 5", 4, ["Queued 5 clips for today", "Checked the post calendar"]),
  bot("Site Fixer", "Checks every page and repairs what breaks", "idle", "", 12, ["Checked 40 pages, all healthy", "Fixed 2 broken links"]),
  bot("Workflow Runner", "Runs the site's own automations every five minutes", "working", "Running 3 flows", 2, ["Ran the morning mail flow"]),
  bot("Clip Scout", "Scans VODs at low quality and finds the highlight moments", "working", "Scanning a 4-hour VOD", 9, ["Found 11 candidate moments"]),
  bot("Review Sheets", "Builds contact sheets so clips get checked by eye", "done", "Sheet ready", 20, ["Built a 12-clip review sheet"]),
  bot("Blog Writer", "Writes and announces the blog", "blocked", "Waiting on a Facebook token", 35, ["Drafted tomorrow's post"]),
  bot("Growth Reporter", "Writes the daily numbers brief", "idle", "", 50, ["Sent the morning brief"]),
  bot("Backup Keeper", "Backs everything up every night", "idle", "", 600, ["Nightly backup finished"]),
];
fs.writeFileSync(new URL("../town/demo.json", import.meta.url), JSON.stringify({ ...T.snapshot(bots, { now }), demo: true }));
console.log("town/demo.json written");
