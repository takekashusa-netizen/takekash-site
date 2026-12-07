// node tests/backup-stream.test.mjs — streaming backup: a 120 MB archive goes up without being held in memory
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { execFileSync } from "child_process"; import { pipeline } from "stream/promises";
import * as B from "../scripts/mac-host/backup.mjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
// peak resident memory of this process so far, in bytes (macOS reports bytes, Linux kilobytes)
const peakRss = () => process.resourceUsage().maxRSS * (process.platform === "darwin" ? 1 : 1024);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bk-stream-"));
const data = path.join(tmp, "site-data"); fs.mkdirSync(path.join(data, "orders"), { recursive: true });
// the big file is written by a child process, so this process never holds it in memory
execFileSync("sh", ["-c", `head -c 120000000 /dev/urandom > "${path.join(data, "orders", "big.bin")}"`]);
fs.writeFileSync(path.join(data, "orders", "small.json"), '{"n":1}');
const bucketDir = path.join(tmp, "bucket"); fs.mkdirSync(bucketDir);
const fetcher = async (url, opt = {}) => {
  const k = new URL(url).pathname.replace(/^\/bk\//, ""), f = path.join(bucketDir, k.replace(/\//g, "__"));
  if ((opt.method || "GET") === "PUT") {
    await pipeline(opt.body, fs.createWriteStream(f));
    return fs.statSync(f).size === Number(opt.headers["Content-Length"]) ? { ok: true, status: 200 } : { ok: false, status: 400 };
  }
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  return { ok: true, status: 200, arrayBuffer: async () => fs.readFileSync(f) };
};
const env = { BACKUP_ENDPOINT: "https://s3.example.test", BACKUP_BUCKET: "bk", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: "stream-test-passphrase-123456" };

const before = peakRss();
const r = await B.run({ env, dataDir: data, extra: [], fetcher, now: new Date(2026, 11, 3) });
const grew = peakRss() - before;
ok(r.slot === "03" && r.bytes > 100e6, `backed up ${(r.bytes / 1048576).toFixed(0)} MB to the day slot`);
ok(grew < 60e6, `peak memory grew ${(grew / 1048576).toFixed(0)} MB while backing up (limit 60 MB)`);
ok(fs.readFileSync(path.join(bucketDir, "backups__latest.tkb")).equals(fs.readFileSync(path.join(bucketDir, "backups__site-data-03.tkb"))), "latest and the day slot are identical");
ok(!fs.existsSync(path.join(tmp, ".backup-in-progress.tkb")), "temporary archive removed after upload");
const out = path.join(tmp, "restored");
await B.restore("latest", out, { env, fetcher });
ok(sha(path.join(out, "site-data", "orders", "big.bin")) === sha(path.join(data, "orders", "big.bin")), "restored 120 MB file matches byte for byte");
ok(fs.readFileSync(path.join(out, "site-data", "orders", "small.json"), "utf8") === '{"n":1}', "restored small file matches");
let threw = ""; try { await B.run({ env, dataDir: path.join(tmp, "missing"), extra: [], fetcher }); } catch (e) { threw = e.message; }
ok(/no data folder/.test(threw), "missing data folder refused before any upload");
console.log(`\n${pass} checks passed (backup-stream)`);
