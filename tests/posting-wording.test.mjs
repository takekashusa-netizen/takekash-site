// No public page or client email may promise that TakeKash posts for the client.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = new URL("..", import.meta.url);
const PAGES = ["index.html", "clip-studio/index.html", "plans/index.html", "services/index.html", "shop/index.html", "store/index.html",
  "membership/index.html", "agents/index.html", "sermon-clips/index.html", "creators/index.html", "pros/index.html", "llms.txt",
  "lib/store-links.cjs", "lib/lists-seed.cjs"];
const PROMISE = /auto[- ]?post(ed|ing)|posted (for you|everywhere)|post (it |them )?for you\b|we post each|scheduled posting|secure link from our scheduling|Post Everywhere(?!<\/h)|\d+ posted clips/i;

test("no page or email promises posting for the client", () => {
  for (const f of PAGES) {
    const hit = readFileSync(new URL(f, root), "utf8").match(PROMISE);
    assert.equal(hit, null, `${f}: ${hit && hit[0]}`);
  }
});

test("an already-saved email sequence is reworded once", async () => {
  const { ensureDefaults } = require("../lib/lists.cjs");
  const db = new Map([["seq:trial-to-paid", { id: "trial-to-paid", name: "t", steps: [{ delayHours: 1, subject: "s", html: "<p>crops, and auto-posting to TikTok, YouTube Shorts and Instagram.</p>" }] }]]);
  let writes = 0;
  const store = { get: async (k) => (db.has(k) ? structuredClone(db.get(k)) : null), setJSON: async (k, v) => { if (k === "seq:trial-to-paid") writes++; db.set(k, v); } };
  await ensureDefaults(store);
  await ensureDefaults(store);
  assert.match(db.get("seq:trial-to-paid").steps[0].html, /a posting plan for TikTok/);
  assert.equal(writes, 1);
});
