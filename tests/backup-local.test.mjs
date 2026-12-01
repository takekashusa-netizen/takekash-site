// node tests/backup-local.test.mjs — free local backups: no cloud settings, encrypted files on this Mac, bounded size
import fs from "fs"; import os from "os"; import path from "path";
import * as B from "../scripts/mac-host/backup.mjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bk-local-"));
const data = path.join(tmp, "site-data"); fs.mkdirSync(path.join(data, "stores"), { recursive: true });
fs.writeFileSync(path.join(data, "stores", "orders.json"), JSON.stringify({ n: 42 }));
const env = { BACKUP_PASSPHRASE: "local-test-passphrase-16chars", BACKUP_DIR: path.join(tmp, "backups") };
const cfg = B.config(env);
ok(cfg.local === path.join(tmp, "backups") && cfg.s3 === null, "no cloud settings: local folder mode");
ok(B.config({ BACKUP_PASSPHRASE: "local-test-passphrase-16chars" }).local === path.join(os.homedir(), ".takekash", "takekash-backups"), "default folder is inside the owner home when BACKUP_DIR is absent");
try { B.config({ BACKUP_PASSPHRASE: "short" }); ok(false, "short passphrase refused"); } catch (e) { ok(/16 characters/.test(e.message), "short passphrase refused in local mode"); }
const r1 = await B.run({ env, dataDir: data, extra: [], now: new Date(2026, 11, 1) });
ok(fs.existsSync(path.join(env.BACKUP_DIR, "backups", "site-data-01.tkb")) && fs.existsSync(path.join(env.BACKUP_DIR, "backups", "latest.tkb")), "run writes the day slot and latest");
const raw = fs.readFileSync(path.join(env.BACKUP_DIR, "backups", "latest.tkb"));
ok(!raw.includes(Buffer.from("orders")), "stored backup is encrypted (no plaintext file names)");
await B.run({ env, dataDir: data, extra: [], now: new Date(2026, 11, 1) });
ok(fs.readdirSync(path.join(env.BACKUP_DIR, "backups")).filter((f) => f.startsWith("site-data-")).length === 1, "same day overwrites its slot (no growth)");
const out = path.join(tmp, "restored");
await B.restore("latest", out, { env });
ok(JSON.parse(fs.readFileSync(path.join(out, "site-data", "stores", "orders.json"), "utf8")).n === 42, "restore from the Mac folder gives the same data");
console.log(`\n${pass} checks passed`);
