// Proof that a stored backup opens: download it, decrypt it and list the archive as it streams, writing nothing to disk. The GCM tag at
// the end fails on a wrong passphrase or one changed byte. Returns the number of files and the SHA-256 of the stored copy, so a backup that opens but is empty is caught too.
//   node scripts/backup-verify.mjs [latest|01-31]
import fs from "fs"; import path from "path"; import crypto from "crypto"; import { spawn } from "child_process"; import { createRequire } from "module";
import { config, readEnv } from "./mac-host/backup.mjs";
const S3 = createRequire(import.meta.url)("../lib/s3.cjs"), MAGIC2 = Buffer.from("TKB2");
export async function verify(which = "latest", { env = readEnv(), fetcher = fetch } = {}) {
  const c = config(env), key = which === "latest" ? "backups/latest.tkb" : `backups/site-data-${String(which).padStart(2, "0")}.tkb`;
  let source;
  if (c.local) source = fs.createReadStream(path.join(c.local, key));
  else { const r = await fetcher(S3.presign(c.s3, "GET", key, { expires: 900 })); if (!r.ok) throw new Error(`download ${key} failed: HTTP ${r.status}`); source = r.body || [Buffer.from(await r.arrayBuffer())]; }
  const tar = spawn("tar", ["-tzf", "-"], { stdio: ["pipe", "pipe", "ignore"] });
  const sum = crypto.createHash("sha256"); let files = 0, line = "", bytes = 0, d = null, held = Buffer.alloc(0), spawnErr = null;
  tar.stdout.on("data", (b) => { const p = (line + b).split("\n"); line = p.pop(); files += p.filter((n) => n && !n.endsWith("/")).length; });
  tar.stdin.on("error", () => {}); tar.on("error", (e) => { spawnErr = e; });
  const closed = new Promise((res) => tar.on("close", res));
  try {
    for await (const chunk of source) {
      bytes += chunk.length; sum.update(chunk); held = Buffer.concat([held, chunk]);
      if (!d) {
        if (held.length < 32) continue;
        if (!held.subarray(0, 4).equals(MAGIC2)) throw new Error("not a TakeKash backup");
        d = crypto.createDecipheriv("aes-256-gcm", crypto.scryptSync(c.pass, held.subarray(4, 20), 32), held.subarray(20, 32)); held = held.subarray(32);
      }
      if (held.length > 16) { const out = d.update(held.subarray(0, held.length - 16)); held = Buffer.from(held.subarray(held.length - 16)); if (out.length && !tar.stdin.write(out) && tar.exitCode === null) await Promise.race([new Promise((r) => tar.stdin.once("drain", r)), closed]); }
    }
    if (!d || held.length !== 16) throw new Error("backup is cut short");
    d.setAuthTag(held); tar.stdin.end(d.final());
  } catch (e) { tar.kill(); throw new Error(/auth|unsupported state/i.test(e.message) ? "backup does not open: wrong passphrase or damaged file" : e.message); }
  const code = await closed; if (spawnErr) throw spawnErr;
  if (code !== 0) throw new Error(`archive is damaged (tar exited ${code})`);
  if (!files) throw new Error("backup is empty");
  return { files, bytes, sha256: sum.digest("hex") };
}
if (import.meta.url === `file://${process.argv[1]}`) verify(process.argv[2] || "latest").then(console.log, (e) => { console.error("backup check failed:", e.message); process.exit(1); });
