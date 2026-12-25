// node tests/clipstore.test.cjs: runs the real clip-host code from server/server.mjs against an in-memory S3 server.
// The fake S3 checks every presigned signature, so a wrong request would fail here instead of in production.
"use strict";
const assert = require("assert"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { execFile } = require("child_process"), run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, (e, out) => (e ? no(e) : ok(String(out)))));
const S3 = require("../lib/s3.cjs");

const KEY = { accessKeyId: "AKIATEST", secretAccessKey: "secret-test-key", bucket: "clipbucket", region: "auto" };

function fakeS3({ pageSize = 2 } = {}) {
  const store = new Map(), seen = [];
  const api = { store, seen, down: false, pageSize };
  const srv = http.createServer((req, res) => {
    if (api.down) return req.socket.destroy();
    const u = new URL(req.url, "http://x"), q = Object.fromEntries(u.searchParams), parts = u.pathname.split("/").filter(Boolean);
    const bucket = decodeURIComponent(parts[0] || ""), key = decodeURIComponent(parts.slice(1).join("/")) + (u.pathname.endsWith("/") && parts.length > 1 ? "/" : "");
    const fail = (code, msg) => { res.writeHead(code, { "content-type": "application/xml" }); res.end(`<Error><Code>${msg}</Code></Error>`); };
    // verify the presigned signature exactly as S3 would
    const { "X-Amz-Signature": got, ...rest } = q, amz = q["X-Amz-Date"] || "";
    const now = Date.parse(`${amz.slice(0, 4)}-${amz.slice(4, 6)}-${amz.slice(6, 8)}T${amz.slice(9, 11)}:${amz.slice(11, 13)}:${amz.slice(13, 15)}Z`);
    const query = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith("X-Amz-")));
    const want = new URL(S3.presign({ ...KEY, endpoint: `http://${req.headers.host}` }, req.method, key, { expires: +q["X-Amz-Expires"], now, query })).searchParams.get("X-Amz-Signature");
    if (bucket !== KEY.bucket) return fail(404, "NoSuchBucket");
    if (!got || got !== want) { seen.push(`BADSIG ${req.method} ${u.pathname}`); return fail(403, "SignatureDoesNotMatch"); }
    seen.push(`${req.method} ${key || "(list)"}`);
    if (req.method === "PUT") {
      const chunks = []; req.on("data", (c) => chunks.push(c));
      req.on("end", () => { const buf = Buffer.concat(chunks); if (buf.length !== +req.headers["content-length"]) return fail(400, "IncompleteBody"); store.set(key, { buf, mtime: Date.now() }); res.writeHead(200, { etag: '"x"' }); res.end(); });
      return;
    }
    if (req.method === "DELETE") { store.delete(key); res.writeHead(204); return res.end(); }
    if (req.method === "GET" && !key) {
      const keys = [...store.keys()].filter((k) => k.startsWith(q.prefix || "")).sort(), start = +(q["continuation-token"] || 0), n = Math.min(+q["max-keys"] || 1000, api.pageSize), page = keys.slice(start, start + n), more = start + n < keys.length;
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + n}</NextContinuationToken>` : ""}${page.map((k) => `<Contents><Key>${k}</Key><LastModified>${new Date(store.get(k).mtime).toISOString()}</LastModified><Size>${store.get(k).buf.length}</Size></Contents>`).join("")}</ListBucketResult>`);
    }
    const o = store.get(key); if (!o) return fail(404, "NoSuchKey");
    const h = { "content-type": "application/octet-stream", "last-modified": new Date(o.mtime).toUTCString(), etag: '"x"', "accept-ranges": "bytes" };
    const m = String(req.headers.range || "").match(/^bytes=(\d*)-(\d*)$/);
    if (m && (m[1] || m[2])) {
      const size = o.buf.length, a = m[1] ? +m[1] : Math.max(0, size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      res.writeHead(206, { ...h, "content-range": `bytes ${a}-${b}/${size}`, "content-length": b - a + 1 });
      return res.end(req.method === "HEAD" ? undefined : o.buf.subarray(a, b + 1));
    }
    res.writeHead(200, { ...h, "content-length": o.buf.length }); res.end(req.method === "HEAD" ? undefined : o.buf);
  });
  api.listen = () => new Promise((ok) => srv.listen(0, "127.0.0.1", () => { api.endpoint = `http://127.0.0.1:${srv.address().port}`; ok(api); }));
  api.close = () => new Promise((ok) => srv.close(ok));
  return api;
}

