import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import os from "os"; import path from "path"; import { spawnSync } from "child_process";
import * as T from "../scripts/tk.mjs"; import * as B from "../scripts/mac-host/backup.mjs";
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "tk-")); for (const d of ["Downloads", "Desktop", "Documents"]) fs.mkdirSync(path.join(h, d)); return h; };
const put = (h, f, body = "x", ago = 0) => { const p = path.join(h, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); const t = new Date(Date.now() - ago * 1000); fs.utimesSync(p, t, t); return p; };
const tk = (h, ...a) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../scripts/tk.mjs"), ...a], { cwd: "/", env: { ...process.env, HOME: h }, encoding: "utf8" }), opt = { spotlight: false };
test("Downloads always wins, and names changed by a browser still match", () => {
  const h = home(); put(h, "Desktop/report.md"); const d = put(h, "Downloads/report (1).md"); assert.equal(T.find(["report.md"], h, opt)[0].file, d); assert.equal(T.find(["Report"], h, opt)[0].file, d);
  const e = put(h, "Documents/only here.txt"); assert.equal(T.find(["only", "here"], h, opt)[0].file, e); assert.deepEqual(T.find(["missing"], h, opt), []);
  put(h, "Downloads/fix-town.patch.txt"); assert.equal(T.plan(T.find(["fix-town.patch"], h, opt)[0]), "apply to project"); assert.equal(T.plan({ name: "a.tkb.crdownload" }), "still downloading");
});
test("the newest backup is chosen by its date, not by which was downloaded last, and proven without writing anything", async () => {
  const h = home(), P = "correct horse battery staple!!", data = path.join(h, "site-data"); fs.mkdirSync(data); fs.writeFileSync(path.join(data, "a.json"), "hello"); await B.run({ env: { BACKUP_PASSPHRASE: P, BACKUP_DIR: path.join(h, "out") }, dataDir: data, extra: [] });
  const blob = fs.readFileSync(path.join(h, "out/backups/latest.tkb")); put(h, "Downloads/takekash-site-2026-12-27T1918.tkb", blob, 1); const n = put(h, "Downloads/takekash-site-2026-12-28T1520 (1).tkb", blob, 900); put(h, "Downloads/takekash-site-2026-12-29T1520.tkb.crdownload");
  assert.equal(T.newestBackup(h).file, n); const before = fs.readdirSync(path.join(h, "Downloads")).length; assert.equal(T.check(n, P), 1); assert.throws(() => T.check(n, "another passphrase 12345"), /authenticate/); assert.equal(fs.readdirSync(path.join(h, "Downloads")).length, before);
});
test("it works from any folder: lists, locates and reads, and finds a project that was moved", () => {
  const h = home(); put(h, "Downloads/notes.txt", "the words inside"); assert.match(tk(h).stdout, /notes\.txt {2}\[read\]/); assert.match(tk(h, "notes").stdout, /the words inside/); assert.match(tk(h, "1").stdout, /the words inside/);
  put(h, "Work/moved/renamed/.git/config", '[remote "origin"]\n\turl = https://github.com/takekashusa-netizen/takekash-site.git\n'); assert.equal(tk(h, "site").stdout.trim(), path.join(h, "Work/moved/renamed")); assert.equal(tk(h, "site", "pwd").stdout.trim(), fs.realpathSync(path.join(h, "Work/moved/renamed"))); assert.equal(tk(h, "clips").status, 1);
  assert.equal(tk(h, "backup").status, 1); assert.match(tk(h, "backup").stderr, /No backup in Downloads/);
});
test("a downloaded script is never run without a yes", () => { const h = home(); put(h, "Downloads/go.sh", `touch ${h}/ran`); const r = tk(h, "go.sh"); assert.equal(r.status, 1); assert.ok(!fs.existsSync(path.join(h, "ran"))); });
