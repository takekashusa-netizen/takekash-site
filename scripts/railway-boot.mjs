// TakeKash on Railway, no Mac: restore the Mac's data once from the bucket, load its settings, run the site.
import fs from "node:fs"; import path from "node:path"; import { execFileSync, spawn } from "node:child_process"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const APP = process.env.APP_DIR || "/app"; const S3 = require(APP + "/lib/s3.cjs");
const ROOT = process.env.DATA_ROOT || "/data", DATA = path.join(ROOT, "site-data"), ENVF = path.join(ROOT, "site.env"), KEY = "migrate/site-move.tgz";
const b = { endpoint: process.env.MOVE_ENDPOINT, bucket: process.env.MOVE_BUCKET, region: process.env.MOVE_REGION || "auto", accessKeyId: process.env.MOVE_KEY_ID, secretAccessKey: process.env.MOVE_SECRET };
async function restoreOnce() {
  if (fs.existsSync(path.join(DATA, ".moved-from-mac"))) return console.log("boot: data already restored");
  if (!b.endpoint || !b.accessKeyId) return console.log("boot: no bucket settings, skipping restore");
  const r = await fetch(S3.presign(b, "GET", KEY, { expires: 600 }));
  if (r.status === 404 || r.status === 403) return console.log(`boot: no move file in the bucket yet (HTTP ${r.status})`);
  if (!r.ok) throw new Error(`boot: download failed HTTP ${r.status}`);
  const tgz = Buffer.from(await r.arrayBuffer()), tmp = path.join(ROOT, ".restore-tmp");
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  execFileSync("tar", ["-xzf", "-", "-C", tmp], { input: tgz });
  if (!fs.existsSync(path.join(tmp, "site-data"))) throw new Error("boot: move file has no site-data folder");
  if (fs.existsSync(DATA)) fs.renameSync(DATA, path.join(ROOT, `site-data.before-move-${Date.now()}`));
  fs.renameSync(path.join(tmp, "site-data"), DATA);
  if (fs.existsSync(path.join(tmp, "site.env"))) fs.renameSync(path.join(tmp, "site.env"), ENVF);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(DATA, ".moved-from-mac"), new Date().toISOString());
  await fetch(S3.presign(b, "DELETE", KEY, { expires: 600 }), { method: "DELETE" }).catch(() => {});   // don't leave secrets in the bucket
  console.log(`boot: restored ${(tgz.length / 1048576).toFixed(2)} MB from the Mac and removed the move file`);
}
function readEnv(f) {
  const out = {}; if (!fs.existsSync(f)) return out;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/); if (!m) continue;
    let v = m[2]; if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
try { await restoreOnce(); } catch (e) { console.error(String(e)); }
if (process.env.EXPORT_ON_BOOT === "1" && b.endpoint && b.accessKeyId && fs.existsSync(DATA)) {
  try {
    const out = execFileSync("tar", ["-czf", "-", "-C", ROOT, "site-data"], { maxBuffer: 1 << 30 });
    const r = await fetch(S3.presign(b, "PUT", "migrate/railway-export.tgz", { expires: 600 }), { method: "PUT", body: out });
    console.log(`boot: export for the Mac ${r.ok ? "uploaded" : "FAILED HTTP " + r.status} (${(out.length / 1048576).toFixed(2)} MB)`);
  } catch (e) { console.error("boot: export failed " + e); }
}
const macEnv = readEnv(ENVF);
for (const k of ["PORT", "HOST", "DATA_DIR"]) delete macEnv[k];
const env = { ...macEnv, ...process.env, DATA_DIR: DATA, HOST: "0.0.0.0", PORT: process.env.PORT || "8080", SCHEDULER: process.env.SCHEDULER || "on" };
fs.mkdirSync(DATA, { recursive: true });
console.log(`boot: starting site from Railway (${Object.keys(macEnv).length} settings from the Mac)`);