const request = (port, method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const rq = http.request({ host: "127.0.0.1", port, path: p, method, headers }, (r) => { const a = []; r.on("data", (c) => a.push(c)); r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(a) })); });
  rq.on("error", reject); rq.end(body);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(25); } return false; }

// Load the real clip-host section of server.mjs (between its two marker lines) with a stub environment.
function loadServerClipBlock() {
  const src = fs.readFileSync(path.join(__dirname, "..", "server", "server.mjs"), "utf8");
  const a = src.indexOf("// ---- clip host"), b = src.indexOf("const httpServer = http.createServer");
  assert(a > 0 && b > a, "clip host block markers not found in server.mjs");
  const fakeRequire = (n) => n === "../lib/clipstore.cjs" ? require("../lib/clipstore.cjs") : n === "../lib/ttupload.cjs" ? {} : require(n);
  const fn = new Function("fs", "path", "require", "SECURITY", `${src.slice(a, b)}\nreturn { handleClip, CLIP_RE, CS, clipStore, CLIP_DIR, pruneClips, clipList };`);
  return fn(fs, path, fakeRequire, { "x-site-version": "test" });
}

async function main() {
  const results = [];
  const test = async (name, fn) => { console.log("..." + name); try { await fn(); results.push(["ok", name]); } catch (e) { results.push(["FAIL", name, e]); } };

  const s3 = await fakeS3().listen(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clipstore-")), TOKEN = crypto.randomBytes(24).toString("hex");
  Object.assign(process.env, { DATA_DIR: tmp, CLIP_UPLOAD_TOKEN: TOKEN, CLIP_STORE: "bucket", CLIP_S3_ENDPOINT: s3.endpoint, CLIP_S3_BUCKET: KEY.bucket, CLIP_S3_KEY_ID: KEY.accessKeyId, CLIP_S3_SECRET: KEY.secretAccessKey });
  const clipsDir = path.join(tmp, "clips"); fs.mkdirSync(clipsDir, { recursive: true });
  const rnd = (n) => crypto.randomBytes(n);
  const old1 = rnd(1500000), old2 = rnd(900000);   // clips already on the volume
  fs.writeFileSync(path.join(clipsDir, "old_one.mp4"), old1); fs.writeFileSync(path.join(clipsDir, "old_two.mp4"), old2);
  fs.utimesSync(path.join(clipsDir, "old_one.mp4"), new Date(Date.now() - 5000), new Date(Date.now() - 5000));
  fs.writeFileSync(path.join(clipsDir, "broken.mp4.part"), "x");

  const off = require("../lib/clipstore.cjs").config({}); assert.strictEqual(off, null, "off without CLIP_STORE");
  assert.strictEqual(require("../lib/clipstore.cjs").config({ CLIP_STORE: "bucket", MOVE_ENDPOINT: "https://e", MOVE_BUCKET: "b", MOVE_KEY_ID: "k", MOVE_SECRET: "s" }).bucket, "b", "falls back to MOVE_* settings");

  const B = loadServerClipBlock(), { CS, CLIP_RE } = B;
  assert(CS, "bucket mode configured");
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/clips" || url.pathname.startsWith("/clips/")) { if (["/clips", "/clips/"].includes(url.pathname) || CLIP_RE.test(url.pathname)) return B.handleClip(req, res, url); }
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const port = srv.address().port, auth = { authorization: `Bearer ${TOKEN}` };

  await test("boot check passes and old clips move to the bucket, volume copies deleted", async () => {
    assert(await until(() => CS.ok === true), "bucket mode never turned on");
    assert(await until(() => s3.store.has("clips/old_one.mp4") && s3.store.has("clips/old_two.mp4") && fs.readdirSync(clipsDir).length === 0), `migration incomplete: bucket=${[...s3.store.keys()]} volume=${fs.readdirSync(clipsDir)}`);
    assert(s3.store.get("clips/old_one.mp4").buf.equals(old1) && s3.store.get("clips/old_two.mp4").buf.equals(old2), "bucket copies differ");
  });
  await test("every request to the fake S3 had a valid signature", () => assert(!s3.seen.some((s) => s.startsWith("BADSIG")), s3.seen.filter((s) => s.startsWith("BADSIG")).join("; ")));

  const clip = rnd(3 * 1048576 + 123);
  await test("PUT without the token is refused, with the token it streams into the bucket", async () => {
    assert.strictEqual((await request(port, "PUT", "/clips/new_a.mp4", { headers: { "content-length": clip.length }, body: clip })).status, 401);
    const r = await request(port, "PUT", "/clips/new_a.mp4", { headers: { ...auth, "content-length": clip.length }, body: clip });
    assert.strictEqual(r.status, 201); assert.strictEqual(JSON.parse(r.body).size, clip.length);
    assert(s3.store.get("clips/new_a.mp4").buf.equals(clip)); assert(!fs.existsSync(path.join(clipsDir, "new_a.mp4")), "must not touch the volume");
  });
  await test("PUT over 200 MB is refused (413) and without a length is refused (411)", async () => {
    assert.strictEqual((await request(port, "PUT", "/clips/big.mp4", { headers: { ...auth, "content-length": 201 * 1048576 } })).status, 413);
    const raw = await new Promise((ok) => { const rq = http.request({ host: "127.0.0.1", port, path: "/clips/chunked.mp4", method: "PUT", headers: { ...auth, "transfer-encoding": "chunked" } }, (r) => { r.resume(); ok(r.statusCode); }); rq.on("error", () => ok("reset")); rq.write("abc"); rq.end(); });
    assert(raw === 411 || raw === "reset", `got ${raw}`); assert(!s3.store.has("clips/chunked.mp4") && !s3.store.has("clips/big.mp4"));
  });
  await test("curl -T (Expect: 100-continue) upload works end to end", async () => {
    try { await run("curl", ["--version"]); } catch { return; }
    const f = path.join(tmp, "curl.mp4"); fs.writeFileSync(f, rnd(2 * 1048576));
    const code = await run("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-T", f, "-H", `Authorization: Bearer ${TOKEN}`, `http://127.0.0.1:${port}/clips/curl_up.mp4`]);
    assert.strictEqual(code, "201"); assert(s3.store.get("clips/curl_up.mp4").buf.equals(fs.readFileSync(f)));
  });
  await test("GET, HEAD and Range come out of the bucket", async () => {
    const g = await request(port, "GET", "/clips/new_a.mp4"); assert.strictEqual(g.status, 200); assert(g.body.equals(clip)); assert.strictEqual(g.headers["content-type"], "video/mp4"); assert.strictEqual(+g.headers["content-length"], clip.length);
    const h = await request(port, "HEAD", "/clips/new_a.mp4"); assert.strictEqual(h.status, 200); assert.strictEqual(+h.headers["content-length"], clip.length); assert.strictEqual(h.body.length, 0);
    const r = await request(port, "GET", "/clips/new_a.mp4", { headers: { range: "bytes=100-199" } }); assert.strictEqual(r.status, 206); assert(r.body.equals(clip.subarray(100, 200))); assert.strictEqual(r.headers["content-range"], `bytes 100-199/${clip.length}`);
    const t = await request(port, "GET", "/clips/new_a.mp4", { headers: { range: "bytes=-50" } }); assert(t.body.equals(clip.subarray(clip.length - 50)));
    assert.strictEqual((await request(port, "GET", "/clips/does_not_exist.mp4")).status, 404);
  });
  await test("a clip that is still only on the volume is served from the volume", async () => {
    const v = rnd(5000); fs.writeFileSync(path.join(clipsDir, "volume_only.mp4"), v);
    const g = await request(port, "GET", "/clips/volume_only.mp4"); assert.strictEqual(g.status, 200); assert(g.body.equals(v));
  });
  await test("the list needs the token and shows bucket and volume clips, across pages", async () => {
    assert.strictEqual((await request(port, "GET", "/clips")).status, 401);
    const r = await request(port, "GET", "/clips", { headers: auth }); assert.strictEqual(r.status, 200);
    const names = JSON.parse(r.body).map((f) => f.name).sort(); assert.deepStrictEqual(names, ["curl_up.mp4", "new_a.mp4", "old_one.mp4", "old_two.mp4", "volume_only.mp4"]);
    assert(JSON.parse(r.body).every((f) => f.url.endsWith(`/clips/${f.name}`) && f.size > 0));
  });
  await test("DELETE removes the clip from the bucket and the volume", async () => {
    assert.strictEqual((await request(port, "DELETE", "/clips/new_a.mp4")).status, 401);
    assert.strictEqual((await request(port, "DELETE", "/clips/new_a.mp4", { headers: auth })).status, 204);
    assert.strictEqual((await request(port, "DELETE", "/clips/volume_only.mp4", { headers: auth })).status, 204);
    assert(!s3.store.has("clips/new_a.mp4") && !fs.existsSync(path.join(clipsDir, "volume_only.mp4")));
    assert.strictEqual((await request(port, "GET", "/clips/new_a.mp4")).status, 404);
  });
  await test("old clips and an over-budget bucket are trimmed, oldest first", async () => {
    const day = 864e5; s3.store.get("clips/old_one.mp4").mtime = Date.now() - 30 * day;
    assert.strictEqual(await require("../lib/clipstore.cjs").prune(CS, () => {}, true), 1); assert(!s3.store.has("clips/old_one.mp4"));
    const was = CS.budget; CS.budget = s3.store.get("clips/old_two.mp4").buf.length + s3.store.get("clips/curl_up.mp4").buf.length - 1;
    s3.store.get("clips/old_two.mp4").mtime = Date.now() - 2000; await require("../lib/clipstore.cjs").prune(CS, () => {}, true);
    CS.budget = was; assert(!s3.store.has("clips/old_two.mp4"), "oldest over budget should go"); assert(s3.store.has("clips/curl_up.mp4"), "newest should stay");
  });
  await test("a bucket that goes down: reads fall back to the volume, uploads answer 502, nothing crashes", async () => {
    const v = rnd(4000); fs.writeFileSync(path.join(clipsDir, "still_here.mp4"), v); s3.down = true;
    const g = await request(port, "GET", "/clips/still_here.mp4"); assert.strictEqual(g.status, 200); assert(g.body.equals(v));
    const p = await request(port, "PUT", "/clips/while_down.mp4", { headers: { ...auth, "content-length": 10 }, body: "0123456789" }); assert.strictEqual(p.status, 502);
    s3.down = false; assert.strictEqual((await request(port, "GET", "/clips/curl_up.mp4")).status, 200);
  });
  await test("a bad bucket at boot turns bucket mode off and leaves the volume untouched", async () => {
    const cfg = require("../lib/clipstore.cjs").config({ CLIP_STORE: "bucket", MOVE_ENDPOINT: "http://127.0.0.1:1", MOVE_BUCKET: "x", MOVE_KEY_ID: "k", MOVE_SECRET: "s" });
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "cs-")); fs.writeFileSync(path.join(d, "keep.mp4"), "abc"); const logs = [];
    assert.strictEqual(await require("../lib/clipstore.cjs").start(cfg, { dir: d, log: (m) => logs.push(m), retryMs: 0 }), false);
    assert.strictEqual(cfg.ok, false); assert(fs.existsSync(path.join(d, "keep.mp4"))); assert(/OFF/.test(logs.join()));
    const fake = { writeHead() { throw new Error("must not answer"); } };
    assert.strictEqual(await require("../lib/clipstore.cjs").handle(cfg, { method: "GET", headers: {} }, fake, new URL("http://x/clips/a.mp4"), {}), false);
  });
  await test("wrong credentials turn bucket mode off", async () => {
    const cfg = require("../lib/clipstore.cjs").config({ CLIP_STORE: "bucket", MOVE_ENDPOINT: s3.endpoint, MOVE_BUCKET: KEY.bucket, MOVE_KEY_ID: "AKIATEST", MOVE_SECRET: "wrong" });
    assert.strictEqual(await require("../lib/clipstore.cjs").start(cfg, { dir: tmp, log: () => {}, retryMs: 0 }), false);
  });
  await test("partial uploads (.part) on the volume are cleaned at boot", () => assert(!fs.existsSync(path.join(clipsDir, "broken.mp4.part"))));

  srv.close(); await s3.close(); fs.rmSync(tmp, { recursive: true, force: true });
  let bad = 0; for (const [s, n, e] of results) { console.log(`${s === "ok" ? "PASS" : "FAIL"}  ${n}`); if (e) { bad++; console.log("   ", e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n    ") : e); } }
  console.log(`${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
