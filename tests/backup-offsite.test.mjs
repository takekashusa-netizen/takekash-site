import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import os from "os"; import path from "path"; import vm from "vm"; import crypto from "crypto"; import { createRequire } from "module";
import * as B from "../scripts/mac-host/backup.mjs"; import { verify } from "../scripts/backup-verify.mjs"; import { open } from "../scripts/backup-open.mjs"; import route from "../netlify/functions/backup-offsite.mjs";
const O = createRequire(import.meta.url)("../lib/backup-offsite.cjs"), now = Date.parse("2026-12-28T12:00:00Z"), ago = (h) => new Date(now - h * 3600e3).toISOString();
const env = { MOVE_ENDPOINT: "https://b.example", MOVE_BUCKET: "b", MOVE_KEY_ID: "k", MOVE_SECRET: "topsecret" }, sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => void m.set(k, JSON.stringify(v)) }; };
const blob = crypto.randomBytes(1000), backup = { at: ago(2), verifiedAt: ago(1.9), files: 60, bytes: 1000, sha256: sha(blob), error: "" };

test("only a proven backup is offered, by a short link without the secret, and only until Drive has it", async () => {
  const s = mem(), j = await O.next(s, { env, backup, now }); assert.equal(j.sha256, backup.sha256); assert.match(j.url, /X-Amz-Expires=1800/); assert.ok(!j.url.includes("topsecret")); assert.match(j.name, /^takekash-site-[\d-]+T\d{4}\.tkb$/);
  for (const bad of [null, { ...backup, sha256: "" }, { ...backup, error: "x" }, { ...backup, verifiedAt: ago(3) }]) assert.equal((await O.next(s, { env, backup: bad, now })).ready, false);
  assert.equal((await O.next(s, { env: {}, backup, now })).ready, false);
  assert.equal((await O.done(s, { sha256: "0".repeat(64), bytes: 1000 }, { backup, now })).ok, false); assert.equal(await O.state(s), null);
  assert.equal((await O.done(s, { sha256: backup.sha256, bytes: 1000 }, { backup, now })).ok, true); assert.equal((await O.next(s, { env, backup, now })).upToDate, true);
});
test("the owner hears when copies stop reaching Drive, and errors never carry a link", async () => {
  assert.deepEqual(O.problems(null, now), []); assert.deepEqual(O.problems({ at: ago(20) }, now), []); assert.match(O.problems({ at: ago(60) }, now)[0].text, /60 hours/);
  const s = mem(); await O.done(s, { error: "failed at https://b.example/x?X-Amz-Signature=abc now" }, { backup, now }); const st = await O.state(s); assert.ok(!/Signature/.test(st.error)); assert.match(O.problems(st, now)[0].text, /has not reached/);
});
test("the route refuses anyone without the owner's Google identity", async () => {
  process.env.NETLIFY_BLOBS_CONTEXT ||= Buffer.from(JSON.stringify({ siteID: "t", token: "t" })).toString("base64");
  for (const h of [{}, { authorization: "Bearer nope" }, { authorization: "Bearer a.b.c" }]) assert.equal((await route(new Request("https://x/api/backup-offsite", { method: "POST", headers: h, body: "{}" }))).status, 401);
});
// Runs the real Code.gs against a small stand-in for Google Drive.
function run({ size, damage = false, have = 0 }) {
  const data = crypto.randomBytes(size), files = new Map(), reports = [], props = {}; let n = 0, up = null;
  for (let i = 0; i < have; i++) files.set("old" + i, { id: "old" + i, body: Buffer.alloc(10), t: i });
  const res = (code, body = "", headers = {}) => ({ getResponseCode: () => code, getContentText: () => (typeof body === "string" ? body : JSON.stringify(body)), getContent: () => body, getHeaders: () => headers });
  const fetchIt = (url, o = {}) => {
    const h = o.headers || {}; if (url.startsWith("https://takekash.com")) { const b = JSON.parse(o.payload); if (b.done) { reports.push(b); return res(200, { ok: true }); } return res(200, { ready: true, url: "https://bucket/x", name: "n.tkb", bytes: size, sha256: sha(data) }); }
    if (url === "https://bucket/x") { assert.ok(!h.Authorization); const [a, z] = h.Range.slice(6).split("-").map(Number); return res(206, data.subarray(a, z + 1)); }
    assert.equal(h.Authorization, "Bearer drive"); const m = o.method, id = url.split("?")[0].split("/files/")[1];
    if (url.includes("uploadType")) { up = { body: [], total: Number(h["X-Upload-Content-Length"]) }; return res(200, "", { Location: "https://upload/1" }); }
    if (url === "https://upload/1") { up.body.push(o.payload); const b = Buffer.concat(up.body); if (b.length < up.total) { assert.equal(b.length % 262144, 0); return res(308); } if (damage) b[0] ^= 1; files.set("new", { id: "new", body: b, t: 1e6 }); return res(200, { id: "new" }); }
    if (m === "post") return res(200, { id: "f" + n++ }); if (m === "delete") { files.delete(id); return res(204); } if (m === "patch") { files.delete(id); return res(200, {}); }
    if (id && files.has(id)) return res(200, { size: String(files.get(id).body.length), sha256Checksum: sha(files.get(id).body) }); if (id) return res(200, { trashed: false });
    return res(200, { files: [...files.values()].sort((a, b) => b.t - a.t).map((f) => ({ id: f.id, size: String(f.body.length) })) });
  };
  const ctx = vm.createContext({ console: { log() {} }, UrlFetchApp: { fetch: fetchIt }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) }, ScriptApp: { getIdentityToken: () => "id", getOAuthToken: () => "drive" } });
  vm.runInContext(fs.readFileSync(new URL("../drive-backup/Code.gs", import.meta.url), "utf8"), ctx); let err = null; try { ctx.copyBackup(); } catch (e) { err = e; }
  return { files, reports, err, data };
}
test("the Drive script saves a small and a large backup whole, keeps 30 copies, and bins a damaged one", () => {
  for (const size of [1000, 40 * 1048576 + 7]) { const r = run({ size }); assert.equal(r.err, null); assert.ok(r.files.get("new").body.equals(r.data)); assert.equal(r.reports[0].sha256, sha(r.data)); assert.equal(r.reports[0].bytes, size); }
  const many = run({ size: 500, have: 34 }); assert.equal(many.files.size, 30); assert.ok(many.files.has("new")); assert.equal(many.reports[0].copies, 30);
  const bad = run({ size: 500, damage: true }); assert.match(String(bad.err), /does not match/); assert.ok(!bad.files.has("new")); assert.match(bad.reports[0].error, /does not match/);
});
test("the script asks Google for its own files only, never the whole Drive", () => {
  const m = JSON.parse(fs.readFileSync(new URL("../drive-backup/appsscript.json", import.meta.url), "utf8")); assert.deepEqual(m.oauthScopes.filter((s) => /drive|gmail|mail\.google/.test(s)), ["https://www.googleapis.com/auth/drive.file"]);
});
test("a copy downloaded from Drive restores with only the passphrase, and its checksum is the one the site checked", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bo-")), data = path.join(tmp, "site-data"), P = "correct horse battery staple!!"; fs.mkdirSync(data); fs.writeFileSync(path.join(data, "a.json"), "hello");
  const e = { BACKUP_PASSPHRASE: P, BACKUP_DIR: path.join(tmp, "out") }; await B.run({ env: e, dataDir: data, extra: [] }); const f = path.join(tmp, "from-drive.tkb"); fs.copyFileSync(path.join(tmp, "out/backups/latest.tkb"), f);
  assert.equal((await verify("latest", { env: e })).sha256, sha(fs.readFileSync(f))); open(f, path.join(tmp, "back"), P); assert.throws(() => open(f, path.join(tmp, "no"), "another passphrase 12345")); assert.equal(fs.readFileSync(path.join(tmp, "back/site-data/a.json"), "utf8"), "hello");
});
test("the restore script really runs when started through a shortcut path, as in a Mac temp folder, and never passes on nothing", async () => {
  const { spawnSync } = await import("child_process"), root = path.resolve(import.meta.dirname, ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bs-")), data = path.join(tmp, "site-data"), P = "correct horse battery staple!!"; fs.mkdirSync(data); fs.writeFileSync(path.join(data, "a.json"), "hello");
  await B.run({ env: { BACKUP_PASSPHRASE: P, BACKUP_DIR: path.join(tmp, "out") }, dataDir: data, extra: [] }); fs.symlinkSync(root, path.join(tmp, "link"));
  const go = (dir, pass) => spawnSync(process.execPath, [path.join(tmp, "link/scripts/backup-open.mjs"), path.join(tmp, "out/backups/latest.tkb"), path.join(tmp, dir)], { env: { ...process.env, BACKUP_PASSPHRASE: pass }, encoding: "utf8" });
  const ok = go("r1", P); assert.equal(ok.status, 0); assert.match(ok.stdout, /^PASS: 1 files/); const bad = go("r2", "another passphrase 12345"); assert.equal(bad.status, 1); assert.match(bad.stderr, /^FAIL/); assert.ok(!/PASS/.test(bad.stdout));
});
