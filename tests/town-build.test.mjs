import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs"; import vm from "vm"; import { createRequire } from "module";
const R = createRequire(import.meta.url)("../lib/crew-roster.cjs"), read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
test("every bot on the roster has its own spot on the build site, inside the picture", () => {
  const w = { matchMedia: () => ({ matches: true }) }; w.window = w;
  vm.runInNewContext(read("town/build.js").replace("return { start,", "return { place, W, H, start,"), w);
  const m = w.KashBuild.place(R.ROSTER), seen = new Set();
  for (const b of R.ROSTER) { const s = m.get(b.id); assert.ok(s, `${b.id} has nowhere to stand`); assert.ok(s.x > 40 && s.x < w.KashBuild.W - 40 && s.y > 30 && s.y < w.KashBuild.H, b.id); const k = `${Math.round(s.x)},${s.y}`; assert.ok(!seen.has(k), `${b.id} shares a spot`); seen.add(k); }
});
test("the page keeps both views, and the sample town covers the whole roster", () => {
  const h = read("town/index.html"); assert.match(h, /build\.js/); assert.match(h, /id="v-map"/); assert.doesNotMatch(h + read("town/build.js"), /dreamstime|<img/i);
  const d = JSON.parse(read("town/demo.json")); assert.equal(d.demo, true); assert.equal(d.crew.length, R.ROSTER.length); assert.ok(d.jobs24 > 0);
});
