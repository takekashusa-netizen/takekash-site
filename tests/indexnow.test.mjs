import test from "node:test"; import assert from "node:assert/strict";
import fs from "fs";
import ix from "../lib/indexnow.cjs";

test("key file is served from the repo root", () => {
  assert.equal(fs.readFileSync(`${ix.KEY}.txt`, "utf8").trim(), ix.KEY);
});
test("parses takekash URLs and lastmod from the sitemap", () => {
  const e = ix.parseSitemap(fs.readFileSync("sitemap.xml", "utf8"));
  assert.ok(e.length > 20);
  assert.ok(e.some((x) => x.loc === "https://takekash.com/blog"));
  assert.ok(e.every((x) => x.loc.startsWith("https://takekash.com")));
});
test("only changed URLs are resubmitted", () => {
  const e = [{ loc: "https://takekash.com/a", lastmod: "1" }, { loc: "https://takekash.com/b", lastmod: "2" }];
  assert.deepEqual(ix.changed(e, {}), ["https://takekash.com/a", "https://takekash.com/b"]);
  assert.deepEqual(ix.changed(e, { "https://takekash.com/a": "1", "https://takekash.com/b": "1" }), ["https://takekash.com/b"]);
});
test("payload points at the key file", () => {
  const p = ix.payload(["https://takekash.com/x"]);
  assert.equal(p.host, "takekash.com"); assert.equal(p.keyLocation, `https://takekash.com/${ix.KEY}.txt`);
});
test("submit sends one POST and skips empty lists", async () => {
  let calls = 0; const f = async () => { calls++; return { status: 200 }; };
  assert.deepEqual(await ix.submit([], f), { status: 0, sent: 0 }); assert.equal(calls, 0);
  assert.equal((await ix.submit(["https://takekash.com/x"], f)).status, 200); assert.equal(calls, 1);
});
