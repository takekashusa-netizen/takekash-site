// The live site's nightly backup, as recorded by scripts/railway-boot.mjs after each run: when it ran and whether the stored copy was
// opened again and found complete. Feeds the health email and Backup Keeper in KashTown. Pure except read().
const fs = require("fs"), path = require("path");
const STALE_H = 30;   // runs every 20 hours or so; 30 leaves room for deploys and retries
const file = () => path.join(process.env.DATA_DIR || "/data", "..", ".backup-state.json");
function read(f = file()) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } }
function summary(s, now = Date.now()) {
  if (!s) return null;                                     // not the live host, or no backup recorded yet
  const at = Date.parse(s.at || ""), proven = Date.parse(s.verifiedAt || ""), ageH = (now - at) / 3600e3;
  const failed = !!s.error, stale = !(ageH <= STALE_H), ok = !failed && !stale && proven >= at;
  return { ok, failed, stale, at: Number.isFinite(at) ? s.at : "", ageH: Number.isFinite(ageH) ? Math.round(ageH) : null, files: s.files || 0, error: s.error || "" };
}
function problems(s, now = Date.now()) {
  const x = summary(s, now); if (!x || (!x.failed && !x.stale)) return [];
  return [{ id: "live-backup", text: x.stale ? `The live site has not been backed up ${x.ageH == null ? "yet" : `for ${x.ageH} hours`}.${x.error ? ` Last error: ${x.error}.` : ""}` : `The last site backup has a problem: ${x.error}. It is tried again every 15 minutes.` }];
}
// The report Backup Keeper sends. Its time is the backup's own time, so a stopped backup goes offline by itself.
function report(s, now = Date.now()) {
  const x = summary(s, now); if (!x || !x.at) return null;
  return { at: new Date(x.at), raw: { who: "Backup Keeper", everyMin: 1440, job: "Copies the site's data every day, locked, and opens each copy again to prove it can be restored.", status: x.failed ? "blocked" : x.ok ? "idle" : "working",
    doing: x.failed ? x.error : x.ok ? `Last copy opened fine: ${x.files} files` : "Checking the newest copy", step: x.ok ? `Backed up and checked ${x.files} files` : "" } };
}
module.exports = { read, summary, problems, report, STALE_H };
