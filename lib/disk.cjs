// Mac disk space: free space on the host, read from ~/.takekash/autopilot.json (written every autopilot run as
// {"freeKB": n}) or, when Node supports it, fs.statfsSync. Pure helpers plus one reader. Never deletes anything.
const fs = require("fs"), os = require("os"), path = require("path");
const WARN_GB = 5; // autopilot already trims logs below 2 GB; warn earlier so the owner can clear renders first

function freeFromStatfs(dir) {
  if (typeof fs.statfsSync !== "function") return null;
  try { const s = fs.statfsSync(dir); return { freeGB: (s.bavail * s.bsize) / 1073741824, totalGB: (s.blocks * s.bsize) / 1073741824, source: "statfs" }; } catch { return null; }
}
function freeFromAutopilot(text, now = Date.now()) {
  try {
    const j = JSON.parse(text);
    if (!Number.isFinite(j.freeKB) || j.freeKB <= 0) return null;
    const age = j.at ? (now - Date.parse(j.at)) / 3600e3 : null;
    if (age != null && age > 24) return null; // stale state file: not trustworthy
    return { freeGB: j.freeKB / 1048576, totalGB: null, source: "autopilot" };
  } catch { return null; }
}
// Reads the host. Returns null on a host that is not the Mac (no autopilot file) and no statfs.
// Mac host only: the same server also runs on Railway, whose container disk is not the owner's concern.
function read({ home = os.homedir(), now = Date.now() } = {}) {
  if (!fs.existsSync(path.join(home, ".takekash"))) return null;
  const st = freeFromStatfs(home);
  if (st) return st;
  try { return freeFromAutopilot(fs.readFileSync(path.join(home, ".takekash", "autopilot.json"), "utf8"), now); } catch { return null; }
}
const gb = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
function line(d) {
  if (!d) return "Disk: unknown (not the Mac host)";
  return `Disk: ${gb(d.freeGB)} GB free${d.totalGB ? ` of ${gb(d.totalGB)} GB` : ""}${d.freeGB < WARN_GB ? " - LOW" : ""}`;
}
function problems(d) {
  if (!d || d.freeGB >= WARN_GB) return [];
  return [{ id: "disk-low", text: `Mac disk is low: ${gb(d.freeGB)} GB free. Nothing was deleted. Check: du -sh ~/Downloads ~/Movies ~/Desktop ~/.takekash` }];
}
module.exports = { WARN_GB, freeFromStatfs, freeFromAutopilot, read, line, problems };
