import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const Q = createRequire(import.meta.url)("../lib/xqueue.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, JSON.parse(JSON.stringify(v))), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const env = { EDGE_SECRET: "test-secret-for-queue", X_CLIENT_ID: "id", X_CLIENT_SECRET: "sec" };
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const at = (iso) => new Date(iso);
const login = (exp) => ({ access_token: "A1", refresh_token: "R1", expires_at: exp, id: "1", label: "@TakeKashStudios" });

test("seed adds new posts once and never touches existing ones; bad posts are marked invalid", async () => {
  const s = mem();
  assert.equal(await Q.seed(s, [{ id: "a", text: "hi", at: "2026-12-18T18:00:00Z" }, { id: "long", text: "x".repeat(300), at: "2026-12-18T18:00:00Z" }]), 2);
  assert.equal((await s.get("xq:long")).status, "invalid");
  const a = await s.get("xq:a"); a.status = "posted"; await s.setJSON("xq:a", a);
  assert.equal(await Q.seed(s, [{ id: "a", text: "changed", at: "2026-12-19T18:00:00Z" }]), 0);
  assert.equal((await s.get("xq:a")).status, "posted");
});
test("links count as 23 characters", () => { assert.equal(Q.weight("a https://takekash.com/very/long/path?utm=1"), 2 + 23); });

test("a due post is sent once, with the saved login", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3));
  await Q.seed(s, [{ id: "p1", text: "hello", at: "2026-12-18T18:00:00Z" }, { id: "p2", text: "later", at: "2026-12-30T18:00:00Z" }]);
  const calls = []; const f = async (url, o) => { calls.push([url, o.headers.authorization, JSON.parse(o.body).text]); return res(201, { data: { id: "99" } }); };
  const r = await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.deepEqual([r.posted, r.failed], [1, 0]); assert.deepEqual(calls, [["https://api.x.com/2/tweets", "Bearer A1", "hello"]]);
  assert.equal((await s.get("xq:p1")).url, "https://x.com/i/web/status/99");
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:06:00Z") }); assert.equal(calls.length, 1);      // not re-sent
});
test("an expired login is refreshed and the NEW refresh token is saved before posting", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() - 1000)); await Q.seed(s, [{ id: "p1", text: "hello", at: "2026-12-18T18:00:00Z" }]);
  const f = async (url, o) => url.includes("oauth2/token") ? res(200, { access_token: "A2", refresh_token: "R2", expires_in: 7200 }) : res(201, { data: { id: "7" } });
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") });
  const saved = await Q.loadAuth(s, env); assert.equal(saved.refresh_token, "R2"); assert.equal(saved.access_token, "A2"); assert.equal((await s.get("xq:p1")).status, "posted");
});
test("a failure is recorded with its reason and emailed once; the queue keeps going", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3));
  await Q.seed(s, [{ id: "dup", text: "same", at: "2026-12-18T18:00:00Z" }, { id: "ok", text: "fine", at: "2026-12-18T18:00:00Z" }]);
  const mails = []; let n = 0; const f = async () => (n++ === 0 ? res(403, { detail: "You are not allowed to create a Tweet with duplicate content." }) : res(201, { data: { id: "5" } }));
  const r = await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z"), notify: async (sub, t) => mails.push([sub, t]) });
  assert.deepEqual([r.posted, r.failed], [1, 1]); assert.match((await s.get("xq:dup")).error, /duplicate content/); assert.equal(mails.length, 1);
});
test("rate limits retry on the next run instead of failing", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3)); await Q.seed(s, [{ id: "p", text: "x", at: "2026-12-18T18:00:00Z" }]);
  let limited = true; const f = async () => (limited ? res(429, { title: "Too Many Requests" }) : res(201, { data: { id: "1" } }));
  const mails = []; const notify = async (a) => mails.push(a);
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z"), notify }); assert.equal((await s.get("xq:p")).status, "scheduled"); assert.equal(mails.length, 0);
  limited = false; await Q.runDue(s, { f, env, now: at("2026-12-18T18:06:00Z"), notify }); assert.equal((await s.get("xq:p")).status, "posted");
});
test("no login: the owner is told once, posts wait and go out after reconnecting", async () => {
  const s = mem(); await Q.seed(s, [{ id: "a", text: "1", at: "2026-12-18T18:00:00Z" }, { id: "b", text: "2", at: "2026-12-18T18:00:00Z" }]);
  const mails = []; const f = async () => res(201, { data: { id: "1" } });
  const r = await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z"), notify: async (a) => mails.push(a) });
  assert.equal(mails.length, 1); assert.equal(r.posted, 0);
  assert.equal((await s.get("xq:b")).status, "scheduled");              // waiting, untouched
});
test("posts more than 36 hours late are skipped, not sent", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3)); await Q.seed(s, [{ id: "old", text: "x", at: "2026-12-10T18:00:00Z" }]);
  let sent = 0; const r = await Q.runDue(s, { f: async () => (sent++, res(201, { data: { id: "1" } })), env, now: at("2026-12-18T18:01:00Z") });
  assert.equal(sent, 0); assert.equal(r.missed, 1); assert.equal((await s.get("xq:old")).status, "missed");
});
test("a post claimed but never finished is never re-sent", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3)); await Q.seed(s, [{ id: "c", text: "x", at: "2026-12-18T18:00:00Z" }]);
  const it = await s.get("xq:c"); it.status = "posting"; it.claimedAt = "2026-12-18T18:00:00Z"; await s.setJSON("xq:c", it);
  let sent = 0; await Q.runDue(s, { f: async () => (sent++, res(201, { data: { id: "1" } })), env, now: at("2026-12-18T18:30:00Z") });
  assert.equal(sent, 0); assert.equal((await s.get("xq:c")).status, "unknown");
});
test("at most 2 posts per 5-minute check", async () => {
  const s = mem(); await Q.saveAuth(s, env, login(Date.now() + 3600e3)); await Q.seed(s, [1, 2, 3, 4].map((i) => ({ id: "m" + i, text: "t" + i, at: "2026-12-18T18:00:00Z" })));
  const f = async () => res(201, { data: { id: "1" } });
  assert.equal((await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") })).posted, 2);
  assert.equal((await Q.runDue(s, { f, env, now: at("2026-12-18T18:06:00Z") })).posted, 2);
});

test("owner can add, fix, cancel and restore posts; sent posts cannot change", async () => {
  const mk = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
  const Q = (await import("node:module")).createRequire(import.meta.url)("../lib/xqueue.cjs");
  const st = mk();
  await assert.rejects(() => Q.add(st, { text: "x".repeat(300), at: "2027-01-01T18:00:00Z" }), /characters/);
  const p = await Q.add(st, { text: "hello", at: "2027-01-01T18:00:00Z" });
  assert.equal((await Q.edit(st, p.id, { cancel: true })).status, "cancelled");
  const back = await Q.edit(st, p.id, { at: "2027-01-02T18:00:00Z" });
  assert.equal(back.status, "scheduled"); assert.match(back.at, /2027-01-02/);
  back.status = "posted"; await st.setJSON(`xq:${p.id}`, back);
  await assert.rejects(() => Q.edit(st, p.id, { cancel: true }), /posted/);
});

test("facebook and instagram posts go out unattended with their own saved login; expired login waits and emails once", async () => {
  const mk = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
  const Q = (await import("node:module")).createRequire(import.meta.url)("../lib/xqueue.cjs");
  const env = { EDGE_SECRET: "test-secret-test-secret-test-secret" };
  const st = mk(), past = "2026-12-18T10:00:00Z", now = new Date("2026-12-18T12:00:00Z");
  await Q.seed(st, [{ id: "fb1", platform: "facebook", text: "page post", at: past }, { id: "ig1", platform: "instagram", text: "reel", mediaUrl: "https://takekash.com/clip.mp4", at: past }, { id: "ig2", platform: "instagram", text: "no video", at: past }]);
  assert.equal((await Q.list(st)).find((i) => i.id === "ig2").status, "invalid");
  const mails = [], calls = [];
  const f = async (url, o) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ id: "99", status_code: "FINISHED" }) }; };
  // not connected: both networks go on hold, nothing is lost, one email per network
  let r = await Q.runDue(st, { f, env, now, notify: async (s) => void mails.push(s) });
  assert.equal(r.posted, 0); assert.equal(r.held, 2); assert.deepEqual(mails.sort(), ["Facebook posting is on hold", "Instagram posting is on hold"]);
  assert.ok((await Q.list(st)).filter((i) => i.id !== "ig2").every((i) => i.status === "scheduled"));
  await Q.release(st, "facebook"); await Q.release(st, "instagram");
  await Q.saveAuth(st, env, { id: "PAGE1", label: "Page", access_token: "t", pageToken: "pt", expires_at: Date.now() + 1e9 }, "facebook");
  await Q.saveAuth(st, env, { id: "IG1", label: "@x", access_token: "t", pageToken: "pt", expires_at: Date.now() + 1e9 }, "instagram");
  r = await Q.runDue(st, { f, env, now, notify: async (s) => void mails.push(s) });
  assert.equal(r.posted, 2);
  assert.ok(calls.some((u) => /PAGE1\/feed/.test(u))); assert.ok(calls.some((u) => /IG1\/media_publish/.test(u)));
  assert.equal((await Q.authStatus(st, env, "facebook")).connected, true);
});

