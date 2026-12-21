// The link-in-bio page (/links): every door it tracks is an allowed funnel event, the first door keeps the clip posts' promise,
// and Threads traffic is counted as Threads (not "other").
import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import { createRequire } from "node:module";
const funnel = createRequire(import.meta.url)("../lib/seo/funnel.cjs");
const html = fs.readFileSync("links/index.html", "utf8");
test("every door on /links is a tracked funnel event", () => {
  const doors = [...html.matchAll(/data-door="([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(doors.length >= 6);
  for (const d of doors) assert.ok(funnel.EVENTS.includes(`links_to_${d}`), `links_to_${d} not allowed`);
  for (const e of ["page_links", "links_kit_signup", "src_threads"]) assert.ok(funnel.EVENTS.includes(e), e);
});
test("the first door is the free clips offer the clip posts point to, and the page stays out of search", () => {
  assert.equal([...html.matchAll(/data-door="([a-z_]+)"/g)][0][1], "clips");
  assert.match(html, /name="robots" content="noindex, follow"/);
  assert.match(html, /list: "creator-kit"/);
});
test("threads links are counted as threads", () => {
  assert.equal(funnel.source("threads"), "threads"); assert.equal(funnel.source("th"), "threads");
  assert.ok(funnel.TREE().content.includes("threads"));
  const eco = fs.readFileSync("eco.js", "utf8"); assert.match(eco, /threads: "threads"/); assert.match(eco, /srcTrack\(\);/);
});
