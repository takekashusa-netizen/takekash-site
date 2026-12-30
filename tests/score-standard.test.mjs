// Clip score standard (owner, Dec 30 2026): 85+ everywhere, 90+ for All-Access Annual and the $90 Premium pack.
import { test } from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs"; import { createRequire } from "node:module";
const root = new URL("..", import.meta.url), read = (f) => readFileSync(new URL(f, root), "utf8");
test("the yearly plan says 90+", () => {
  for (const f of ["plans/index.html", "services/index.html", "clip-studio/index.html"]) {
    const hits = [...read(f).matchAll(/40 (?:done-for-you )?clips a month,? scor(?:ed|ing) (\d\d)\+/g)].map((m) => m[1]);
    assert.ok(hits.length, `${f} does not give the yearly score`); assert.ok(hits.every((n) => n === "90"), `${f}: ${hits}`);
  }
});
test("monthly plans say 85+ and no page or pack sells anything lower", () => {
  const cs = read("clip-studio/index.html"); assert.equal((cs.match(/CLIPS SCORING 85\+</g) || []).length, 2); assert.ok(cs.includes("EVERY 85+ CLIP"));
  for (const f of ["plans/index.html", "services/index.html", "clip-studio/index.html", "llms.txt", "lib/store.cjs", "lib/lists-seed.cjs"])
    for (const m of read(f).matchAll(/scor(?:ed|ing|e) (\d\d)\+/g)) assert.ok(["85", "90"].includes(m[1]), `${f}: ${m[0]}`);
});
