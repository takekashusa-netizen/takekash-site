// Every public page must be findable and shareable: in the sitemap, canonical, described, one H1, a share image.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path";
const EXCL = /^(node_modules|admin|client|ads|portal|confirm|subscribe|unsubscribe|editflow-app\/starter-pack)(\/|$)/;
function* pages(dir = ".") {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name).replace(/^\.\//, "");
    if (e.isDirectory()) { if (!EXCL.test(p) && !p.startsWith(".")) yield* pages(p); }
    else if (e.name === "index.html") { const d = path.dirname(p) === "." ? "" : path.dirname(p); if (/thanks|upload$/.test(d) || d === "editflow-app") continue;
      const t = fs.readFileSync(p, "utf8"); if (!/noindex/.test(t)) yield { d, t }; }
  }
}
const sitemap = fs.readFileSync("sitemap.xml", "utf8"), locs = new Set([...sitemap.matchAll(/<loc>https:\/\/takekash\.com\/?([^<]*?)\/?<\/loc>/g)].map((m) => m[1]));
test("every public page is in the sitemap and has the basics", () => {
  for (const { d, t } of pages()) {
    assert.ok(locs.has(d), `${d || "/"} missing from sitemap.xml`);
    assert.match(t, /rel="canonical"/, `${d || "/"} canonical`);
    assert.match(t, /<meta name="description" content="[^"]{50,}"/, `${d || "/"} description`);
    assert.equal((t.match(/<h1[\s>]/g) || []).length, 1, `${d || "/"} should have exactly one h1`);
    assert.match(t, /og:image/, `${d || "/"} share image`);
  }
});
