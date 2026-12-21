// Meta (Facebook Page + Instagram) posting in the TakeKash post queue (lib/xqueue.cjs).
import test from "node:test"; import assert from "node:assert/strict";
test("meta: page videos post with the Page token; a refused Page token falls back to the personal one; login errors email once a day", async () => {
  const mk = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
  const Q = (await import("node:module")).createRequire(import.meta.url)("../lib/xqueue.cjs");
  const env = { EDGE_SECRET: "test-secret-test-secret-test-secret" }, now = new Date("2026-12-21T15:05:00Z");
  // 1) Facebook video goes out with the Page token
  let st = mk(), used = [];
  await Q.seed(st, [{ id: "fbv", platform: "facebook", text: "clip", mediaUrl: "https://takekash.com/a.mp4", at: "2026-12-21T15:00:00Z" }]);
  await Q.saveAuth(st, env, { id: "PAGE1", label: "Page", access_token: "USER", pageToken: "PAGE", expires_at: Date.now() + 1e9 }, "facebook");
  let f = async (url, o = {}) => { if (o.method === "HEAD") return { ok: true, status: 200 }; used.push(new URLSearchParams(String(o.body || "")).get("access_token")); return { ok: true, status: 200, json: async () => ({ id: "v1" }) }; };
  let r = await Q.runDue(st, { f, env, now, notify: async () => {} });
  assert.equal(r.posted, 1); assert.deepEqual(used, ["PAGE"]);
  // 2) Instagram: Page token refused -> personal token used, post goes out
  st = mk(); used = [];
  await Q.seed(st, [{ id: "ig", platform: "instagram", text: "reel", mediaUrl: "https://takekash.com/b.mp4", at: "2026-12-21T15:00:00Z" }]);
  await Q.saveAuth(st, env, { id: "IG1", label: "@x", access_token: "USER", pageToken: "PAGE", expires_at: Date.now() + 1e9 }, "instagram");
  f = async (url, o = {}) => {
    if (o.method === "HEAD") return { ok: true, status: 200 };
    const t = new URLSearchParams(String(o.body || "")).get("access_token") || new URL(url).searchParams.get("access_token"); used.push(t);
    if (t === "PAGE" && /\/media$/.test(url)) return { ok: false, status: 400, json: async () => ({ error: { message: "Unsupported post request. Object with ID 'IG1' does not exist, cannot be loaded due to missing permissions" } }) };
    return { ok: true, status: 200, json: async () => ({ id: "c1", status_code: "FINISHED" }) };
  };
  r = await Q.runDue(st, { f, env, now, notify: async () => {} });
  assert.equal(r.posted, 1); assert.equal(used[0], "PAGE"); assert.ok(used.slice(1).every((t) => t === "USER"));
  // 3) Both tokens refused on several posts: each post is marked failed, but the owner gets one email for the day
  st = mk(); const mails = [];
  await Q.seed(st, [1, 2, 3].map((n) => ({ id: "fb" + n, platform: "facebook", text: "clip " + n, mediaUrl: `https://takekash.com/${n}.mp4`, at: "2026-12-21T15:00:00Z" })));
  await Q.saveAuth(st, env, { id: "PAGE1", label: "Page", access_token: "USER", pageToken: "PAGE", expires_at: Date.now() + 1e9 }, "facebook");
  f = async (url, o = {}) => o.method === "HEAD" ? { ok: true, status: 200 } : { ok: false, status: 403, json: async () => ({ error: { message: "(#100) No permission to publish the video" } }) };
  for (let i = 0; i < 3; i++) await Q.runDue(st, { f, env, now: new Date(now.getTime() + i * 5 * 60e3), notify: async (s, t) => void mails.push([s, t]) });
  const items = await Q.list(st);
  assert.ok(items.every((x) => x.status === "failed" && /No permission/.test(x.error)));
  assert.equal(mails.length, 1); assert.match(mails[0][1], /Reconnect at https:\/\/takekash.com\/post/);
  // next day a still-broken login emails again
  await Q.seed(st, [{ id: "fb4", platform: "facebook", text: "clip 4", mediaUrl: "https://takekash.com/4.mp4", at: "2026-12-22T16:00:00Z" }]);
  await Q.runDue(st, { f, env, now: new Date("2026-12-22T16:05:00Z"), notify: async (s, t) => void mails.push([s, t]) });
  assert.equal(mails.length, 2);
});
