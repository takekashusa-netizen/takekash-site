import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "autofeed-"));
const req = createRequire(import.meta.url);
const PB = req("../lib/playbook.cjs"), F = req("../lib/autofeed.cjs"), Q = req("../lib/xqueue.cjs"), social = req("../lib/social.cjs"), thumb = req("../lib/thumb.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => void m.set(k, JSON.stringify(v)), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const env = { EDGE_SECRET: "test-secret-for-autofeed", YOUTUBE_CLIENT_ID: "y", YOUTUBE_CLIENT_SECRET: "s" };
const login = (id) => ({ id, label: "@" + id, access_token: "t", pageToken: "pt", refresh_token: "r", expires_at: Date.now() + 1e9 });
const NOW = new Date("2026-12-22T21:00:00Z");
const connect = async (s, nets) => { for (const n of nets) await Q.saveAuth(s, env, login(n), n); };
const game = { title: "Warzone win", video: "https://takekash.com/clips/warzone_01.mp4" };
const clip = { title: "Kai Cenat Called Me Out Part 1", video: "https://takekash.com/clips/interview2_window01.mp4" };

test("each network gets its own words, inside that network's limits", () => {
  const long = { title: "The wildest Warzone resurgence fight anybody has ever seen on this stream, a full one versus three comeback win" };
  const by = Object.fromEntries(PB.NETWORKS.map((n) => [n, PB.compose(n, long)]));
  assert.equal(by.youtube.category, "warzone");
  assert.ok(by.youtube.title.length <= 100 && by.youtube.title.endsWith("#Shorts")); assert.ok(by.youtube.tags.join(",").length <= 500 && by.youtube.tags.length > 4);
  assert.ok((by.instagram.text.match(/#/g) || []).length <= 5); assert.equal((by.threads.text.match(/#/g) || []).length, 1);
  assert.ok(Q.weight(by.x.text) <= 280 && !/https?:/.test(by.x.text));
  assert.ok(/takekash\.com/.test(by.facebook.text) && /takekash\.com/.test(by.youtube.text) && !/https?:/.test(by.tiktok.text));
  assert.equal(new Set(PB.NETWORKS.map((n) => by[n].text)).size, PB.NETWORKS.length);
  assert.equal(by.youtube.privacy, "public"); assert.equal(PB.compose("youtube", clip).privacy, "private");
  for (const n of PB.NETWORKS) assert.ok(!/gtaxzombies/i.test(PB.compose(n, clip).text), n);
});

test("category is detected, and the owner's rules override it per category and per network", () => {
  assert.equal(PB.detect(clip), "interview"); assert.equal(PB.detect({ title: "Apex third party" }), "apex"); assert.equal(PB.detect({ title: "nice one" }), "gaming");
  assert.equal(PB.detect({ title: "nice one", category: "music" }), "music");
  for (const c of ["schedule1", "nba2k", "arcraiders", "mw4", "brawlhalla", "warzone", "apex"]) assert.equal(PB.rules(c, "youtube").privacy, "public", c);
  for (const c of ["interview", "gaming", "gta"]) assert.equal(PB.rules(c, "youtube").privacy, "private", c);
  const rules = PB.cleanOverrides({ interview: { hashtags: "#One, two", cta: "Sub now." }, "interview.instagram": { hashtags: ["igonly"] }, "*.youtube": { privacy: "public" }, "interview.x": { off: true }, nope: { cta: "x" }, "gaming.myspace": { cta: "x" }, "gaming": { link: "javascript:alert(1)" } });
  assert.deepEqual(Object.keys(rules).sort(), ["*.youtube", "interview", "interview.instagram", "interview.x"]);
  assert.match(PB.compose("facebook", clip, rules).text, /Sub now\.[\s\S]*#one #two/);
  assert.match(PB.compose("instagram", clip, rules).text, /#igonly/);
  assert.equal(PB.compose("youtube", clip, rules).privacy, "public"); assert.equal(PB.compose("x", clip, rules).off, true);
});

test("one clip goes to every connected network once, at free times; legal claims wait for the owner", async () => {
  const s = mem(); await connect(s, ["instagram", "facebook", "youtube"]);
  const r = await F.fanout(s, env, game, { now: NOW });
  assert.deepEqual(r.queued.map((q) => q.network).sort(), ["facebook", "instagram", "youtube"]);
  assert.equal((await F.fanout(s, env, game, { now: NOW })).queued.length, 0);
  const two = await F.fanout(s, env, { ...game, title: "Warzone win 2", video: "https://takekash.com/clips/warzone_02.mp4" }, { now: NOW });
  for (const q of two.queued) assert.notEqual(q.at, r.queued.find((a) => a.network === q.network).at);
  const held = await F.fanout(s, env, { title: "Rapper charged with assault", video: "https://takekash.com/clips/l.mp4" }, { now: NOW });
  assert.equal(held.held, true); assert.equal(held.queued.length, 0);
  assert.equal((await Q.list(s)).length, 6);
});

test("mirror gives queued videos their missing networks and a quiet TikTok calendar entry", async () => {
  const s = mem(); await connect(s, ["instagram", "facebook", "youtube"]);
  await Q.seed(s, [{ id: "fb-a", platform: "facebook", text: "old words", label: game.title, mediaUrl: game.video, at: "2026-12-22T21:15:00Z" }]);
  const a = await F.mirror(s, env, NOW);
  assert.deepEqual([a.queued, a.tiktok], [2, 1]);
  assert.deepEqual(await F.mirror(s, env, NOW), { queued: 0, tiktok: 0 });
  const yt = (await Q.list(s)).find((i) => i.platform === "youtube"); assert.equal(yt.at, "2026-12-22T21:20:00.000Z");
  const posts = await social.list(s); assert.deepEqual(posts[0].platforms, ["tiktok"]); assert.equal(posts[0].quiet, true);
  const mails = []; await social.runDue(s, async (p) => mails.push(p), new Date("2026-12-23T00:00:00Z")); assert.equal(mails.length, 0);
});

test("the YouTube channel is gaming only: interviews go to the other networks, never there", async () => {
  const s = mem(); await connect(s, ["instagram", "facebook", "youtube"]);
  const r = await F.fanout(s, env, clip, { now: NOW });
  assert.deepEqual(r.queued.map((q) => q.network).sort(), ["facebook", "instagram"]); assert.deepEqual(r.skipped, ["youtube"]);
  for (const c of ["interview", "podcast"]) assert.equal(PB.rules(c, "youtube").off, true, c);
  for (const c of ["schedule1", "nba2k", "gta", "gaming"]) assert.equal(PB.rules(c, "youtube").off, false, c);
  assert.equal(PB.rules("interview", "facebook").off, false);
});

test("a stream clip on the calendar is posted to YouTube by the queue, not a second time by the Mac bridge", async () => {
  const s = mem(); await connect(s, ["instagram", "youtube"]);
  const { post } = await social.upsert(s, { platforms: ["tiktok", "youtube"], caption: "c", title: "Warzone win", mediaUrl: "https://example.com/r/clip.mp4", scheduledAt: "2026-12-23T18:00:00Z", schedule: true }, NOW);
  await F.mirror(s, env, NOW);
  assert.deepEqual((await s.get(`post:${post.id}`)).platforms, ["tiktok"]);
  assert.deepEqual((await Q.list(s)).map((i) => i.platform).sort(), ["instagram", "youtube"]);
});

test("a text post carries the owner's words and link", async () => {
  const s = mem(); await connect(s, ["x", "facebook", "instagram"]);
  const r = await F.fanout(s, env, { title: "New guide is live", link: "https://takekash.com/blog/g" }, { now: NOW });
  assert.deepEqual(r.queued.map((q) => q.network).sort(), ["facebook", "x"]);
  for (const i of await Q.list(s)) { assert.match(i.text, /^New guide is live\n\nhttps:\/\/takekash\.com\/blog\/g\n#/); }
});

test("the queue uploads to YouTube with its title, tags and thumbnail, renewing the hourly login first", async () => {
  const s = mem(); await Q.saveAuth(s, env, { ...login("UC1"), expires_at: Date.now() - 1 }, "youtube");
  fs.mkdirSync(path.join(process.env.DATA_DIR, "clips"), { recursive: true });
  const file = path.join(process.env.DATA_DIR, "clips", "interview2_window01.mp4");
  let ffmpeg = true; try { execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=navy:s=540x960:d=1", "-pix_fmt", "yuv420p", "-y", file]); } catch { ffmpeg = false; fs.writeFileSync(file, "video"); }
  await Q.seed(s, [{ id: "yt1", platform: "youtube", text: clip.title, label: clip.title, mediaUrl: clip.video, at: "2026-12-22T20:55:00Z" }]);
  const calls = [];
  const f = async (url, o = {}) => {
    calls.push([url, o]); if (o.method === "HEAD") return { ok: true, status: 200 };
    if (url.includes("oauth2.googleapis.com")) return { ok: true, status: 200, json: async () => ({ access_token: "new", expires_in: 3600 }) };
    if (url.includes("uploadType=resumable")) return { ok: true, status: 200, json: async () => ({}), headers: new Map([["location", "https://upload.example/1"]]) };
    return { ok: true, status: 200, json: async () => ({ id: "VID" }) };
  };
  const r = await Q.runDue(s, { f, env, now: NOW });
  assert.equal(r.posted, 1, JSON.stringify(await s.get("xq:yt1")));
  const body = JSON.parse(calls.find(([u]) => u.includes("uploadType=resumable"))[1].body);
  assert.match(body.snippet.title, /Part 1.*#Shorts$/); assert.ok(body.snippet.tags.length > 3); assert.equal(body.status.privacyStatus, "private");
  if (ffmpeg) assert.ok(calls.some(([u]) => u.includes("thumbnails/set?videoId=VID")));
  assert.equal((await Q.loadAuth(s, env, "youtube")).refresh_token, "r");
});

test("thumbnail lines fit the frame and the part number gets its own badge", () => {
  const l = thumb.layout("Kai Cenat Called Me Out Part 12 | Street Interview");
  assert.equal(l.part, 12); assert.ok(l.lines.every((x) => x.length <= 16)); assert.ok(!l.lines.join(" ").includes("PART"));
});

test("Meta check names an unticked Instagram account and the Business Portfolio permission", async () => {
  const req2 = (await import("module")).createRequire(import.meta.url);
  const X = req2("../lib/platforms.cjs");
  const auth = { id: "178", label: "@tk", access_token: "u", pageToken: "p" };
  const fake = (targets, probeOk) => async (url) => {
    const ok = (j) => ({ ok: true, json: async () => j });
    if (url.includes("debug_token")) return ok({ data: { is_valid: true, scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list"], granular_scopes: [{ scope: "instagram_content_publish", target_ids: targets }] } });
    return probeOk ? ok({ data: [] }) : { ok: false, status: 400, json: async () => ({ error: { message: "Object does not exist" } }) };
  };
  const env = { META_APP_ID: "1", META_APP_SECRET: "s" };
  const unticked = await X.metaCheck(fake(["999"], false), env, "instagram", auth);
  assert.match(X.metaWhy("instagram", unticked), /not ticked/);
  const portfolio = await X.metaCheck(fake(["178"], false), env, "instagram", auth);
  assert.match(X.metaWhy("instagram", portfolio), /ads_read/);
  const fine = await X.metaCheck(fake(["178"], true), env, "instagram", auth);
  assert.equal(X.metaWhy("instagram", fine), "");
  assert.ok(!JSON.stringify(fine).includes('"u"') && !JSON.stringify(fine).includes('"p"'), "no tokens in the result");
});

test("Schedule 1 shorts: own words, own cover, read from the site's folder, and a post on every connected network", async () => {
  assert.equal(PB.detect({ title: "My Van Blew Up on Day One in Schedule 1" }), "schedule1");
  assert.equal(PB.detect({ title: "Our posting schedule is live" }) === "schedule1", false);
  const planned = JSON.parse(fs.readFileSync(new URL("../content/planned-queue.json", import.meta.url), "utf8")).filter((i) => i.category === "schedule1" && i.platform === "facebook");
  assert.ok(planned.length >= 5);
  for (const i of planned) { const own = thumb.short(i.mediaUrl); assert.ok(own?.video && own.cover, `${i.mediaUrl} needs its video and cover in shorts/`); assert.ok(fs.statSync(own.video).size < 20e6); }
  assert.equal(thumb.short("https://takekash.com/shorts/../lib/x.mp4"), null); assert.equal(thumb.short("https://evil.example/shorts/a.mp4"), null);
  const s = mem(); await connect(s, ["facebook", "youtube", "instagram"]);
  await Q.seed(s, planned); await F.mirror(s, env, new Date("2026-12-31T12:00:00Z")); await F.mirror(s, env, new Date("2026-12-31T12:05:00Z"));
  const all = await Q.list(s);
  for (const net of ["facebook", "youtube", "instagram"]) assert.equal(all.filter((i) => i.platform === net).length, planned.length, net);
  const f = async () => { throw new Error("must not download our own file"); };
  assert.equal((await Q.videoFile(f, planned[0].mediaUrl, true)).file, thumb.short(planned[0].mediaUrl).video);
  const yt = PB.compose("youtube", planned[0]); assert.match(yt.title, /Schedule 1.*#Shorts$/); assert.ok(yt.title.length <= 100); console.log(yt.title, "|", PB.compose("tiktok", planned[0]).text);
});

test("our own series keeps its day when the backlog already holds that time", async () => {
  const s = mem(); await connect(s, ["facebook", "youtube"]);
  const at = "2026-12-31T15:00:00Z", now = new Date("2026-12-31T12:00:00Z");
  await Q.seed(s, [{ id: "old", platform: "youtube", text: "old", label: "old", mediaUrl: "https://takekash.com/clips/old.mp4", at: "2026-12-31T15:05:00Z" },
    { id: "own", platform: "facebook", text: "Van", title: "Van", category: "schedule1", mediaUrl: "https://takekash.com/shorts/schedule-1-van-blew-up.mp4", at, fixed: true }]);
  await F.mirror(s, env, now);
  const y = (await Q.list(s)).find((i) => i.platform === "youtube" && /shorts/.test(i.mediaUrl)); assert.equal(y.at, "2026-12-31T15:35:00.000Z"); assert.equal(y.fixed, true);
});

test("Meta check says when no Instagram account is linked to the Page, instead of blaming permissions", async () => {
  const X = req("../lib/platforms.cjs"), auth = { id: "178", label: "@tk", access_token: "u", pageToken: "p" };
  const fake = (page) => async (url) => {
    const ok = (j) => ({ ok: true, json: async () => j });
    if (url.includes("debug_token")) return ok({ data: { is_valid: true, scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list", "ads_read"] } });
    if (url.includes("me/accounts")) return ok({ data: [page] });
    return { ok: false, status: 400, json: async () => ({ error: { message: "Object does not exist" } }) };
  };
  const env = { META_APP_ID: "1", META_APP_SECRET: "s" };
  const why = X.metaWhy("instagram", await X.metaCheck(fake({ id: "1", name: "TakeKash" }), env, "instagram", auth));
  assert.match(why, /No Instagram account is linked to the TakeKash Page/); assert.match(why, /@tk/);
  assert.equal(X.metaWhy("instagram", await X.metaCheck(fake({ id: "1", name: "TakeKash", instagram_business_account: { id: "178" } }), env, "instagram", auth)), "");
});