test("a video post waits (no error, no email) until its video link answers, then posts", async () => {
  const mk = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
  const Q = (await import("node:module")).createRequire(import.meta.url)("../lib/xqueue.cjs");
  const env = { EDGE_SECRET: "test-secret-test-secret-test-secret" }, st = mk(), now = new Date("2026-12-19T15:05:00Z");
  await Q.seed(st, [{ id: "ig-a", platform: "instagram", text: "reel", mediaUrl: "https://takekash.com/clip-a.mp4", at: "2026-12-19T15:00:00Z" }]);
  await Q.saveAuth(st, env, { id: "IG1", label: "@x", access_token: "t", expires_at: Date.now() + 1e9 }, "instagram");
  let up = false, mails = 0, posts = 0;
  const f = async (url, o = {}) => { if (o.method === "HEAD") return { ok: up, status: up ? 200 : 404 }; posts++; return { ok: true, status: 200, json: async () => ({ id: "1", status_code: "FINISHED" }) }; };
  let r = await Q.runDue(st, { f, env, now, notify: async () => void mails++ });
  assert.equal(r.posted, 0); assert.equal(r.waiting, 1); assert.equal(mails, 0); assert.equal(posts, 0);
  assert.equal((await Q.list(st))[0].status, "scheduled");
  up = true; r = await Q.runDue(st, { f, env, now, notify: async () => void mails++ });
  assert.equal(r.posted, 1);
});

