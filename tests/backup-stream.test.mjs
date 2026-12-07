// node tests/backup-stream.test.mjs — streaming backup: a 120 MB archive goes up as 16 MB multipart parts, no file on disk, flat memory
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { execFileSync } from "child_process"; import { pipeline } from "stream/promises";
import * as B from "../scripts/mac-host/backup.mjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
// peak resident memory of this process so far, in bytes (macOS reports bytes, Linux kilobytes)
const peakRss = () => process.resourceUsage().maxRSS * (process.platform === "darwin" ? 1 : 1024);
const PART = 16 * 1048576;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bk-stream-"));
const data = path.join(tmp, "site-data"); fs.mkdirSync(path.join(data, "orders"), { recursive: true });
// the big file is written by a child process, so this process never holds it in memory
execFileSync("sh", ["-c", `head -c 120000000 /dev/urandom > "${path.join(data, "orders", "big.bin")}"`]);
fs.writeFileSync(path.join(data, "orders", "small.json"), '{"n":1}');

// fake S3 that keeps parts on disk (so this process stays small): initiate, part, complete, abort, get
const bucketDir = path.join(tmp, "bucket"); fs.mkdirSync(bucketDir);
const partSizes = {};
const fetcher = async (url, opt = {}) => {
  const u = new URL(url), k = u.pathname.replace(/^\/bk\//, ""), q = u.searchParams, method = opt.method || "GET";
  const dir = (id) => path.join(bucketDir, `_upload_${id}`);
  const reply = (ok, status, text = "", headers = {}) => ({ ok, status, text: async () => text, headers: { get: (n) => headers[n.toLowerCase()] ?? null } });
  if (method === "POST" && q.has("uploads")) { const id = crypto.randomBytes(6).toString("hex"); fs.mkdirSync(dir(id)); fs.writeFileSync(path.join(dir(id), "key"), k); return reply(true, 200, `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`); }
  if (method === "PUT" && q.has("partNumber")) {
    const id = q.get("uploadId"), n = q.get("partNumber");
    await pipeline(opt.body instanceof Buffer ? (async function* () { yield opt.body; })() : opt.body, fs.createWriteStream(path.join(dir(id), String(n).padStart(6, "0"))));
    const got = fs.statSync(path.join(dir(id), String(n).padStart(6, "0"))).size;
    if (got !== Number(opt.headers["Content-Length"])) return reply(false, 400);
    (partSizes[id] ||= []).push(got);
    return reply(true, 200, "", { etag: `"${id}-${n}"` });
  }
  if (method === "POST" && q.has("uploadId")) {
    const id = q.get("uploadId"), listed = [...String(opt.body).matchAll(/<ETag>([^<]+)<\/ETag>/g)].map((m) => m[1]);
    const parts = fs.readdirSync(dir(id)).filter((f) => /^\d+$/.test(f)).sort();
    if (listed.length !== parts.length || listed.some((e, i) => e !== `"${id}-${i + 1}"`)) return reply(false, 400);
    const final = path.join(bucketDir, k.replace(/\//g, "__")); fs.writeFileSync(final, "");
    for (const p of parts) await pipeline(fs.createReadStream(path.join(dir(id), p)), fs.createWriteStream(final, { flags: "a" }));   // streamed, not read whole
    fs.rmSync(dir(id), { recursive: true, force: true });
    return reply(true, 200, "<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
  }
  if (method === "DELETE" && q.has("uploadId")) { fs.rmSync(dir(q.get("uploadId")), { recursive: true, force: true }); return reply(true, 204); }
  if (method === "GET") { const f = path.join(bucketDir, k.replace(/\//g, "__")); if (!fs.existsSync(f)) return { ok: false, status: 404 }; return { ok: true, status: 200, arrayBuffer: async () => fs.readFileSync(f) }; }
  return reply(false, 400);
};
const env = { BACKUP_ENDPOINT: "https://s3.example.test", BACKUP_BUCKET: "bk", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: "stream-test-passphrase-123456" };

const before = peakRss();
const r = await B.run({ env, dataDir: data, extra: [], fetcher, now: new Date(2026, 11, 3) });
const grew = peakRss() - before;
ok(r.slot === "03" && r.bytes > 100e6, `backed up ${(r.bytes / 1048576).toFixed(0)} MB to the day slot`);
const uploadsSeen = Object.values(partSizes);
ok(uploadsSeen.length === 2 && uploadsSeen.every((sizes) => sizes.length >= 7 && sizes.slice(0, -1).every((s) => s === PART) && sizes.at(-1) <= PART), `each of the 2 keys sent ${uploadsSeen[0]?.length} parts, all 16 MB except the last`);
ok(grew < 100e6, `peak memory grew ${(grew / 1048576).toFixed(0)} MB while backing up 114 MB (limit 100 MB; a whole-archive run grows about 4x the data)`);
ok(fs.readFileSync(path.join(bucketDir, "backups__latest.tkb")).equals(fs.readFileSync(path.join(bucketDir, "backups__site-data-03.tkb"))), "latest and the day slot are identical");
ok(!fs.readdirSync(tmp).some((n) => n.startsWith(".backup-in-progress")), "no archive file left on disk");
const out = path.join(tmp, "restored");
await B.restore("latest", out, { env, fetcher });
ok(sha(path.join(out, "site-data", "orders", "big.bin")) === sha(path.join(data, "orders", "big.bin")), "restored 120 MB file matches byte for byte");
ok(fs.readFileSync(path.join(out, "site-data", "orders", "small.json"), "utf8") === '{"n":1}', "restored small file matches");
let threw = ""; try { await B.run({ env, dataDir: path.join(tmp, "missing"), extra: [], fetcher }); } catch (e) { threw = e.message; }
ok(/no data folder/.test(threw), "missing data folder refused before any upload");
console.log(`\n${pass} checks passed (backup-stream)`);
