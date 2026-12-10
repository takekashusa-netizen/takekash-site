// node tests/sitemap-coverage.test.mjs — every buyer-problem page is in the sitemap (search engines find them)
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
const problems = ["keynote-clips", "conference-clips", "podcast-clips", "stream-clips", "webinar-clips", "course-clips", "pros"];
for (const p of problems) {
  ok(fs.existsSync(path.join(root, p, "index.html")), `${p} page exists`);
  ok(sitemap.includes(`https://takekash.com/${p}<`), `${p} is in the sitemap`);
}
console.log(`\n${pass} checks passed`);
