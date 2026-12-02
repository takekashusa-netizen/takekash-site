// node tests/backup-status.test.mjs: backup freshness in /status and the stale-backup health alert.
import bs from "../lib/backup-status.cjs";
import agentBot from "../lib/agent-bot.cjs";
let pass = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const NOW = Date.parse("2026-12-03T12:00:00Z");
const log = "2026-12-01T09:00:00.000Z backup ok: slot 01, 1.20 MB\n2026-12-03T03:00:00.000Z backup ok: slot 03, 1.30 MB\ngarbage line\n";

ok(bs.lastOk(undefined) === null, "no log: no last backup");
ok(bs.lastOk("nothing here") === null, "log without ok lines: no last backup");
ok(bs.lastOk(log) === Date.parse("2026-12-03T03:00:00Z"), "newest ok line wins");
ok(bs.lastOk("2026-12-03T03:00:00Z backup ok\n2026-12-01T03:00:00Z backup ok") === Date.parse("2026-12-03T03:00:00Z"), "order in file does not matter");
ok(bs.summary({ logText: log }, NOW).ageHours === 9, "age in hours");
ok(bs.summary({ logText: log }, NOW).stale === false, "9 h old is fresh");
ok(bs.summary({ logText: log }, NOW + 28 * 3600e3).stale === true, "37 h old is stale");
ok(bs.problems({}, NOW).length === 0, "no alert before the first backup ever runs");
ok(bs.problems({ logText: log }, NOW).length === 0, "no alert when fresh");
const p = bs.problems({ logText: log }, NOW + 40 * 3600e3);
ok(p.length === 1 && p[0].id === "backup-stale" && p[0].text.includes("49 hours"), "stale backup raises one problem with its age");
ok(bs.line({}, NOW).startsWith("Backup: none yet"), "status line before any backup");
ok(bs.line({ logText: log }, NOW) === "Backup: last ok 9 h ago", "status line when fresh");
ok(bs.line({ logText: log }, NOW + 40 * 3600e3).endsWith("STALE"), "status line flags stale");
ok(bs.line({ logText: "2026-12-03T11:40:00Z backup ok" }, NOW) === "Backup: last ok under 1 h ago", "recent backup reads naturally");

const st = agentBot.reply("/status", { now: NOW, backupLog: log, jobs: [], decisions: {}, turnaround: [] });
ok(st.includes("Backup: last ok 9 h ago"), "/status includes the backup line");
ok(agentBot.reply("/status", { now: NOW }).includes("Backup: none yet"), "/status without a log says none yet");
console.log(`backup-status: ${pass} checks passed`);
