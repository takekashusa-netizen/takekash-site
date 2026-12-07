#!/usr/bin/env node
// TakeKash nightly encrypted backup of the self-hosted site's data (customers, orders, jobs, keys, CRM, lists).
//   node scripts/mac-host/backup.mjs run                 back up now
//   node scripts/mac-host/backup.mjs restore <slot> <dir> download + decrypt slot (01-31 or "latest") into a NEW folder
//   node scripts/mac-host/backup.mjs install | uninstall  nightly at 03:17 (LaunchAgent)
// What: ~/.takekash/site-data + ~/.takekash/site.env, tar.gz, AES-256-GCM (key = scrypt of BACKUP_PASSPHRASE), uploaded
// to the backup bucket under its own key (BACKUP_* in ~/.takekash/site.env). Retention: 31 day-of-month slots that
// overwrite themselves, so about 30 days are always kept with no listing or deleting needed. The passphrase never
// leaves the Mac; keep a copy of it somewhere safe (without it the backups can't be opened).
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import { execFileSync, spawn } from "child_process";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const S3 = require("../../lib/s3.cjs");
const HOME = path.join(os.homedir(), ".takekash"), ENV = path.join(HOME, "site.env"), DATA = path.join(HOME, "site-data");
const MAGIC = Buffer.from("TKB1");

export function readEnv(file = ENV) {
  const out = {};
  try { for (const l of fs.readFileSync(file, "utf8").split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, ""); } } catch {}
  return out;
}
// Free by default: with no BACKUP_ENDPOINT, backups are written to a folder on this Mac (BACKUP_DIR, default
// ~/takekash-backups). Set BACKUP_ENDPOINT + bucket keys to send copies to paid cloud storage instead.
export function config(env) {
  const local = !env.BACKUP_ENDPOINT;
  const need = (local ? ["BACKUP_PASSPHRASE"] : ["BACKUP_ENDPOINT", "BACKUP_BUCKET", "BACKUP_KEY_ID", "BACKUP_SECRET", "BACKUP_PASSPHRASE"]).filter((k) => !env[k]);
  if (need.length) throw new Error(`missing in ${ENV}: ${need.join(", ")}`);
  if (env.BACKUP_PASSPHRASE.length < 16) throw new Error("BACKUP_PASSPHRASE must be at least 16 characters");
  const pass = env.BACKUP_PASSPHRASE;
  if (local) return { local: env.BACKUP_DIR || path.join(HOME, "takekash-backups"), s3: null, pass };
  return { local: null, s3: { endpoint: env.BACKUP_ENDPOINT, bucket: env.BACKUP_BUCKET, region: env.BACKUP_REGION || "auto", accessKeyId: env.BACKUP_KEY_ID, secretAccessKey: env.BACKUP_SECRET }, pass };
}
export function encrypt(buf, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), key = crypto.scryptSync(pass, salt, 32);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv), body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function decrypt(blob, pass) {
  if (!blob.subarray(0, 4).equals(MAGIC)) throw new Error("not a TakeKash backup");
  const salt = blob.subarray(4, 20), iv = blob.subarray(20, 32), tag = blob.subarray(32, 48), key = crypto.scryptSync(pass, salt, 32);
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(blob.subarray(48)), d.final()]);       // throws on a wrong passphrase or a damaged file
}
export const slot = (d = new Date()) => String(d.getDate()).padStart(2, "0");

