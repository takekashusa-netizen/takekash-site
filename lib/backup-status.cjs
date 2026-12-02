// Backup freshness from ~/.takekash/backup.log on the Mac (written by scripts/mac-host/backup.mjs after each run).
// Pure logic: the caller reads the file. A missing log means "no backup has run yet", not a failure.
const STALE_HOURS = 36; // daily backups: one missed day plus slack before alerting

// Newest "backup ok" timestamp in the log text, or null.
function lastOk(logText) {
  if (logText == null) return null;
  let best = null;
  for (const line of String(logText).split("\n")) {
    const m = line.match(/^(\S+) backup ok\b/);
    if (!m) continue;
    const t = Date.parse(m[1]);
    if (!Number.isNaN(t) && (best == null || t > best)) best = t;
  }
  return best;
}

function summary({ logText } = {}, now = Date.now()) {
  const t = lastOk(logText);
  if (t == null) return { ran: false, ageHours: null, stale: false };
  const ageHours = Math.max(0, Math.round(((now - t) / 3600e3) * 10) / 10);
  return { ran: true, at: new Date(t).toISOString(), ageHours, stale: ageHours > STALE_HOURS };
}

function line(state, now = Date.now()) {
  const s = summary(state, now);
  if (!s.ran) return "Backup: none yet (set BACKUP_PASSPHRASE, then run backup.mjs run)";
  const age = s.ageHours < 1 ? "under 1 h ago" : `${Math.round(s.ageHours)} h ago`;
  return `Backup: last ok ${age}${s.stale ? " - STALE" : ""}`;
}

// Health problem only after backups have started: before the passphrase is set, the log does not exist.
function problems(state, now = Date.now()) {
  const s = summary(state, now);
  if (!s.ran || !s.stale) return [];
  return [{ id: "backup-stale", text: `Mac backup is stale: last success ${Math.round(s.ageHours)} hours ago. Run: node scripts/mac-host/backup.mjs run` }];
}

module.exports = { STALE_HOURS, lastOk, summary, line, problems };
