// node tests/backup.test.mjs — encrypted backup: round trip, wrong passphrase, slots, upload + restore through a fake bucket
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
const readBody = async (b) => { if (Buffer.isBuffer(b)) return b; const parts = []; for await (const c of b) parts.push(Buffer.from(c)); return Buffer.concat(parts); };
const bucket = {}, fetcher = async (url, opt = {}) => { const k = new URL(url).pathname.replace(/^\/bk\//, "");
  if ((opt.method || "GET") === "PUT") { const body = await readBody(opt.body); if (Number(opt.headers["Content-Length"]) !== body.length) throw new Error("length header mismatch"); bucket[k] = body; return { ok: true, status: 200 }; }
  return bucket[k] ? { ok: true, status: 200, arrayBuffer: async () => bucket[k] } : { ok: false, status: 404 }; };
const env = { BACKUP_ENDPOINT: "https://s3.us-west-004.backblazeb2.com", BACKUP_BUCKET: "bk", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: P };
const r = await B.run({ env, dataDir: data, extra: [path.join(tmp, "site.env")], fetcher, now: new Date(2026, 10, 30) });
ok(r.slot === "30" && bucket["backups/site-data-30.tkb"] && bucket["backups/latest.tkb"], "uploads the day slot and latest");
const out = path.join(tmp, "restored"); await B.restore("latest", out, { env, fetcher });
ok(fs.readFileSync(path.join(out, "site-data", "orders", "o1.json"), "utf8") === '{"paid":true}' && fs.existsSync(path.join(out, "site.env")), "restore brings back data and settings");
threw = ""; try { await B.restore("latest", out, { env, fetcher }); } catch (e) { threw = e.message; } ok(/not empty/.test(threw), "never restores over existing files");
console.log(`backup: ${pass} passed`);
