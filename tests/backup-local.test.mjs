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

// one-command setup: passphrase made once, backup, verified restore, no plaintext copy left, re-run keeps passphrase
{
  const t2 = fs.mkdtempSync(path.join(os.tmpdir(), "bk-setup-"));
  const d2 = path.join(t2, "site-data"); fs.mkdirSync(path.join(d2, "stores"), { recursive: true });
  fs.writeFileSync(path.join(d2, "stores", "orders.json"), JSON.stringify({ n: 7 }));
  const envFile = path.join(t2, "site.env"); fs.writeFileSync(envFile, `# mine\nBACKUP_DIR=${path.join(t2, "bk")}\nSITE_URL=https://takekash.com\n`);
  const logs = []; const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("takekash-restore-check-")).length;
  const s1 = await B.setup({ envFile, dataDir: d2, extra: [], log: (m) => logs.push(m), schedule: false, now: new Date(2026, 11, 2) });
  const e1 = B.readEnv(envFile);
  ok(s1.madePassphrase && e1.BACKUP_PASSPHRASE.length >= 32, "setup makes a strong passphrase when none is set");
  ok(e1.SITE_URL === "https://takekash.com" && fs.readFileSync(envFile, "utf8").startsWith("# mine\n"), "setup keeps the other lines of site.env");
  ok(logs.some((l) => l.includes(e1.BACKUP_PASSPHRASE)) && logs.some((l) => /restore test ok/.test(l)), "passphrase shown once, restore verified");
  ok((fs.statSync(envFile).mode & 0o777) === 0o600, "site.env is private (600)");
  ok(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("takekash-restore-check-")).length === before, "no plaintext restore copy left behind");
  const s2 = await B.setup({ envFile, dataDir: d2, extra: [], log: () => {}, schedule: false });
  ok(!s2.madePassphrase && B.readEnv(envFile).BACKUP_PASSPHRASE === e1.BACKUP_PASSPHRASE, "re-run keeps the existing passphrase");
  ok(B.setEnvLine("A=1\nB=2\n", "B", "3") === "A=1\nB=3\n" && B.setEnvLine("A=1", "C", "x") === "A=1\nC=x\n", "env line set/replace");
  console.log(`${pass} checks passed (with setup)`);
}