// Nightly encrypted backup of the live data while the site runs in the cloud (same format and passphrase as the
// Mac's backups, so `node scripts/mac-host/backup.mjs restore latest <dir>` works on the Mac with the bucket keys).
// Goes to BACKUP_* if set, else the move bucket under backups/. Off (logged) without BACKUP_PASSPHRASE.
const benv = { ...macEnv, ...process.env };
if (!benv.BACKUP_ENDPOINT && b.endpoint) Object.assign(benv, { BACKUP_ENDPOINT: b.endpoint, BACKUP_BUCKET: b.bucket, BACKUP_REGION: b.region, BACKUP_KEY_ID: b.accessKeyId, BACKUP_SECRET: b.secretAccessKey });
// What happened last, for the site to read (lib/backup-live.cjs): Backup Keeper in KashTown, the health email and the hand-off board.
const STATE = path.join(ROOT, ".backup-state.json");
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return {}; } };
const saveState = (x) => { try { fs.writeFileSync(STATE + ".tmp", JSON.stringify({ ...readState(), ...x })); fs.renameSync(STATE + ".tmp", STATE); } catch (e) { console.error("backup state not saved:", e.message); } };
const countFiles = (dir) => { let n = 0; try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1; } catch {} return n; };
// Every backup is opened again from the bucket and must hold at least 90% of the files that are live now.
async function verifyNow() {
  try {
    const { verify } = await import(APP + "/scripts/backup-verify.mjs"), v = await verify("latest", { env: benv }), live = countFiles(DATA);
    if (v.files < live * 0.9) throw new Error(`backup holds ${v.files} files but the site has ${live}`);
    saveState({ verifiedAt: new Date().toISOString(), files: v.files, bytes: v.bytes, sha256: v.sha256, error: "" });
    console.log(`backup verified: opens and lists ${v.files} files (${live} live)`);
  } catch (e) { const m = String(e && e.message || e).slice(0, 200); saveState({ error: `check failed: ${m}`, errorAt: new Date().toISOString() }); console.error("backup check FAILED:", m); }
}
let backingUp = false;
async function backupNow() {
  if (backingUp) return; backingUp = true;
  try {
    const { run } = await import(APP + "/scripts/mac-host/backup.mjs");
    const r = await run({ env: benv, dataDir: DATA, extra: [ENVF] });
    const peakMb = (process.resourceUsage().maxRSS / 1024).toFixed(0);   // streaming keeps this flat; watch it in the logs
    console.log(`backup ok: slot ${r.slot}, ${(r.bytes / 1048576).toFixed(2)} MB, peak memory ${peakMb} MB`);
    fs.writeFileSync(path.join(ROOT, ".last-backup"), String(Date.now()));
    saveState({ at: new Date().toISOString() });
    await verifyNow();
  } catch (e) { const m = String(e && e.message || e); saveState({ error: `backup failed: ${m.slice(0, 200)}`, errorAt: new Date().toISOString() }); console.error("backup FAILED:", m); }
  finally { backingUp = false; }
}
// The last backup has not been proven yet (first boot with this check, or the check was interrupted): prove it without making a new one.
const unproven = () => { const s = readState(), at = lastBackup(); return at && !(Date.parse(s.verifiedAt || "") >= at && s.sha256); };
const tend = async () => { if (Date.now() - lastBackup() > 20 * 3600e3) return backupNow(); if (!backingUp && unproven()) { backingUp = true; try { saveState({ at: new Date(lastBackup()).toISOString() }); await verifyNow(); } finally { backingUp = false; } } };
// On the free plan the host sleeps when idle (timers pause), so also back up on every wake if the last one is >20 h old.
const lastBackup = () => { try { return Number(fs.readFileSync(path.join(ROOT, ".last-backup"), "utf8")) || 0; } catch { return 0; } };
// The old backup held the whole archive in memory (tar output plus AES copies): about 4.6x the data size at peak, against
// a 512 MB container cap. That crashed the site about 90 s after every boot (restart loop, 2026-12-06).
// The backup now streams: tar -> AES-GCM -> S3 multipart parts of 16 MB, with no file written on the volume. Memory grows
// about 60 MB whatever the data size (measured at 120 MB and 300 MB). BACKUP_ON_RAILWAY=on turns on the nightly backup.
// BACKUP_NOW=on runs one backup about a minute after boot, to check a deploy; remove it afterwards.
const backupForced = String(benv.BACKUP_ON_RAILWAY || "").trim().toLowerCase() === "on";
if (benv.BACKUP_PASSPHRASE && String(benv.BACKUP_NOW || "").trim().toLowerCase() === "on") {
  setTimeout(backupNow, 60e3);
  console.log("backup: one run at boot (BACKUP_NOW=on)");
}
if (benv.BACKUP_PASSPHRASE && backupForced) {
  setTimeout(tend, 90e3);
  setInterval(tend, 15 * 60e3);   // a failed backup or check is tried again every 15 minutes
  console.log("backup: on (BACKUP_ON_RAILWAY=on)");
}
else if (benv.BACKUP_PASSPHRASE) console.log("backup: off on Railway, the in-process backup needs more memory than the 512 MB limit (set BACKUP_ON_RAILWAY=on to force it)");
else console.log("backup: off (add BACKUP_PASSPHRASE to the site settings to turn on nightly backups)");
const p = spawn(process.execPath, ["server/server.mjs"], { cwd: APP, env, stdio: "inherit" });
// A stop we asked for (deploy replacing this container) is a clean exit, not a crash.
let stopping = false;
p.on("exit", (c, sig) => process.exit(stopping ? 0 : (c ?? (sig ? 1 : 1))));
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { stopping = true; p.kill(s); });