// one place for writes and reads: a folder on the Mac, or the cloud bucket
// Streaming path (used by run): the archive never sits in memory. tar's output goes through AES-256-GCM into a file,
// in the same format encrypt() writes (MAGIC, salt, iv, tag, body; the tag is filled in last, at its fixed place),
// and the file is then uploaded from disk. Memory stays flat whatever the size of the data. This matters on Railway,
// where the site container is capped at 512 MB and the old whole-archive path (tar buffer + AES copies) crashed it.
function writeAll(fd, buf, pos) {
  let off = 0;
  while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off, pos + off);
}
export function encryptToFile(source, pass, outFile) {
  return (async () => {
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), key = crypto.scryptSync(pass, salt, 32);
    const c = crypto.createCipheriv("aes-256-gcm", key, iv);
    const fd = fs.openSync(outFile, "w", 0o600);
    try {
      writeAll(fd, Buffer.concat([MAGIC, salt, iv, Buffer.alloc(16)]), 0);   // tag slot (bytes 32-47) filled in at the end
      let pos = 48;
      for await (const chunk of source) { const out = c.update(chunk); writeAll(fd, out, pos); pos += out.length; }
      const last = c.final(); writeAll(fd, last, pos);
      writeAll(fd, c.getAuthTag(), 32);
    } finally { fs.closeSync(fd); }
    return fs.statSync(outFile).size;
  })();
}
// tar as a stream; `done` rejects if tar exits non-zero, so a failed archive is never uploaded
function tarStream(dir, files) {
  const child = spawn("tar", ["-czf", "-", "-C", dir, ...files], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  child.stderr.on("data", (d) => { if (err.length < 4000) err += d; });
  const done = new Promise((res, rej) => {
    child.on("error", rej);
    child.on("close", (code) => (code === 0 ? res() : rej(new Error(`tar exited ${code}${err ? ": " + err.trim() : ""}`))));
  });
  return { child, out: child.stdout, done };
}
// file -> local folder, or streamed to the bucket with its exact length (no buffering of the body)
async function putFile(cfg, key, file, size, fetcher) {
  if (cfg.local) { const f = path.join(cfg.local, key); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(file, f); fs.chmodSync(f, 0o600); return; }
  const r = await fetcher(S3.presign(cfg.s3, "PUT", key, { expires: 900 }), { method: "PUT", body: fs.createReadStream(file), duplex: "half", headers: { "Content-Length": String(size) } });
  if (!r.ok) throw new Error(`upload ${key} failed: HTTP ${r.status}`);
}
async function getObj(cfg, key, fetcher) {
  if (cfg.local) { const f = path.join(cfg.local, key); if (!fs.existsSync(f)) throw new Error(`download ${key} failed: not found in ${cfg.local}`); return fs.readFileSync(f); }
  const r = await fetcher(S3.presign(cfg.s3, "GET", key, { expires: 900 }));
  if (!r.ok) throw new Error(`download ${key} failed: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
export async function run({ env = readEnv(), dataDir = DATA, extra = [ENV], fetcher = fetch, now = new Date() } = {}) {
  const c = config(env);
  if (!fs.existsSync(dataDir)) throw new Error(`no data folder at ${dataDir}`);
  const files = [path.basename(dataDir), ...extra.filter((f) => fs.existsSync(f) && path.dirname(f) === path.dirname(dataDir)).map((f) => path.basename(f))];
  const s = slot(now), work = path.join(path.dirname(dataDir), ".backup-in-progress.tkb");   // next to the data, not in /tmp
  fs.rmSync(work, { force: true });
  try {
    const tar = tarStream(path.dirname(dataDir), files);
    let size;
    try { [size] = await Promise.all([encryptToFile(tar.out, c.pass, work), tar.done]); }
    catch (e) { try { tar.child.kill(); } catch {} throw e; }
    await putFile(c, `backups/site-data-${s}.tkb`, work, size, fetcher);
    await putFile(c, "backups/latest.tkb", work, size, fetcher);
    const line = `${now.toISOString()} backup ok: slot ${s}, ${(size / 1048576).toFixed(2)} MB\n`;
    try { fs.mkdirSync(HOME, { recursive: true }); fs.appendFileSync(path.join(HOME, "backup.log"), line); } catch {}
    return { slot: s, bytes: size };
  } finally { fs.rmSync(work, { force: true }); }
}
export async function restore(which, outDir, { env = readEnv(), fetcher = fetch } = {}) {
  const c = config(env);
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length) throw new Error(`${outDir} is not empty: restore into a new folder`);
  const key = which === "latest" ? "backups/latest.tkb" : `backups/site-data-${String(which).padStart(2, "0")}.tkb`;
  const tar = decrypt(await getObj(c, key, fetcher), c.pass);
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync("tar", ["-xzf", "-", "-C", outDir], { input: tar });
  return { restoredTo: outDir };
}
// One command for first-time setup: makes a passphrase if none is set (shown once: save it in a password manager,
// without it the backups cannot be decrypted), runs a backup, restores it into a temporary folder, checks every file
// matches the live data, removes the temporary copy, and turns on the nightly backup.
function treeHash(dir) {
  const h = crypto.createHash("sha256"), walk = (d, rel = "") => {
    for (const n of fs.readdirSync(d).sort()) {
      const f = path.join(d, n), r = path.join(rel, n), st = fs.statSync(f);
      if (st.isDirectory()) walk(f, r); else { h.update(r + "\0"); h.update(fs.readFileSync(f)); }
    }
  };
  walk(dir); return h.digest("hex");
}
export function setEnvLine(text, key, value) {
  const lines = String(text || "").split("\n"); let hit = false;
  const out = lines.map((l) => (new RegExp(`^\\s*${key}\\s*=`).test(l) ? ((hit = true), `${key}=${value}`) : l));
  while (out.length && out[out.length - 1] === "") out.pop();
  if (!hit) out.push(`${key}=${value}`);
  return out.join("\n") + "\n";
}
export async function setup({ envFile = ENV, dataDir = DATA, extra = [ENV], now = new Date(), log = console.log, schedule = true } = {}) {
  let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  let env = readEnv(envFile), made = null;
  if (!env.BACKUP_PASSPHRASE || env.BACKUP_PASSPHRASE.length < 16) {
    made = crypto.randomBytes(24).toString("base64url");
    fs.mkdirSync(path.dirname(envFile), { recursive: true });
    fs.writeFileSync(envFile, setEnvLine(text, "BACKUP_PASSPHRASE", made), { mode: 0o600 }); fs.chmodSync(envFile, 0o600);
    env = readEnv(envFile);
    log(`New backup passphrase (shown once, save it in your password manager now):\n\n    ${made}\n`);
  }
  const r = await run({ env, dataDir, extra: extra.filter((f) => f !== envFile || fs.existsSync(f)), now });
  log(`backup ok: slot ${r.slot}, ${(r.bytes / 1048576).toFixed(2)} MB`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "takekash-restore-check-"));
  try {
    const out = path.join(tmp, "r");
    await restore("latest", out, { env });
    const same = treeHash(path.join(out, path.basename(dataDir))) === treeHash(dataDir);
    if (!same) throw new Error("restore check failed: restored files differ from the live data");
    log("restore test ok: every file matches");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }      // plaintext copy never left behind
  if (schedule) install();
  return { madePassphrase: !!made, slot: r.slot };
}
function install() {
  const label = "com.takekash.backup", plist = path.join(os.homedir(), "Library/LaunchAgents", `${label}.plist`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${process.execPath}</string><string>${path.resolve(process.argv[1])}</string><string>run</string></array>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>17</integer></dict>
<key>StandardErrorPath</key><string>${path.join(HOME, "backup.log")}</string></dict></plist>`;
  fs.mkdirSync(path.dirname(plist), { recursive: true }); fs.writeFileSync(plist, xml);
  const uid = String(process.getuid());
  try { execFileSync("launchctl", ["bootout", `gui/${uid}`, plist], { stdio: "ignore" }); } catch {}
  execFileSync("launchctl", ["bootstrap", `gui/${uid}`, plist]);
  console.log("nightly backup on (03:17). Run one now: node scripts/mac-host/backup.mjs run");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === "run") console.log(await run());
    else if (cmd === "restore") console.log(await restore(a || "latest", b || path.join(os.homedir(), `takekash-restore-${Date.now()}`)));
    else if (cmd === "install") install();
    else if (cmd === "setup") await setup();
    else if (cmd === "uninstall") { const p = path.join(os.homedir(), "Library/LaunchAgents/com.takekash.backup.plist"); try { execFileSync("launchctl", ["bootout", `gui/${process.getuid()}`, p]); } catch {} fs.rmSync(p, { force: true }); console.log("removed"); }
    else console.log("usage: backup.mjs setup | run | restore <slot|latest> [dir] | install | uninstall");
  } catch (e) { console.error("backup error:", e.message); process.exit(1); }
}
