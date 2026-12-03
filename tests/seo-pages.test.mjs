// node tests/seo-pages.test.mjs — problem pages: unique titles/descriptions, canonical, in sitemap, form posts to the clip flow
import fs from "fs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const slugs = ["keynote", "conference", "podcast", "stream"], titles = new Set(), descs = new Set();
const map = fs.readFileSync("sitemap.xml", "utf8");
for (const s of slugs) {
  const h = fs.readFileSync(`${s}-clips/index.html`, "utf8");
  titles.add(h.match(/<title>([^<]+)/)[1]); descs.add(h.match(/name="description" content="([^"]+)/)[1]);
  ok(h.includes(`rel="canonical" href="https://takekash.com/${s}-clips"`) && map.includes(`/${s}-clips<`), `${s}: canonical + sitemap`);
  ok(h.includes("/api/clip-request") && !/opus/i.test(h), `${s}: orders through the clip flow, no competitor names`);
}
ok(titles.size === slugs.length && descs.size === slugs.length, "every page has its own title and description");
for (const p of ["events", "partners"]) ok(map.includes(`/${p}<`), `${p} in sitemap`);
ok(fs.readFileSync("press/index.html", "utf8").includes("takekash.com/press") && map.includes("/press<"), "press page + sitemap");
console.log(`seo-pages: ${pass} passed`);
{ const src = fs.readFileSync("netlify/functions/clip-request.mjs", "utf8"); const re = new RegExp(src.match(/const VIDEO_HOSTS = \/(.+)\/i;/)[1], "i");
  let n = 0; const ok2 = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } n++; };
  ok2(re.test("vimeo.com") && re.test("player.vimeo.com") && re.test("www.youtube.com") && !re.test("evil-vimeo.com.example"), "Vimeo accepted, look-alikes refused");
  for (const h of ["www.facebook.com", "fb.watch", "www.linkedin.com", "www.loom.com", "us02web.zoom.us", "www.tiktok.com", "rumble.com", "drive.google.com", "www.dropbox.com", "dl.dropboxusercontent.com"]) ok2(re.test(h), `any-content host accepted: ${h}`);
  for (const h of ["facebook.com.evil.io", "zoom.us.example", "notyoutube.com", "169.254.169.254"]) ok2(!re.test(h), `look-alike refused: ${h}`);
  console.log(`link hosts: ${n} passed`); }
