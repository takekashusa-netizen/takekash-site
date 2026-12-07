// node tests/backup.test.mjs — encrypted backup: round trip, wrong passphrase, slots, streamed multipart upload + restore through a fake bucket
import fs from "fs"; import os from "os"; import path from "path";
import * as B from "../scripts/mac-host/backup.mjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const P = "correct horse battery staple!!";
const blob = B.encrypt(Buffer.from("orders + customers"), P);
ok(B.decrypt(blob, P).toString() === "orders + customers" && !blob.includes(Buffer.from("customers")), "AES-256-GCM round trip; nothing readable in the file");
let bad = false; try { B.decrypt(blob, "wrong passphrase 123456"); } catch { bad = true; } ok(bad, "wrong passphrase refused");
ok(B.slot(new Date(2026, 10, 3)) === "03" && B.slot(new Date(2026, 11, 31)) === "31", "day-of-month slots (about 30 days kept)");
let threw = ""; try { B.config({ BACKUP_ENDPOINT: "x" }); } catch (e) { threw = e.message; } ok(/BACKUP_BUCKET/.test(threw), "missing settings named");
try { B.config({ BACKUP_ENDPOINT: "https://s3.x", BACKUP_BUCKET: "b", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: "short" }); threw = ""; } catch (e) { threw = e.message; } ok(/16/.test(threw), "short passphrase refused");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bk-")), data = path.join(tmp, "site-data"); fs.mkdirSync(path.join(data, "orders"), { recursive: true });
fs.writeFileSync(path.join(data, "orders", "o1.json"), '{"paid":true}'); fs.writeFileSync(path.join(tmp, "site.env"), "STRIPE_SECRET_KEY=sk_test_x\n");

// fake S3: single PUT, multipart (initiate, part, complete, abort) and GET, enough for the backup and the restore
const readBody = async (b) => { if (Buffer.isBuffer(b)) return b; if (typeof b === "string") return Buffer.from(b); const parts = []; for await (const c of b) parts.push(Buffer.from(c)); return Buffer.concat(parts); };
const bucket = {}, uploads = {}, reply = (ok, status, text = "", headers = {}) => ({ ok, status, text: async () => text, arrayBuffer: async () => Buffer.from(text), headers: { get: (n) => headers[n.toLowerCase()] ?? null } });
const fetcher = async (url, opt = {}) => {
  const u = new URL(url), k = u.pathname.replace(/^\/bk\//, ""), q = u.searchParams, method = opt.method || "GET";
  if (method === "POST" && q.has("uploads")) { const id = `up${Object.keys(uploads).length + 1}`; uploads[id] = { key: k, parts: [] }; return reply(true, 200, `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`); }
  if (method === "PUT" && q.has("partNumber")) { const up = uploads[q.get("uploadId")], n = Number(q.get("partNumber")); if (!up) return reply(false, 404); up.parts[n - 1] = await readBody(opt.body); return reply(true, 200, "", { etag: `"p${n}"` }); }
  if (method === "POST" && q.has("uploadId")) {
    const up = uploads[q.get("uploadId")]; if (!up) return reply(false, 404);
    const listed = [...String(opt.body).matchAll(/<ETag>([^<]+)<\/ETag>/g)].map((m) => m[1]);
    if (listed.length !== up.parts.length || listed.some((e, i) => e !== `"p${i + 1}"`)) return reply(false, 400);
    bucket[up.key] = Buffer.concat(up.parts); delete uploads[q.get("uploadId")]; return reply(true, 200, "<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
  }
  if (method === "DELETE" && q.has("uploadId")) { delete uploads[q.get("uploadId")]; return reply(true, 204); }
  if (method === "PUT") { bucket[k] = await readBody(opt.body); return reply(true, 200); }
  if (method === "GET") return bucket[k] ? { ok: true, status: 200, arrayBuffer: async () => bucket[k] } : { ok: false, status: 404 };
  return reply(false, 400);
};
const env = { BACKUP_ENDPOINT: "https://s3.us-west-004.backblazeb2.com", BACKUP_BUCKET: "bk", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: P };
const r = await B.run({ env, dataDir: data, extra: [path.join(tmp, "site.env")], fetcher, now: new Date(2026, 10, 30) });
ok(r.slot === "30" && bucket["backups/site-data-30.tkb"] && bucket["backups/latest.tkb"], "uploads the day slot and latest");
ok(bucket["backups/latest.tkb"].equals(bucket["backups/site-data-30.tkb"]) && Object.keys(uploads).length === 0, "both keys hold the same archive; no upload left open");
ok(bucket["backups/latest.tkb"].subarray(0, 4).toString() === "TKB2" && !bucket["backups/latest.tkb"].includes(Buffer.from("STRIPE")), "streamed backup is encrypted (TKB2, no plaintext)");
const out = path.join(tmp, "restored"); await B.restore("latest", out, { env, fetcher });
ok(fs.readFileSync(path.join(out, "site-data", "orders", "o1.json"), "utf8") === '{"paid":true}' && fs.existsSync(path.join(out, "site.env")), "restore brings back data and settings");
threw = ""; try { await B.restore("latest", out, { env, fetcher }); } catch (e) { threw = e.message; } ok(/not empty/.test(threw), "never restores over existing files");
const tampered = Buffer.from(bucket["backups/latest.tkb"]); tampered[100] ^= 1;
bad = false; try { B.decrypt(tampered, P); } catch { bad = true; } ok(bad, "a changed byte in a streamed backup is refused");
// the older whole-archive layout (TKB1) still opens, so existing Mac backups restore
const legacy = B.encrypt(Buffer.from("legacy archive"), P); ok(B.decrypt(legacy, P).toString() === "legacy archive", "older TKB1 backups still decrypt");
// a failed upload is aborted, so no half-written object is left behind
const failing = async (url, opt = {}) => (new URL(url).searchParams.has("partNumber") ? reply(false, 503) : fetcher(url, opt));
threw = ""; try { await B.run({ env, dataDir: data, extra: [], fetcher: failing, now: new Date(2026, 10, 30) }); } catch (e) { threw = e.message; }
ok(/part 1 failed: HTTP 503/.test(threw) && Object.keys(uploads).length === 0, "a failed part fails the run and leaves no open upload");
console.log(`backup: ${pass} passed`);
