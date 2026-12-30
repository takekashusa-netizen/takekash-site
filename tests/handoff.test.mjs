import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const req = createRequire(import.meta.url), H = req("../lib/handoff.cjs"), xq = req("../lib/xqueue.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), setJSON: async (k, v) => m.set(k, JSON.parse(JSON.stringify(v))), delete: async (k) => m.delete(k), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const T0 = new Date("2026-12-18T12:00:00Z"), later = (h) => new Date(T0.getTime() + h * 3600e3);
const env = { EDGE_SECRET: "test-secret-for-handoff", SITE_URL: "https://takekash.com" };

test("a task with the same key is never doubled; a claim holds it until the lease runs out", async () => {
  const s = mem(); const a = await H.add(s, { title: "Upload clip", owner: "mac", key: "clip:a" }, { now: T0 });
  assert.equal((await H.add(s, { title: "Upload clip", owner: "mac", key: "clip:a" }, { now: T0 })).existed, true);
  assert.equal((await H.list(s)).length, 1);
  await H.claim(s, a.id, "mac-job", { now: T0 });
  await assert.rejects(H.claim(s, a.id, "someone-else", { now: later(0.1) }), /Already being worked/);
  assert.equal((await H.tidy(s, { now: later(1) })).reopened, 1);
  assert.equal((await H.get(s, a.id)).status, "open");
});

test("three failures hand the task to the owner with the real reason, and flag it to be emailed", async () => {
  const s = mem(); const a = await H.add(s, { title: "Refill queue", owner: "claude" }, { now: T0 });
  await H.fail(s, a.id, "no token", { now: T0 }); await H.fail(s, a.id, "no token", { now: T0 });
  assert.equal((await H.get(s, a.id)).owner, "claude");
  const t = await H.fail(s, a.id, "still no token", { now: T0 });
  assert.equal(t.owner, "you"); assert.equal(t.notified, false); assert.match(t.detail, /still no token/);
});

test("a machine-owned task that is 6+ hours overdue goes to the owner; one that is not overdue stays", async () => {
  const s = mem(); await H.add(s, { title: "late", owner: "mac", due: T0.toISOString() }, { now: T0 }); await H.add(s, { title: "fine", owner: "mac", due: later(10).toISOString() }, { now: T0 });
  assert.equal((await H.tidy(s, { now: later(7) })).escalated, 1);
  assert.deepEqual((await H.list(s)).map((t) => [t.title, t.owner]).sort(), [["fine", "mac"], ["late", "you"]]);
});

test("sweep opens a task for a missing variable, emails once, and closes it when the variable appears", async () => {
  const s = mem(), mails = []; const notify = async (subj, body) => mails.push([subj, body]);
  const ctx = (e) => ({ social: s, xq, env: e, f: async () => ({ ok: true }) });
  await H.sweep(s, ctx(env), { now: T0, notify });
  assert.ok((await H.list(s)).find((t) => t.key === "vars" && t.owner === "you"));
  const n1 = mails.length; assert.equal(n1, 1); assert.match(mails[0][1], /ANTHROPIC_API_KEY/);
  await H.sweep(s, ctx(env), { now: later(0.25), notify }); assert.equal(mails.length, 1, "no repeat email");
  const full = { ...env, STRIPE_SECRET_KEY: "x", STRIPE_WEBHOOK_SECRET: "x", ANTHROPIC_API_KEY: "x", GITHUB_DISPATCH_TOKEN: "x" };
  await H.sweep(s, ctx(full), { now: later(0.5), notify });
  assert.equal((await H.list(s)).find((t) => t.key === "vars").status, "done");
});

test("a clip that posts in 2 hours and is not uploaded becomes a Mac task with the exact command, then closes once it is up", async () => {
  const s = mem(); await xq.seed(s, [{ id: "ig-1", platform: "instagram", text: "c", mediaUrl: "https://takekash.com/clips/a.mp4", at: later(2).toISOString() }]);
  let up = false; const f = async () => ({ ok: up });
  await H.sweep(s, { social: s, xq, env, f }, { now: T0 });
  const t = (await H.list(s)).find((x) => x.key === "clip:a.mp4"); assert.equal(t.owner, "mac"); assert.match(t.cmd, /clip_stage\.sh/);
  up = true; await H.sweep(s, { social: s, xq, env, f }, { now: later(0.25) });
  assert.equal((await H.get(s, t.id)).status, "done");
});

test("a failed post caused by login goes to the owner; other failures go to Claude", async () => {
  const s = mem(); await xq.seed(s, [{ id: "a", text: "x", at: later(-1).toISOString() }, { id: "b", text: "y", at: later(-1).toISOString() }]);
  for (const [id, error] of [["a", "Facebook is not connected for the queue"], ["b", "Graph API error 500"]]) { const p = await s.get(`xq:${id}`); p.status = "failed"; p.error = error; await s.setJSON(`xq:${id}`, p); }
  await H.sweep(s, { social: s, xq, env, f: async () => ({ ok: true }) }, { now: T0 });
  const owners = Object.fromEntries((await H.list(s)).filter((t) => t.key.startsWith("post:")).map((t) => [/not connected/.test(t.detail) ? "a" : "b", t.owner])); assert.deepEqual(owners, { a: "you", b: "claude" });
});

test("the brief carries the rules, who owns each step, and the open work", async () => {
  const s = mem(); await H.add(s, { title: "Upload clip", owner: "mac", cmd: "bash ~/x.sh", priority: 1 }, { now: T0 });
  const b = H.brief(await H.list(s), null, [{ step: "Stage", owner: "mac", how: "hourly" }], ["No secrets in chat."], []);
  for (const w of ["No secrets in chat.", "Stage: Your Mac", "Upload clip", "bash ~/x.sh", "claim"]) assert.ok(b.includes(w), w);
});

test("standing tasks open from the list and close when a line is removed from it", async () => {
  const s = mem(), st = [{ key: "st:a", title: "Do A", owner: "you", priority: 2 }, { key: "st:b", title: "Do B", owner: "claude" }];
  const run = (standing, now) => H.sweep(s, { social: s, xq, env, f: async () => ({ ok: true }), standing }, { now });
  await run(st, T0); assert.equal((await H.list(s)).filter((t) => t.key.startsWith("st:") && t.status === "open").length, 2);
  await run([st[1]], later(0.25)); assert.equal((await H.list(s)).find((t) => t.key === "st:a").status, "done");
});

test("a helper agent gets the most urgent job in its own lane only, never the owner's tasks, and never sees the shell command", async () => {
  const s = mem();
  await H.add(s, { title: "low", owner: "agent", priority: 3, cmd: "rm -rf /" }, { now: T0 });
  const hi = await H.add(s, { title: "urgent", owner: "agent", priority: 1, cmd: "echo hi" }, { now: T0 });
  await H.add(s, { title: "mine", owner: "you", priority: 1 }, { now: T0 }); await H.add(s, { title: "mac job", owner: "mac", priority: 1 }, { now: T0 });
  const t = await H.next(s, "agent", "agent", { now: T0 });
  assert.equal(t.id, hi.id); assert.equal(t.status, "claimed"); assert.equal(H.forWorker(t).cmd, undefined);
  assert.equal((await H.next(s, "agent", "agent", { now: T0 })).title, "low");
  assert.equal(await H.next(s, "agent", "agent", { now: later(0.1) }), null);
  await assert.rejects(H.next(s, "you", "agent"), /Unknown lane/);
  assert.equal((await H.next(s, "agent", "agent", { now: later(1) })).title, "urgent");
});

test("Kash Bots: each one reports its job and steps; online only if seen in the last 15 minutes; trail keeps the newest", async () => {
  const B = req("../lib/kashbots.cjs"), s = mem();
  await B.report(s, { who: "Clip Cutter", job: "Cuts and files the clips", status: "working", doing: "rendering segment 3", step: "got the video" }, { now: T0 });
  await B.report(s, { who: "Clip Cutter", step: "rendered 3 parts" }, { now: later(0.1) });
  await B.report(s, { who: "Site Fixer", job: "Ships site fixes", status: "idle" }, { now: later(0.05) });
  const now = await B.list(s, { now: later(0.2) });
  assert.deepEqual(now.map((b) => [b.who, b.online]), [["Clip Cutter", true], ["Site Fixer", true]]);
  assert.equal(now[0].job, "Cuts and files the clips"); assert.equal(now[0].trail[0].msg, "rendered 3 parts"); assert.equal(now[0].doing, "rendering segment 3");
  const stale = await B.list(s, { now: later(1) }); assert.ok(stale.every((b) => !b.online));
  await assert.rejects(B.report(s, { who: "  " }), /who is reporting/);
  assert.match(B.briefLines(stale).join("\n"), /offline/);
});

test("Kash Bots: a bot that reports every 3 hours stays online for about 4 hours, a 15-minute one does not", async () => {
  const B = req("../lib/kashbots.cjs"), s = mem();
  await B.report(s, { who: "Site Fixer", everyMin: 180, job: "j", status: "idle" }, { now: T0 });
  await B.report(s, { who: "Auto Poster", job: "j", status: "idle" }, { now: T0 });
  const l = await B.list(s, { now: later(3) });
  assert.deepEqual(l.map((b) => [b.who, b.online]), [["Site Fixer", true], ["Auto Poster", false]]);
  assert.ok(!(await B.list(s, { now: later(5) })).find((b) => b.who === "Site Fixer").online);
});

test("posts that failed for one reason are one task, and a standing task you tick off does not come back", async () => {
  const s = mem(), run = (now) => H.sweep(s, { social: s, xq, env, f: async () => ({ ok: true }), standing: [{ key: "st:a", title: "Do A", owner: "you" }] }, { now });
  await xq.seed(s, [1, 2, 3, 4].map((n) => ({ id: "p" + n, text: "t" + n, at: later(-1).toISOString() })));
  for (const n of [1, 2, 3, 4]) { const p = await s.get(`xq:p${n}`); p.status = "failed"; p.error = n === 4 ? "Video too long" : `Graph API error ${500 + n} on https://x.example/${n}`; await s.setJSON(`xq:p${n}`, p); }
  await run(T0); const posts = (await H.list(s)).filter((t) => t.key.startsWith("post:")); assert.equal(posts.length, 2); assert.ok(posts.some((t) => /^3 X posts failed/.test(t.title)));
  await H.complete(s, (await H.list(s)).find((t) => t.key === "st:a").id, "", { now: T0 }); await run(later(1)); await run(later(24 * 8)); await run(later(24 * 8 + 1));
  assert.ok(!(await H.list(s)).some((t) => t.key === "st:a" && t.status === "open"));
});
