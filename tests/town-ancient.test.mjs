import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import { createRequire } from "module";
const R = createRequire(import.meta.url)("../lib/crew-roster.cjs").ROSTER, read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const js = read("town/ancient.js"), page = read("town/index.html"), places = new Function("return " + js.match(/PLACES = (\{[\s\S]*?\n\});/)[1])(), tablets = JSON.parse(js.match(/TABLETS = (\[.*?\])/)[1]);
const homes = R.filter((b) => b.lane !== "beacon").map((b) => b.id).sort();
test("every bot has a workplace in the ancient town, or a tablet on the Beacon", () => {
  assert.deepEqual(Object.keys(places).sort(), homes); assert.deepEqual([...tablets].sort(), R.filter((b) => b.lane === "beacon").map((b) => b.id).sort());
  const l = Object.entries(places); for (const [a, p] of l) { assert.ok(js.includes(`${/-/.test(a) ? `"${a}"` : a}: (k) =>`), `${a} has no building`); for (const [b, q] of l) if (a < b) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 16, `${a} and ${b} overlap`); }
});
test("every workplace is described on the page, so nothing depends on 3D", () => {
  const got = [...page.matchAll(/data-place="([^"]+)"><h3><button type="button">([^<]+)<\/button><\/h3><p class="who">([^<]+)<\/p><p>([^<]{40,})<\/p>/g)]; assert.deepEqual(got.map((m) => m[1]).sort(), homes);
  for (const m of got) assert.equal(m[3], R.find((b) => b.id === m[1]).title); assert.match(page, /3D town unavailable/); assert.match(js, /prefers-reduced-motion/); assert.match(page, /three@\d+\.\d+\.\d+\/build/);
});
