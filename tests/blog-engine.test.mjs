import test from "node:test"; import assert from "node:assert/strict";
import fs from "fs"; import os from "os"; import path from "path";
import blog from "../scripts/build-blog.cjs";
import announce from "../lib/blog-announce.cjs";

const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => m.set(k, v), list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }), m }; };
const words = (n) => Array.from({ length: n }, () => "word").join(" ");

test("every committed post is valid", () => {
  const r = blog.build({ write: false });
  assert.deepEqual(r.problems, []); assert.ok(r.posts.length >= 3);
});
test("validator catches unsafe or thin posts", () => {
  const ok = { slug: "a-b", title: "T", description: "x".repeat(100), date: "2026-12-05", body: `<h2>H</h2><p>${words(450)}</p>` };
  assert.deepEqual(blog.validate(ok), []);
  assert.ok(blog.validate({ ...ok, body: "<h2>H</h2><p>short</p>" }).some((m) => /400 words/.test(m)));
  assert.ok(blog.validate({ ...ok, body: ok.body + "<script>x</script>" }).some((m) => /scripts/.test(m)));
  assert.ok(blog.validate({ ...ok, body: ok.body + '<a href="https://www.google.com/url?q=x">' }).some((m) => /google/.test(m)));
  assert.ok(blog.validate({ ...ok, slug: "Bad Slug" }).length);
});
test("build renders pages, index, feed and sitemap in a temp copy", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "blog-"));
  fs.mkdirSync(path.join(d, "scripts")); fs.mkdirSync(path.join(d, "content/blog"), { recursive: true });
  fs.copyFileSync("scripts/blog-template.html", path.join(d, "scripts/blog-template.html"));
  fs.copyFileSync("content/blog/_blocks.json", path.join(d, "content/blog/_blocks.json"));
  fs.writeFileSync(path.join(d, "sitemap.xml"), '<urlset>\n  <url><loc>https://takekash.com/x</loc><lastmod>2026-01-01</lastmod></url>\n</urlset>');
  const post = (slug, date, tags) => fs.writeFileSync(path.join(d, `content/blog/${slug}.json`), JSON.stringify({ slug, title: `Title ${slug}`, description: "d".repeat(90), date, tags, body: `{{AD}}<h2>H</h2><p>${words(420)}</p>{{CLUB}}` }));
  post("one", "2026-12-01", ["a"]); post("two", "2026-12-06", ["a"]);
  const r = blog.build({ root: d });
  assert.deepEqual(r.problems, []);
  const one = fs.readFileSync(path.join(d, "blog/one/index.html"), "utf8");
  assert.match(one, /<h1>Title one<\/h1>/); assert.match(one, /data-ad-slot/); assert.match(one, /href="\/blog\/two"/); assert.doesNotMatch(one, /%%|\{\{/);
  const idx = fs.readFileSync(path.join(d, "blog/index.html"), "utf8");
  assert.ok(idx.indexOf("/blog/two") < idx.indexOf("/blog/one"), "newest first");
  assert.match(fs.readFileSync(path.join(d, "blog/feed.xml"), "utf8"), /<item><title>Title two/);
  const sm = fs.readFileSync(path.join(d, "sitemap.xml"), "utf8");
  assert.match(sm, /takekash.com\/x</); assert.match(sm, /blog\/two<\/loc><lastmod>2026-12-06/); assert.match(sm, /blog<\/loc><lastmod>2026-12-06/);
});
test("announce caption fits X and carries tracking", () => {
  const c = announce.caption({ slug: "s", title: "T".repeat(400), tags: ["growth", "twitch"] });
  assert.ok(c.length <= 280); assert.match(c, /utm_source=social/); assert.match(c, /#growth/);
});
test("announce queues one post per run, oldest first, never twice, skips drafts and future posts", async () => {
  const s = mem(); const now = new Date("2026-12-05T16:00:00Z");
  const posts = [{ slug: "b", title: "B", date: "2026-12-04" }, { slug: "a", title: "A", date: "2026-12-03" }, { slug: "d", title: "D", date: "2026-12-01", draft: true }, { slug: "f", title: "F", date: "2026-12-30" }];
  assert.deepEqual(await announce.run(s, posts, now), { queued: ["a"], waiting: 1 });
  assert.deepEqual(await announce.run(s, posts, now), { queued: ["b"], waiting: 0 });
  assert.deepEqual(await announce.run(s, posts, now), { queued: [], waiting: 0 });
  const queued = [...s.m.entries()].filter(([k]) => k.startsWith("post:")).map(([, v]) => v);
  assert.equal(queued.length, 2); assert.ok(queued.every((p) => p.status === "scheduled" && p.scheduledAt === "2026-12-05T17:00:00.000Z"));
});
test("slot rolls to tomorrow after 17:00 UTC", () => {
  assert.equal(announce.slotFor(new Date("2026-12-05T18:00:00Z")).toISOString(), "2026-12-06T17:00:00.000Z");
});
test("every post in content/blog is built and listed (no unpublished JSON)", () => {
  const { posts } = blog.build({ write: false });
  const idx = fs.readFileSync("blog/index.html", "utf8"), feed = fs.readFileSync("blog/feed.xml", "utf8"), sm = fs.readFileSync("sitemap.xml", "utf8");
  for (const p of posts) {
    assert.ok(fs.existsSync(`blog/${p.slug}/index.html`), `blog/${p.slug} not built: run node scripts/build-blog.cjs`);
    assert.ok(idx.includes(`/blog/${p.slug}"`), `${p.slug} missing from /blog`);
    assert.ok(feed.includes(`/blog/${p.slug}<`), `${p.slug} missing from feed`);
    assert.ok(sm.includes(`/blog/${p.slug}<`), `${p.slug} missing from sitemap`);
  }
});
test("posts with a share image use it in og tags", () => {
  for (const { slug } of blog.load()) {
    if (!fs.existsSync(`og/blog/${slug}.png`)) continue;
    const h = fs.readFileSync(`blog/${slug}/index.html`, "utf8");
    assert.match(h, new RegExp(`og:image" content="https://takekash.com/og/blog/${slug}.png`));
    assert.match(h, new RegExp(`og:url" content="https://takekash.com/blog/${slug}"`));
  }
});
test("announce also queues X, Threads and LinkedIn in our own post queue, only where connected", async () => {
  const s = mem(), env = { EDGE_SECRET: "test-secret-for-queue" }, xq = (await import("../lib/xqueue.cjs")).default;
  await xq.saveAuth(s, env, { access_token: "a", expires_at: Date.now() + 864e5, id: "1" }, "threads");
  const r = await announce.run(s, [{ slug: "z", title: "Z", date: "2026-12-04", tags: ["clips"] }], new Date("2026-12-05T16:00:00Z"), 1, { env });
  assert.deepEqual(r.queued, ["z"]);
  const q = [...s.m.entries()].filter(([k]) => k.startsWith("xq:")).map(([, v]) => v);
  assert.equal(q.length, 1); assert.equal(q[0].platform, "threads"); assert.equal(q[0].status, "scheduled"); assert.match(q[0].text, /utm_source=threads/);
  assert.equal(q[0].at, "2026-12-05T17:00:00.000Z");
});
