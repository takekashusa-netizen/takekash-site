import test from "node:test"; import assert from "node:assert/strict";
import d from "../lib/blog-digest.cjs";
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, v) }; };
const posts = [{ slug: "a", title: "A", description: "da", date: "2026-12-05" }, { slug: "b", title: "B", description: "db", date: "2026-11-01" }, { slug: "c", title: "C", description: "dc", date: "2026-12-06", draft: true }];
test("only this week's published posts", () => {
  assert.deepEqual(d.recent(posts, new Date("2026-12-06T16:00:00Z")).map((p) => p.slug), ["a"]);
});
test("sends once per week, skips empty weeks", async () => {
  const s = mem(); let calls = 0; const send = async () => { calls++; return { sent: 3 }; };
  const now = new Date("2026-12-06T16:23:00Z");
  assert.equal((await d.run(s, posts, send, now)).sent, 3);
  assert.equal((await d.run(s, posts, send, now)).skipped, "already sent");
  assert.equal((await d.run(mem(), posts, send, new Date("2026-12-27T16:23:00Z"))).skipped, "no new posts");
  assert.equal(calls, 1);
});
test("email has tracked links and personal greeting", () => {
  const e = d.email([posts[0]]);
  assert.match(e.subject, /New on the blog: A/); assert.match(e.html, /utm_source=email/); assert.match(e.html, /\{\{first_name\}\}/);
});