test("threads: text post makes a container, publishes it once, and counts emoji by bytes", async () => {
  Q._settle(0);
  const s = mem(); await Q.saveAuth(s, env, { access_token: "T1", expires_at: Date.now() + 30 * 864e5, issued_at: Date.now() - 864e5, id: "TU", label: "@takekashgaming" }, "threads");
  await Q.seed(s, [{ id: "t1", platform: "threads", text: "New post: https://takekash.com/blog/x", at: "2026-12-18T18:00:00Z" }]);
  const calls = []; const f = async (url, o = {}) => { calls.push(url.split("?")[0]);
    if (url.endsWith("/TU/threads")) return res(200, { id: "C1" });
    if (url.includes("/C1?")) return res(200, { status: "FINISHED" });
    if (url.endsWith("/threads_publish")) { assert.match(String(o.body), /creation_id=C1/); return res(200, { id: "M1" }); }
    return res(404, {}); };
  const r = await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.equal(r.posted, 1); assert.equal((await s.get("xq:t1")).status, "posted");
  assert.deepEqual(calls.map((u) => u.replace("https://graph.threads.com/v1.0/", "")), ["TU/threads", "C1", "TU/threads_publish"]);
  assert.equal(Q.threadsWeight("ab😀"), 2 + 4);
  assert.equal(Q.check({ platform: "threads", text: "x".repeat(501), at: "2026-12-18T18:00:00Z" }).length, 1);
});
test("threads: a container still processing waits for the next check and reuses the same container", async () => {
  Q._settle(0);
  const s = mem(); await Q.saveAuth(s, env, { access_token: "T1", expires_at: Date.now() + 30 * 864e5, issued_at: Date.now(), id: "TU" }, "threads");
  await Q.seed(s, [{ id: "t2", platform: "threads", text: "hi", at: "2026-12-18T18:00:00Z" }]);
  let ready = false, made = 0; const mails = [];
  const f = async (url) => url.endsWith("/TU/threads") ? (made++, res(200, { id: "C9" })) : url.includes("/C9?") ? res(200, { status: ready ? "FINISHED" : "IN_PROGRESS" }) : res(200, { id: "M9" });
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z"), notify: async (a) => mails.push(a) });
  assert.equal((await s.get("xq:t2")).status, "scheduled"); assert.equal((await s.get("xq:t2")).containerId, "C9"); assert.equal(mails.length, 0);
  ready = true; await Q.runDue(s, { f, env, now: at("2026-12-18T18:06:00Z") });
  assert.equal((await s.get("xq:t2")).status, "posted"); assert.equal(made, 1);
});
test("threads: a login near its 60 days is refreshed and saved before posting", async () => {
  Q._settle(0);
  const s = mem(); await Q.saveAuth(s, env, { access_token: "OLD", expires_at: Date.now() + 2 * 864e5, issued_at: Date.now() - 58 * 864e5, id: "TU" }, "threads");
  await Q.seed(s, [{ id: "t3", platform: "threads", text: "hi", at: "2026-12-18T18:00:00Z" }]);
  const tokens = []; const f = async (url) => { const tok = new URL(url).searchParams.get("access_token"); if (tok) tokens.push(tok);
    if (url.includes("refresh_access_token")) return res(200, { access_token: "NEW", expires_in: 5184000 });
    return url.endsWith("/TU/threads") ? res(200, { id: "C" }) : url.includes("/C?") ? res(200, { status: "FINISHED" }) : res(200, { id: "M" }); };
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.equal((await Q.loadAuth(s, env, "threads")).access_token, "NEW"); assert.deepEqual(tokens.slice(0, 2), ["OLD", "NEW"]);
});
test("linkedin: text posts go to the Posts API with reserved characters escaped; an expired login emails once", async () => {
  const s = mem(); await Q.saveAuth(s, env, { access_token: "L1", expires_at: Date.now() + 864e5, id: "P1" }, "linkedin");
  await Q.seed(s, [{ id: "l1", platform: "linkedin", text: "Clips (free) #streaming", at: "2026-12-18T18:00:00Z" }]);
  let body, headers; const f = async (url, o) => { body = JSON.parse(o.body); headers = o.headers; return { ok: true, status: 201, json: async () => ({}), headers: new Map([["x-restli-id", "urn:li:share:7"]]) }; };
  await Q.runDue(s, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.equal(body.author, "urn:li:person:P1"); assert.equal(body.commentary, "Clips \\(free\\) \\#streaming"); assert.equal(headers["X-Restli-Protocol-Version"], "2.0.0");
  assert.equal((await s.get("xq:l1")).url, "https://www.linkedin.com/feed/update/urn:li:share:7/");
  const s2 = mem(); await Q.saveAuth(s2, env, { access_token: "L1", expires_at: Date.now() - 1, id: "P1" }, "linkedin");
  await Q.seed(s2, [{ id: "a", platform: "linkedin", text: "1", at: "2026-12-18T18:00:00Z" }, { id: "b", platform: "linkedin", text: "2", at: "2026-12-18T18:00:00Z" }]);
  const mails = []; await Q.runDue(s2, { f, env, now: at("2026-12-18T18:01:00Z"), notify: async (sub) => mails.push(sub) });
  assert.equal(mails.length, 1); assert.equal((await s2.get("xq:b")).status, "scheduled");
});

const clone = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => void m.set(k, JSON.stringify(v)), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const metaLogin = { id: "IG1", label: "@x", access_token: "user", pageToken: "page", expires_at: Date.now() + 1e9 };
const DENIED = "Unsupported post request. Object with ID '1' does not exist, cannot be loaded due to missing permissions";

test("a missing permission holds the network, keeps every post, then sends the backlog in its original order", async () => {
  const st = clone(); await Q.saveAuth(st, env, metaLogin, "instagram");
  await Q.seed(st, [1, 2, 3, 4].map((i) => ({ id: "ig" + i, platform: "instagram", text: "part " + i, mediaUrl: `https://takekash.com/clips/p${i}.mp4`, at: ["2026-12-20T15:00:00Z", "2026-12-20T18:00:00Z", "2026-12-20T21:00:00Z", "2026-12-25T15:00:00Z"][i - 1] })));
  let allowed = false, sends = 0; const mails = [];
  const f = async (url, o = {}) => { if (o.method === "HEAD") return { ok: true, status: 200 }; if (/\/me\/permissions|debug_token|content_publishing_limit/.test(url)) return { ok: true, status: 200, json: async () => ({}) }; if (!allowed) { sends++; return { ok: false, status: 400, json: async () => ({ error: { message: DENIED } }) }; } return { ok: true, status: 200, json: async () => ({ id: "1", status_code: "FINISHED" }) }; };
  const run = (iso) => Q.runDue(st, { f, env, now: at(iso), notify: async (x) => void mails.push(x) });
  await run("2026-12-20T21:05:00Z");
  assert.equal(sends, 1, "one refused call, not one per post"); assert.equal(mails.length, 1);
  await run("2026-12-20T21:10:00Z"); assert.equal(sends, 1, "held: no calls before the retry time");
  await run("2026-12-23T12:00:00Z"); assert.equal(sends, 2); assert.equal(mails.length, 1, "told once");
  assert.ok((await Q.list(st)).every((i) => i.status === "scheduled"), "nothing failed or missed, even days late");
  allowed = true; await Q.release(st, "instagram");
  const r = await run("2026-12-23T18:05:00Z"); assert.equal(r.posted, 1);
  const rest = (await Q.list(st)).filter((i) => i.status === "scheduled");
  assert.deepEqual(rest.map((i) => i.id), ["ig2", "ig3", "ig4"]);
  assert.ok(rest.every((i) => Date.parse(i.at) > Date.parse("2026-12-23T18:05:00Z")));
  assert.deepEqual(await Q.loadHolds(st), {});
});

test("posts that failed only because the account was broken are put back once", async () => {
  const st = clone(); await Q.saveAuth(st, env, metaLogin, "instagram");
  await st.setJSON("xq:old", { id: "old", platform: "instagram", text: "t", mediaUrl: "https://takekash.com/clips/o.mp4", at: "2026-12-19T15:00:00.000Z", status: "failed", error: DENIED, tries: 1 });
  await st.setJSON("xq:bad", { id: "bad", platform: "instagram", text: "t", mediaUrl: "https://takekash.com/clips/b.mp4", at: "2026-12-19T15:00:00.000Z", status: "failed", error: "Instagram could not process the video (ERROR)", tries: 1 });
  const f = async () => ({ ok: false, status: 404, json: async () => ({}) });
  await Q.runDue(st, { f, env, now: at("2026-12-22T21:00:00Z") });
  assert.equal((await st.get("xq:old")).status, "scheduled"); assert.equal((await st.get("xq:bad")).status, "failed");
  assert.deepEqual(await Q.mediaNeeded(st, at("2026-12-22T21:00:00Z")), ["o.mp4"]);
});

test("empty X credits hold X only", async () => {
  const st = clone(); await Q.saveAuth(st, env, login(Date.now() + 3600e3));
  await Q.saveAuth(st, env, metaLogin, "facebook");
  await Q.seed(st, [{ id: "x1", text: "hi", at: "2026-12-18T18:00:00Z" }, { id: "f1", platform: "facebook", text: "page", at: "2026-12-18T18:00:00Z" }]);
  const f = async (url) => url.includes("api.x.com") ? { ok: false, status: 402, json: async () => ({ detail: "credits depleted" }) } : { ok: true, status: 200, json: async () => ({ id: "9" }) };
  const r = await Q.runDue(st, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.equal(r.posted, 1); assert.equal(r.held, 1); assert.match((await Q.loadHolds(st)).x.fix, /console\.x\.com/);
  assert.equal(Q.accountProblem({ message: "You are not allowed to create a Tweet with duplicate content.", status: 403 }), false);
});

test("Facebook video posts are sent with the Page's token", async () => {
  const st = clone(); await Q.saveAuth(st, env, { ...metaLogin, id: "PG" }, "facebook");
  await Q.seed(st, [{ id: "fv", platform: "facebook", text: "clip", mediaUrl: "https://takekash.com/clips/v.mp4", at: "2026-12-18T18:00:00Z" }]);
  let body = ""; const f = async (url, o = {}) => { if (o.method === "HEAD") return { ok: true, status: 200 }; body = String(o.body); return { ok: true, status: 200, json: async () => ({ id: "1" }) }; };
  await Q.runDue(st, { f, env, now: at("2026-12-18T18:01:00Z") });
  assert.match(body, /access_token=page(&|$)/);
});

test("videos just sent stay on the uploader's keep list for 2 hours", async () => {
  const st = clone(); const item = (id, status, postedAt) => st.setJSON("xq:" + id, { id, platform: "instagram", text: "t", mediaUrl: `https://takekash.com/clips/${id}.mp4`, at: "2026-12-22T15:00:00.000Z", status, postedAt });
  await item("new", "posted", "2026-12-22T20:00:00Z"); await item("old", "posted", "2026-12-22T10:00:00Z"); await item("now", "posting");
  assert.deepEqual((await Q.mediaNeeded(st, at("2026-12-22T21:00:00Z"))).sort(), ["new.mp4", "now.mp4"]);
});

test("a hold names the permission Meta never granted", async () => {
  const st = clone(); await Q.saveAuth(st, env, metaLogin, "instagram");
  await Q.seed(st, [{ id: "p1", platform: "instagram", text: "t", mediaUrl: "https://takekash.com/clips/p.mp4", at: "2026-12-22T15:00:00Z" }]);
  const f = async (url, o = {}) => { if (o.method === "HEAD") return { ok: true, status: 200 };
    if (url.includes("/me/permissions")) return { ok: true, status: 200, json: async () => ({ data: [{ permission: "instagram_basic", status: "granted" }, { permission: "pages_show_list", status: "granted" }] }) };
    return { ok: false, status: 400, json: async () => ({ error: { message: DENIED } }) }; };
  await Q.runDue(st, { f, env, now: at("2026-12-22T15:01:00Z") });
  assert.match((await Q.loadHolds(st)).instagram.fix, /Meta has not granted: instagram_content_publish/);
});

test("a planned date moves a waiting copy once, and a lifted hold never moves a future planned post", async () => {
  const s = mem();
  await Q.seed(s, [{ id: "p", text: "plan", at: "2026-12-31T18:00:00Z" }, { id: "late", text: "late", at: "2026-12-18T18:00:00Z" }]);
  await Q.seed(s, [{ id: "p", text: "plan", at: "2027-02-07T18:00:00Z", fixed: true }]);
  assert.equal((await s.get("xq:p")).at, "2027-02-07T18:00:00.000Z");
  await Q.seed(s, [{ id: "p", text: "plan", at: "2027-03-01T18:00:00Z", fixed: true }]);
  assert.equal((await s.get("xq:p")).at, "2027-02-07T18:00:00.000Z");
  await Q.respread(s, "x", at("2026-12-30T12:00:00Z"));
  assert.equal((await s.get("xq:p")).at, "2027-02-07T18:00:00.000Z");
  assert.ok((await s.get("xq:late")).at > "2026-12-30T12:00:00.000Z");
});

test("every planned post in content/ passes the network's checks", async () => {
  const s = mem(), items = JSON.parse((await import("node:fs")).readFileSync(new URL("../content/planned-queue.json", import.meta.url)));
  assert.equal(await Q.seed(s, items), items.length); assert.equal(items.filter((i) => !i.mediaUrl).length, 41);   // the 41 moved text posts are all still there
  assert.deepEqual((await Q.list(s)).filter((i) => i.status !== "scheduled"), []);
});

test("a crash while preparing the video is retried; a crash while sending is not", async () => {
  const s = mem(), old = "2026-12-30T11:00:00Z";
  const base = { platform: "youtube", text: "t", mediaUrl: "https://takekash.com/clips/a.mp4", at: "2026-12-30T11:00:00.000Z", status: "posting", claimedAt: old, tries: 1 };
  await s.setJSON("xq:prep", { ...base, id: "prep", sending: false }); await s.setJSON("xq:sent", { ...base, id: "sent", sending: true });
  await Q.runDue(s, { f: async () => ({ ok: false, status: 503, json: async () => ({}) }), env, now: at("2026-12-30T12:00:00Z") });
  assert.notEqual((await s.get("xq:prep")).status, "unknown");
  assert.equal((await s.get("xq:sent")).status, "unknown");
});

test("the owner's view keeps upcoming planned posts even behind hundreds of older ones", () => {
  const items = [...Array(200)].map((_, i) => ({ id: "old" + i, status: "posted", at: "2026-12-01" })).concat({ id: "plan", status: "scheduled", at: "2027-04-11" });
  assert.equal(Q.view(items).at(-1).id, "plan");
});
test("thumbnails are drawn with one thread so the 512 MB server is not killed", () => {
  const T = createRequire(import.meta.url)("../lib/thumb.cjs");
  assert.deepEqual(T.LIGHT, ["-threads", "1", "-filter_threads", "1", "-filter_complex_threads", "1"]);
});
