// node tests/clipstatus.test.cjs: the /clips/status page and the x-clip-source header, using the real clip-host code from server/server.mjs.
"use strict";
const assert = require("assert"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");

function tinyBucket(files) {   // a minimal S3: list, head and get only (signatures are checked in clipstore.test.cjs)
  const store = new Map(Object.entries(files).map(([k, buf]) => [k, { buf, mtime: Date.now() - 60000 }]));
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"), key = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
    if (req.method === "GET" && !key) {
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${[...store].map(([k, o]) => `<Contents><Key>${k}</Key><LastModified>${new Date(o.mtime).toISOString()}</LastModified><Size>${o.buf.length}</Size></Contents>`).join("")}</ListBucketResult>`);
    }
    const o = store.get(key); if (!o) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-length": o.buf.length, "last-modified": new Date(o.mtime).toUTCString() }); res.end(req.method === "HEAD" ? undefined : o.buf);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ srv, endpoint: `http://127.0.0.1:${srv.address().port}` })));
}
const get = (port, method, p) => new Promise((resolve, reject) => {
  const rq = http.request({ host: "127.0.0.1", port, path: p, method }, (r) => { const a = []; r.on("data", (c) => a.push(c)); r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(a).toString() })); });
  rq.on("error", reject); rq.end();
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function loadBlock() {
  const src = fs.readFileSync(path.join(__dirname, "..", "server", "server.mjs"), "utf8"), a = src.indexOf("// ---- clip host"), b = src.indexOf("const httpServer = http.createServer");
  const req = (n) => (n === "../lib/clipstore.cjs" ? require("../lib/clipstore.cjs") : n === "../lib/clipstatus.cjs" ? require("../lib/clipstatus.cjs") : n === "../lib/ttupload.cjs" ? {} : require(n));
  return new Function("fs", "path", "require", "SECURITY", "VERSION", `${src.slice(a, b)}\nreturn { handleClip, CLIP_RE, CS };`)(fs, path, req, { "x-site-version": "test" }, "testversion");
}
function front(B) {
  return new Promise((ok) => { const s = http.createServer((q, r) => { const u = new URL(q.url, `http://${q.headers.host}`); if (u.pathname === "/clips/status" || B.CLIP_RE.test(u.pathname)) return B.handleClip(q, r, u); r.writeHead(404); r.end(); }); s.listen(0, "127.0.0.1", () => ok({ s, port: s.address().port })); });
}

async function main() {
  const results = [], test = async (n, f) => { try { await f(); results.push(["ok", n]); } catch (e) { results.push(["FAIL", n, e]); } };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clipstatus-")), clips = path.join(tmp, "clips"); fs.mkdirSync(clips);
  const seedA = crypto.randomBytes(300000), seedB = crypto.randomBytes(100000), vol = crypto.randomBytes(5000);
  const bucket = await tinyBucket({ "clips/seed_a.mp4": seedA, "clips/seed_b.mp4": seedB });
  Object.assign(process.env, { DATA_DIR: tmp, CLIP_UPLOAD_TOKEN: "t".repeat(40), CLIP_STORE: "bucket", CLIP_S3_ENDPOINT: bucket.endpoint, CLIP_S3_BUCKET: "b", CLIP_S3_KEY_ID: "k", CLIP_S3_SECRET: "s" });
  const B = loadBlock(); const { s, port } = await front(B);
  for (let i = 0; i < 100 && B.CS.ok !== true; i++) await sleep(25);
  fs.writeFileSync(path.join(clips, "vol_only.mp4"), vol);

  await test("status page: bucket mode, counts, sizes, room left, no login needed", async () => {
    const r = await get(port, "GET", "/clips/status"); assert.strictEqual(r.status, 200); assert(/application\/json/.test(r.headers["content-type"]));
    const j = JSON.parse(r.body); assert.strictEqual(j.ok, true); assert.strictEqual(j.storage_in_use, "bucket"); assert.strictEqual(j.site_version, "testversion");
    assert.strictEqual(j.bucket.reachable, true); assert.strictEqual(j.bucket.clips, 2); assert.strictEqual(j.bucket.used_mb, Math.round(((seedA.length + seedB.length) / 1048576) * 10) / 10);
    assert(j.bucket.room_left_mb > 4000); assert.strictEqual(j.bucket.keep_days, 21); assert.strictEqual(j.volume.clips_on_volume, 1); assert(j.volume.free_mb > 0);
    assert(!/secret|key|endpoint|127\.0\.0\.1/i.test(r.body), "must not leak settings");
  });
  await test("?name= tells where one clip is, its size, type and when it expires", async () => {
    const a = JSON.parse((await get(port, "GET", "/clips/status?name=seed_a.mp4")).body).clip;
    assert.strictEqual(a.exists, true); assert.strictEqual(a.stored_in, "bucket"); assert.strictEqual(a.size_bytes, seedA.length); assert.strictEqual(a.content_type, "video/mp4"); assert(a.expires > a.last_changed); assert(a.url.endsWith("/clips/seed_a.mp4"));
    const v = JSON.parse((await get(port, "GET", "/clips/status?name=vol_only.mp4")).body).clip; assert.strictEqual(v.stored_in, "volume"); assert.strictEqual(v.size_bytes, vol.length);
    assert.strictEqual(JSON.parse((await get(port, "GET", "/clips/status?name=nope.mp4")).body).clip.exists, false);
    assert(JSON.parse((await get(port, "GET", "/clips/status?name=../etc/passwd")).body).note);
  });
  await test("clip downloads say where they came from", async () => {
    assert.strictEqual((await get(port, "GET", "/clips/seed_a.mp4")).headers["x-clip-source"], "bucket");
    assert.strictEqual((await get(port, "HEAD", "/clips/seed_b.mp4")).headers["x-clip-source"], "bucket");
    const v = await get(port, "GET", "/clips/vol_only.mp4"); assert.strictEqual(v.status, 200); assert.strictEqual(v.headers["x-clip-source"], "volume");
  });
  await test("HEAD works, other methods are refused", async () => {
    const h = await get(port, "HEAD", "/clips/status"); assert.strictEqual(h.status, 200); assert.strictEqual(h.body, "");
    assert.strictEqual((await get(port, "POST", "/clips/status")).status, 405);
  });
  s.close(); bucket.srv.close();

  await test("volume mode (bucket not switched on): status says so and still works", async () => {
    delete process.env.CLIP_STORE; const B2 = loadBlock(), f = await front(B2);
    const j = JSON.parse((await get(f.port, "GET", "/clips/status")).body); assert.strictEqual(j.storage_in_use, "volume"); assert.strictEqual(j.bucket, "not switched on"); assert.strictEqual(j.volume.clips_on_volume, 1);
    assert.strictEqual((await get(f.port, "GET", "/clips/vol_only.mp4")).headers["x-clip-source"], "volume"); f.s.close();
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  let bad = 0; for (const [st, n, e] of results) { console.log(`${st === "ok" ? "PASS" : "FAIL"}  ${n}`); if (e) { bad++; console.log("   ", e.stack.split("\n").slice(0, 4).join("\n    ")); } }
  console.log(`${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
