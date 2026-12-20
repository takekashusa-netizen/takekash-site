import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const req = createRequire(import.meta.url), K = req("../lib/kashflow.cjs"), kb = req("../lib/kashbots.cjs");
const mem = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), setJSON: async (k, v) => m.set(k, JSON.parse(JSON.stringify(v))), delete: async (k) => m.delete(k), list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const stores = () => ({ kashflow: mem(), social: mem(), handoff: mem() });
const T0 = new Date("2026-12-20T12:00:00Z");
const sent = []; const mail = { send: async (_e, m) => sent.push(m) };
const mk = (over = {}) => ({ env: {}, f: async () => { throw new Error("no network in test"); }, mail, social: req("../lib/social.cjs"), kashbots: kb, now: T0, ...over });

test("templates fill from earlier steps and the input; missing values become empty", () => {
  assert.equal(K.tpl("Hi {{input.name}} {{a.b.c}}!", { input: { name: "Kash" }, a: { b: { c: 7 } } }), "Hi Kash 7!");
  assert.equal(K.tpl({ x: ["{{nope}}"] }, {}).x[0], "");
});

test("a flow runs its steps in order, passes results forward, keeps a run log and reports to its Kash Bot", async () => {
  const st = stores();
  const fl = await K.saveFlow(st.kashflow, { id: "hello-mail", name: "Hello mail", owner: "Mail Bot", steps: [{ action: "set", as: "pick", args: { who: "owner@takekash.com" } }, { action: "mail", args: { to: "{{pick.who}}", subject: "Hi", html: "<p>{{input.msg}}</p>" } }] });
  const rec = await K.run(st, fl, { msg: "it works" }, mk());
  assert.equal(rec.ok, true); assert.equal(sent.at(-1).to, "owner@takekash.com"); assert.match(sent.at(-1).html, /it works/);
  assert.equal((await K.runsOf(st.kashflow, "hello-mail")).length, 1);
  const bots = await kb.list(st.handoff, { now: T0 }); assert.equal(bots[0].who, "Mail Bot"); assert.equal(bots[0].status, "idle");
});

test("a failing step stops the flow, is logged with the real reason, and the bot shows blocked", async () => {
  const st = stores(); const fl = await K.saveFlow(st.kashflow, { id: "bad", steps: [{ action: "llm", args: { prompt: "hi" } }, { action: "mail", args: { to: "a@b.co", subject: "x" } }] });
  const before = sent.length, rec = await K.run(st, fl, {}, mk());
  assert.equal(rec.ok, false); assert.match(rec.error, /No local model/); assert.equal(rec.steps.length, 1); assert.equal(sent.length, before);
  assert.equal((await kb.list(st.handoff, { now: T0 }))[0].status, "blocked");
});

test("outside addresses are refused unless the owner lists them; takekash.com and its subdomains are fine", async () => {
  assert.equal(K.hostOk("https://takekash.com/api/x", {}), true); assert.equal(K.hostOk("https://git.takekash.com/a", {}), true);
  assert.equal(K.hostOk("https://hooks.zapier.com/a", {}), false); assert.equal(K.hostOk("https://evil-takekash.com/a", {}), false);
  assert.equal(K.hostOk("https://my.box.example/a", { KASHFLOW_HOSTS: "box.example" }), true); assert.equal(K.hostOk("http://takekash.com/a", {}), false);
  const st = stores(); const fl = await K.saveFlow(st.kashflow, { id: "out", steps: [{ action: "http", args: { url: "https://example.org/hook" } }] });
  assert.match((await K.run(st, fl, {}, mk())).error, /not on the allowed list/);
});

test("local model step talks to the owner's own machine and returns its text", async () => {
  const st = stores(); let seen; const f = async (url, o) => { seen = { url, body: JSON.parse(o.body) }; return { ok: true, status: 200, json: async () => ({ response: " done " }) }; };
  const fl = await K.saveFlow(st.kashflow, { id: "llm", steps: [{ action: "llm", as: "t", args: { prompt: "Say {{input.w}}" } }, { action: "set", as: "o", args: { v: "{{t.text}}" } }] });
  const rec = await K.run(st, fl, { w: "hi" }, mk({ f, env: { LOCAL_LLM_URL: "https://llm.takekash.com", LOCAL_LLM_MODEL: "qwen2.5-coder:7b" } }));
  assert.equal(rec.ok, true); assert.equal(seen.url, "https://llm.takekash.com/api/generate"); assert.equal(seen.body.prompt, "Say hi"); assert.equal(seen.body.stream, false);
});

test("github_file creates or updates one file on the git server (GitHub or own Forgejo) with the token only from the server variables", async () => {
  const st = stores(); const calls = [];
  const f = async (url, o = {}) => { calls.push({ url, method: o.method || "GET", auth: o.headers?.Authorization, body: o.body && JSON.parse(o.body) }); return (o.method ? { ok: true, status: 201, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ sha: "abc" }) }); };
  const fl = await K.saveFlow(st.kashflow, { id: "git", steps: [{ action: "github_file", args: { repo: "takekash/site", path: "notes/a.md", content: "hello", branch: "kashflow" } }] });
  const rec = await K.run(st, fl, {}, mk({ f, env: { GIT_TOKEN: "T", GIT_API: "https://git.takekash.com/api/v1" } }));
  assert.equal(rec.ok, true); assert.equal(calls[1].method, "PUT"); assert.equal(calls[1].body.sha, "abc"); assert.equal(Buffer.from(calls[1].body.content, "base64").toString(), "hello"); assert.equal(calls[1].auth, "token T");
  const bad = await K.saveFlow(st.kashflow, { id: "git2", steps: [{ action: "github_file", args: { repo: "a/b", path: "../x", content: "" } }] });
  assert.match((await K.run(st, bad, {}, mk({ f, env: { GIT_TOKEN: "T" } }))).error, /Bad repo or path/);
});

test("scheduled flows run when due, not before, and manual flows never run on their own", async () => {
  const st = stores();
  await K.saveFlow(st.kashflow, { id: "every15", trigger: { type: "schedule", everyMin: 15 }, steps: [{ action: "set", args: { a: 1 } }] });
  await K.saveFlow(st.kashflow, { id: "manual", steps: [{ action: "set", args: { a: 1 } }] });
  await K.saveFlow(st.kashflow, { id: "off", enabled: false, trigger: { type: "schedule", everyMin: 5 }, steps: [{ action: "set", args: { a: 1 } }] });
  assert.deepEqual((await K.tick(st, mk())).map((r) => r.id), ["every15"]);
  assert.equal((await K.tick(st, mk({ now: new Date(T0.getTime() + 5 * 60e3) }))).length, 0);
  assert.equal((await K.tick(st, mk({ now: new Date(T0.getTime() + 15 * 60e3) }))).length, 1);
});

test("bad flows are refused: unknown action, no steps; the run log keeps the newest 20", async () => {
  const st = stores();
  await assert.rejects(K.saveFlow(st.kashflow, { id: "x1", steps: [{ action: "zapier" }] }), /Unknown action/); await assert.rejects(K.saveFlow(st.kashflow, { id: "x2", steps: [] }), /at least one step/);
  const fl = await K.saveFlow(st.kashflow, { id: "log", steps: [{ action: "set", args: {} }] });
  for (let i = 0; i < 25; i++) await K.run(st, fl, {}, mk({ now: new Date(T0.getTime() + i * 1000) }));
  assert.equal((await K.runsOf(st.kashflow, "log")).length, 20);
});
