#!/usr/bin/env node
// TakeKash nightly encrypted backup of the self-hosted site's data (customers, orders, jobs, keys, CRM, lists).
//   node scripts/mac-host/backup.mjs run                 back up now
//   node scripts/mac-host/backup.mjs restore <slot> <dir> download + decrypt slot (01-31 or "latest") into a NEW folder
//   node scripts/mac-host/backup.mjs install | uninstall  nightly at 03:17 (LaunchAgent)
// What: ~/.takekash/site-data + ~/.takekash/site.env, tar.gz, AES-256-GCM (key = scrypt of BACKUP_PASSPHRASE), uploaded
// to the backup bucket under its own key (BACKUP_* in ~/.takekash/site.env). Retention: 31 day-of-month slots that
// overwrite themselves, so about 30 days are always kept with no listing or deleting needed. The passphrase never
// leaves the Mac; keep a copy of it somewhere safe (without it the backups can't be opened).
// Streaming: the archive is never held whole. tar output is encrypted chunk by chunk and sent to the bucket as S3
// multipart parts (16 MB each), so memory and disk stay flat whatever the size of the data. Railway's volume is
// nearly full and its container is capped at 512 MB, so nothing is written to disk there. A local folder (the Mac)
// gets one file, copied to both keys.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import { execFileSync, spawn } from "child_process";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const S3 = require("../../lib/s3.cjs");
const HOME = path.join(os.homedir(), ".takekash"), ENV = path.join(HOME, "site.env"), DATA = path.join(HOME, "site-data");
const MAGIC = Buffer.from("TKB1");    // whole-archive layout (encrypt): the tag sits before the body
const MAGIC2 = Buffer.from("TKB2");   // streaming layout (run): the tag comes last, after the body
const PART = 16 * 1048576;            // S3 multipart part size (every part but the last must be at least 5 MB)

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
  if (blob.length < 48) throw new Error("not a TakeKash backup");
  if (blob.subarray(0, 4).equals(MAGIC2)) {                                   // streaming layout: tag in the last 16 bytes
    const salt = blob.subarray(4, 20), iv = blob.subarray(20, 32), tag = blob.subarray(blob.length - 16), key = crypto.scryptSync(pass, salt, 32);
    const d = crypto.createDecipheriv("aes-256-gcm", key, iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(blob.subarray(32, blob.length - 16)), d.final()]);   // throws on a wrong passphrase or a damaged file
  }
  if (!blob.subarray(0, 4).equals(MAGIC)) throw new Error("not a TakeKash backup");
  const salt = blob.subarray(4, 20), iv = blob.subarray(20, 32), tag = blob.subarray(32, 48), key = crypto.scryptSync(pass, salt, 32);
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(blob.subarray(48)), d.final()]);       // throws on a wrong passphrase or a damaged file
}
export const slot = (d = new Date()) => String(d.getDate()).padStart(2, "0");

// Streaming encryption (TKB2): header (MAGIC2, salt, iv), the encrypted archive, then the GCM tag. Chunks are yielded as
// they are made, so nothing is held whole.
async function* encryptChunks(source, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), key = crypto.scryptSync(pass, salt, 32);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  yield Buffer.concat([MAGIC2, salt, iv]);
  for await (const chunk of source) { const out = c.update(chunk); if (out.length) yield out; }
  const last = c.final(); if (last.length) yield last;
  yield c.getAuthTag();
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
// Cuts the encrypted stream into PART-sized pieces. Each piece goes to every sink before the next one is filled.
async function sendParts(chunks, sinks) {
  const buf = Buffer.allocUnsafe(PART); let len = 0, n = 0, total = 0;
  const flush = async () => { const piece = buf.subarray(0, len); n++; for (const s of sinks) await s.part(n, piece); len = 0; };
  for await (const chunk of chunks) {
    let off = 0;
    while (off < chunk.length) {
      const take = Math.min(PART - len, chunk.length - off);
      chunk.copy(buf, len, off, off + take); len += take; off += take; total += take;
      if (len === PART) await flush();
    }
  }
  if (len > 0 || n === 0) await flush();
  return total;
}
// A cloud object written as an S3 multipart upload: start, one part at a time, complete (or abort on failure).
function s3Sink(cfg, key, fetcher) {
  let uploadId = null; const etags = [];
  const check = (r, what) => { if (!r.ok) throw new Error(`${what} failed: HTTP ${r.status}`); };
  return {
    async start() {
      const r = await fetcher(S3.presign(cfg, "POST", key, { expires: 900, query: { uploads: "" } }), { method: "POST" });
      check(r, `start upload ${key}`);
      uploadId = String(await r.text()).match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
      if (!uploadId) throw new Error(`start upload ${key}: no upload id`);
    },
    async part(n, piece) {
      const r = await fetcher(S3.presign(cfg, "PUT", key, { expires: 900, query: { partNumber: String(n), uploadId } }), { method: "PUT", body: piece, headers: { "Content-Length": String(piece.length) } });
      check(r, `upload ${key} part ${n}`);
      etags[n - 1] = r.headers.get("etag");
      await r.arrayBuffer?.().catch(() => {});                                   // drain the reply so the connection is reused
    },
    async finish() {
      const xml = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      const r = await fetcher(S3.presign(cfg, "POST", key, { expires: 900, query: { uploadId } }), { method: "POST", body: xml });
      check(r, `complete upload ${key}`);
      if (/<Error>/.test(String(await r.text()))) throw new Error(`complete upload ${key}: the bucket reported an error`);
    },
    async abort() {
      if (uploadId) await fetcher(S3.presign(cfg, "DELETE", key, { expires: 900, query: { uploadId } }), { method: "DELETE" }).catch(() => {});
    },
  };
}
// The same parts written to one local file (the Mac's folder), appended in order.
function fileSink(file) {
  let fd = null;
  return {
    async start() { fd = fs.openSync(file, "w", 0o600); },
    async part(n, piece) { let off = 0; while (off < piece.length) off += fs.writeSync(fd, piece, off, piece.length - off); },
    async finish() { fs.closeSync(fd); fd = null; },
    async abort() { if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; } },
  };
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
  const s = slot(now), keys = [`backups/site-data-${s}.tkb`, "backups/latest.tkb"];
  const work = c.local ? path.join(c.local, ".backup-in-progress.tkb") : null;
  const sinks = c.local ? [fileSink(work)] : keys.map((k) => s3Sink(c.s3, k, fetcher));
  const tar = tarStream(path.dirname(dataDir), files);
  try {
    if (c.local) fs.mkdirSync(c.local, { recursive: true });
    for (const sk of sinks) await sk.start();
    const [total] = await Promise.all([sendParts(encryptChunks(tar.out, c.pass), sinks), tar.done]);
    for (const sk of sinks) await sk.finish();
    if (c.local) for (const key of keys) { const f = path.join(c.local, key); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(work, f); fs.chmodSync(f, 0o600); }
    const line = `${now.toISOString()} backup ok: slot ${s}, ${(total / 1048576).toFixed(2)} MB\n`;
    try { fs.mkdirSync(HOME, { recursive: true }); fs.appendFileSync(path.join(HOME, "backup.log"), line); } catch {}
    return { slot: s, bytes: total };
  } catch (e) {
    try { tar.child.kill(); } catch {}
    for (const sk of sinks) await sk.abort().catch(() => {});
    throw e;
  } finally { if (work) fs.rmSync(work, { force: true }); }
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
