// Every "$X a month" or "$X/mo" in an automated email must be a price the site shows.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = new URL("..", import.meta.url);
const { SEQUENCES } = require("../lib/lists-seed.cjs");
const PRICE = /\$\d+(?:,\d{3})*(?:\.\d{2})?/g;
const MONTHLY = /\$\d+(?:,\d{3})*(?:\.\d{2})?(?= a month|\/mo)/g;
const onSite = new Set(["index.html", "plans/index.html", "clip-studio/index.html"]
  .flatMap((f) => readFileSync(new URL(f, root), "utf8").match(PRICE) || []));

test("email prices match the site", () => {
  for (const q of SEQUENCES) for (const s of q.steps)
    for (const price of `${s.subject} ${s.html}`.match(MONTHLY) || [])
      assert.ok(onSite.has(price), `${q.id} "${s.subject}": ${price} is not a price on the site`);
});

test("a saved sequence with the old prices is reworded once", async () => {
  const { ensureDefaults } = require("../lib/lists.cjs");
  const old = { id: "trial-to-paid", name: "t", steps: [
    { delayHours: 72, subject: "Keep clipping for $9.99 a month", html: "<p>TakeKash Pro is $9.99 a month: unlimited clips from every stream, auto captions, vertical crops with face tracking, and auto-posting to TikTok, YouTube Shorts and Instagram.</p><a>Go Pro for $9.99</a>" },
    { delayHours: 96, subject: "s", html: "<p>Plans start at $500 a month for 20 posted clips.</p>" },
  ] };
  const db = new Map([["seq:trial-to-paid", old]]);
  let writes = 0;
  const store = { get: async (k) => (db.has(k) ? structuredClone(db.get(k)) : null), setJSON: async (k, v) => { if (k === "seq:trial-to-paid") writes++; db.set(k, v); } };
  await ensureDefaults(store);
  await ensureDefaults(store);
  const [a, b] = db.get("seq:trial-to-paid").steps;
  assert.equal(a.subject, "Keep clipping from $19 a month");
  assert.match(a.html, /Pro is \$49 a month/);
  assert.match(a.html, />See the plans</);
  assert.match(b.html, /start at \$179 a month for 80 clips/);
  assert.doesNotMatch(a.html + a.subject + b.html, /\$9\.99|\$500/);
  assert.equal(writes, 1);
});

test("the scheduled sender rewords a saved sequence before sending it", async () => {
  process.env.MAIL_PROVIDER = "log";
  process.env.SEO_TOKEN_SECRET = "price-test-secret-price-test-secret";
  const { runDue } = require("../lib/lists.cjs");
  const db = new Map([
    ["seq:trial-to-paid", { id: "trial-to-paid", name: "t", steps: [{ delayHours: 72, subject: "Keep clipping for $9.99 a month", html: "<a>Go Pro for $9.99</a>" }] }],
    ["sub:a@example.com", { email: "a@example.com", status: "active" }],
    ["enr:trial-to-paid:a@example.com", { email: "a@example.com", seq: "trial-to-paid", step: 0, nextAt: 0 }],
  ]);
  const store = {
    get: async (k) => (db.has(k) ? structuredClone(db.get(k)) : null),
    setJSON: async (k, v) => void db.set(k, v),
    delete: async (k) => void db.delete(k),
    list: async ({ prefix }) => ({ blobs: [...db.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  };
  assert.equal((await runDue(store, process.env)).sent, 1);
  const mail = globalThis.__mailLog.at(-1);
  assert.equal(mail.subject, "Keep clipping from $19 a month");
  assert.match(mail.html, /See the plans/);
});

test("emails quote the score standard: 85+, and 90+ only for Premium and All-Access Annual", async () => {
  const { ensureDefaults } = require("../lib/lists.cjs");
  const SCORE = /(?:\b([5-9]\d)(?=\+|% or better| or better)|under ([5-9]\d)\b)/g;
  const check = (q) => {
    for (const s of q.steps)
      for (const line of `${s.subject}. ${s.html}`.replace(/<\/?a\b[^>]*>/g, "").replace(/<[^>]+>/g, ". ").split(/(?<=[.!?])\s+/))
        for (const m of line.matchAll(SCORE)) {
          const n = m[1] || m[2];
          assert.ok(n === "85" || (n === "90" && /Premium|All-Access Annual/.test(line)), `${q.id}: "${line}"`);
        }
  };
  SEQUENCES.forEach(check);
  const old = { id: "trial-to-paid", name: "t", steps: [
    { delayHours: 48, subject: "Why I only post clips that score 90+", html: "<p>On my own channels, nothing under 90 gets posted.</p>" },
    { delayHours: 96, subject: "s", html: "<p>Checked, and only clips scoring 90+ go out.</p><p>Only clips that score 90% or better make the cut, the same standard used on the TakeKash Gaming channels.</p>" },
  ] };
  assert.throws(() => check(old));
  const db = new Map([["seq:trial-to-paid", old]]);
  await ensureDefaults({ get: async (k) => (db.has(k) ? structuredClone(db.get(k)) : null), setJSON: async (k, v) => void db.set(k, v) });
  check(db.get("seq:trial-to-paid"));
});

test("an email that quotes a price links to a page that shows it", () => {
  const page = (path) => {
    const p = path.replace(/^\/|\/$/g, "");
    for (const f of p ? [`${p}/index.html`, `${p}.html`] : ["index.html"]) if (existsSync(new URL(f, root))) return readFileSync(new URL(f, root), "utf8");
    assert.fail(`email links to a missing page: /${p}`);
  };
  for (const q of SEQUENCES) for (const s of q.steps) {
    const links = [...s.html.matchAll(/href="(https:\/\/takekash\.com[^"]*)"/g)].map((m) => new URL(m[1]));
    for (const u of links) if (u.hash) assert.ok(page(u.pathname).includes(`id="${u.hash.slice(1)}"`), `${q.id}: no ${u.hash} on ${u.pathname}`);
    const quoted = `${s.subject} ${s.html}`.match(/\$\d+(?= a month|\/mo)|\$90\b/g) || [];
    for (const price of quoted)
      assert.ok(links.some((u) => page(u.pathname).includes(price)), `${q.id} "${s.subject}": no linked page shows ${price}`);
  }
});
