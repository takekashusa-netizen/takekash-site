// node tests/sections.test.mjs — takekash.com stays organized in sections, not a maze:
// every page in the sitemap belongs to a section in eco.js and can be reached from a section hub.
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

// Sections as eco.js defines them (key, hub link, page pattern).
const eco = read("eco.js");
const sections = [...eco.matchAll(/\{ k: "([a-z]+)", href: "([^"]+)", label: "([^"]+)"[\s\S]*?m: (\/[^\n]*?\/) \}/g)].map((m) => ({ k: m[1], href: m[2], label: m[3], re: new RegExp(m[4].slice(1, -1)) }));
ok(sections.map((s) => s.label).join(",") === "Creators,Business,Shop,Gear deals,Watch,Learn", "six sections: Creators, Business, Shop, Gear deals, Watch, Learn");
for (const s of sections) ok(fs.existsSync(path.join(root, s.href.slice(1), "index.html")), `${s.label} has a hub page at ${s.href}`);

// Everything linked from the homepage and the hubs.
const hubs = ["index.html", ...sections.map((s) => s.href.slice(1) + "/index.html"), "blog/index.html"];
const linked = new Set();
for (const h of hubs) for (const m of read(h).matchAll(/href="(\/[a-z0-9-]*)[\/#?"]/g)) linked.add(m[1] || "/");

const OUTSIDE = new Set(["/", "/privacy-policy", "/terms-of-service", "/tiktok"]);   // home, legal, and a redirect
const urls = [...read("sitemap.xml").matchAll(/<loc>https:\/\/takekash\.com(\/[^<]*)<\/loc>/g)].map((m) => m[1].replace(/\/$/, "") || "/");
const tops = [...new Set(urls.map((u) => "/" + (u.split("/")[1] || "")))].map((t) => (t === "/" ? "/" : t));
for (const t of tops) {
  if (OUTSIDE.has(t)) continue;
  const owners = sections.filter((s) => s.re.test(t));
  ok(owners.length === 1, `${t} belongs to exactly one section (${owners.map((s) => s.label).join(", ") || "none"})`);
  ok(linked.has(t), `${t} is linked from the homepage or a section hub`);
}
const home = read("index.html");
for (const s of sections.filter((s) => s.k !== "deals")) ok(home.includes(`<li><a href="${s.href}">${s.label}</a></li>`), `homepage nav has ${s.label}`);
ok((home.match(/<ul class="nav-links">[\s\S]*?<\/ul>/)[0].match(/<li>/g) || []).length <= 7, "homepage nav stays short (7 items max)");
console.log(`\n${pass} checks passed`);
