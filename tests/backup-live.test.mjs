import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import os from "os"; import path from "path"; import { createRequire } from "module";
import * as B from "../scripts/mac-host/backup.mjs"; import { verify } from "../scripts/backup-verify.mjs";
const L = createRequire(import.meta.url)("../lib/backup-live.cjs"), P = "correct horse battery staple!!", now = Date.parse("2026-12-28T12:00:00Z"), ago = (h) => new Date(now - h * 3600e3).toISOString();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bl-")), data = path.join(tmp, "site-data"), dir = path.join(tmp, "out"), env = { BACKUP_PASSPHRASE: P, BACKUP_DIR: dir };
fs.mkdirSync(path.join(data, "orders"), { recursive: true }); for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(data, "orders", `o ${i}.json`), "x".repeat(i * 997) + Math.random());
const latest = path.join(dir, "backups/latest.tkb");

test("a good backup opens and every file is counted, from disk and from a bucket in odd-sized pieces", async () => {
  await B.run({ env, dataDir: data, extra: [] }); assert.equal((await verify("latest", { env })).files, 60);
  const blob = fs.readFileSync(latest), cloud = { BACKUP_ENDPOINT: "https://b.example", BACKUP_BUCKET: "b", BACKUP_KEY_ID: "k", BACKUP_SECRET: "s", BACKUP_PASSPHRASE: P };
  for (const n of [1, 7, 4096]) { const step = n === 1 ? 13 : n; const body = (async function* () { for (let i = 0; i < blob.length; i += step) yield blob.subarray(i, i + step); })(); assert.equal((await verify("latest", { env: cloud, fetcher: async () => ({ ok: true, body }) })).files, 60); }
  await assert.rejects(verify("latest", { env: cloud, fetcher: async () => ({ ok: false, status: 404 }) }), /HTTP 404/);
});
test("one changed byte, a cut file, a wrong passphrase and an empty backup are all refused", async () => {
  const good = fs.readFileSync(latest), put = (b) => fs.writeFileSync(latest, b);
  const bad = Buffer.from(good); bad[Math.floor(bad.length / 2)] ^= 1; put(bad); await assert.rejects(verify("latest", { env }));
  put(good.subarray(0, good.length - 500)); await assert.rejects(verify("latest", { env })); put(good.subarray(0, 20)); await assert.rejects(verify("latest", { env }), /cut short/);
  put(good); await assert.rejects(verify("latest", { env: { ...env, BACKUP_PASSPHRASE: "another passphrase 12345" } }));
  const e2 = path.join(tmp, "e", "site-data"); fs.mkdirSync(e2, { recursive: true }); await B.run({ env, dataDir: e2, extra: [] }); await assert.rejects(verify("latest", { env }), /empty/);
});
test("the owner hears about a failed or stopped backup, and Backup Keeper shows it", () => {
  const ok = { at: ago(5), verifiedAt: ago(4.9), files: 60, error: "" };
  assert.deepEqual(L.problems(ok, now), []); assert.equal(L.report(ok, now).raw.status, "idle"); assert.equal(L.report(ok, now).at.toISOString(), ok.at);
  assert.match(L.problems({ ...ok, error: "check failed: HTTP 500" }, now)[0].text, /HTTP 500/); assert.equal(L.report({ ...ok, error: "x" }, now).raw.status, "blocked");
  assert.match(L.problems({ ...ok, at: ago(40) }, now)[0].text, /40 hours/); assert.equal(L.report({ at: ago(1) }, now).raw.status, "working");
  assert.deepEqual(L.problems(null, now), []); assert.equal(L.report(null, now), null);
});
test("the boot script proves each backup and keeps the result", () => {
  const s = fs.readFileSync(new URL("../scripts/railway-boot.mjs", import.meta.url), "utf8"); assert.match(s, /await verifyNow\(\)/); assert.match(s, /\.backup-state\.json/); assert.match(s, /live \* 0\.9/);
});
