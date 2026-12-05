import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { createRequire } from "node:module";
import { target } from "../netlify/functions/go.mjs";
const lists = createRequire(import.meta.url)("../lib/lists.cjs");
const seed = createRequire(import.meta.url)("../lib/lists-seed.cjs");
test("clickbank slugs build a hoplink only once the nickname is set", () => {
  const c = { clickbankNick: "", links: { "stream-course": { vendor: "abcvend" }, p: { url: "https://partner.example/x" }, bad: { url: "http://x" } } };
  assert.equal(target(c, "stream-course"), null);
  c.clickbankNick = "takekash";
  const u = new URL(target(c, "stream-course"));
  assert.equal(u.host, "hop.clickbank.net"); assert.equal(u.searchParams.get("affiliate"), "takekash"); assert.equal(u.searchParams.get("vendor"), "abcvend");
  assert.equal(target(c, "p"), "https://partner.example/x"); assert.equal(target(c, "bad"), null); assert.equal(target(c, "nope"), null);
});
test("go-links.json is valid and robots blocks /go/", () => {
  const c = JSON.parse(fs.readFileSync(new URL("../go-links.json", import.meta.url), "utf8"));
  assert.ok(c.links && typeof c.links === "object");
  assert.match(fs.readFileSync(new URL("../robots.txt", import.meta.url), "utf8"), /Disallow: \/go\//);
});
test("growth kit list has a 5-step sequence with plain takekash links", () => {
  assert.ok(lists.DEFAULT_LISTS.some((l) => l.id === "creator-kit" && l.welcomeSequence === "creator-kit"));
  const q = seed.SEQUENCES.find((x) => x.id === "creator-kit");
  assert.equal(q.steps.length, 5);
  for (const s of q.steps) assert.ok(!/google\.com\/url/.test(s.html));
});
