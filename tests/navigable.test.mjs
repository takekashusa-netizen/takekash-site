// node tests/navigable.test.mjs — every public page can be reached by clicking from the homepage,
// and no internal link points at a page that does not exist. A page is public unless it says noindex.
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".git", "scripts", "tests", "server", "build", "docs", "netlify", "edge", "lib", "drive-backup", "selfhost"]);
// Redirected or embed-only files that nobody is meant to click to.
const UNLINKED_OK = new Set(["/404", "/privacy", "/terms", "/tools/kashbots/talk"]);

const pages = new Map();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!(dir === root && SKIP.has(e.name)) && e.name !== "node_modules" && e.name !== ".git") walk(path.join(dir, e.name)); continue; }
    if (!e.name.endsWith(".html")) continue;
    const rel = path.relative(root, path.join(dir, e.name)).split(path.sep).join("/");
    const route = e.name === "index.html" ? "/" + path.posix.dirname(rel).replace(/^\.$/, "") : "/" + rel.slice(0, -5);
    if (!pages.has(route)) pages.set(route, rel);
  }
})(root);

const redirects = new Map((JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")).redirects || []).map((r) => [r.source, r.destination]));
function toRoute(href, rel) {
  let h = href.trim();
  if (!h || /^(#|mailto:|tel:|sms:|javascript:|data:)/i.test(h) || h.includes("${") || h.includes("'+")) return null;
  const abs = h.match(/^(https?:)?\/\/([^/?#]+)(.*)$/i);
  if (abs) { if (!/^(www\.)?takekash\.com$/i.test(abs[2])) return null; h = abs[3] || "/"; }
  h = h.split(/[?#]/)[0];
  if (!h) return null;
  if (!h.startsWith("/")) h = path.posix.join("/", path.posix.dirname(rel), h);
  h = path.posix.normalize(h).replace(/\/index\.html$/, "/").replace(/\.html$/, "").replace(/(.)\/+$/, "$1");
  return redirects.get(h) || h;
}

const links = new Map();
for (const [route, rel] of pages) {
  let src = fs.readFileSync(path.join(root, rel), "utf8");
  for (const m of [...src.matchAll(/<script[^>]+src=["'](\/[^"'?]+\.js)/g)]) {
    const f = path.join(root, m[1]);
    if (fs.existsSync(f)) src += fs.readFileSync(f, "utf8");
  }
  const out = new Set();
  for (const m of src.matchAll(/(?:href\s*=\s*|location(?:\.href)?\s*=\s*)["']([^"'<>]*)["']/g)) { const t = toRoute(m[1], rel); if (t) out.add(t); }
  links.set(route, out);
}

const seen = new Set(["/"]);
for (const queue = ["/"]; queue.length; ) for (const next of links.get(queue.shift()) || []) if (pages.has(next) && !seen.has(next)) { seen.add(next); queue.push(next); }

const unreachable = [...pages].filter(([route, rel]) => !seen.has(route) && !UNLINKED_OK.has(route) && !/name=["']robots["'][^>]*noindex/i.test(fs.readFileSync(path.join(root, rel), "utf8"))).map(([r]) => r);
const broken = [];
for (const [route, out] of links) for (const t of out) if (!pages.has(t) && !t.startsWith("/api/") && !fs.existsSync(path.join(root, t))) broken.push(`${route} -> ${t}`);

if (unreachable.length) console.error("FAIL: public pages with no clickable path from the homepage:\n  " + unreachable.join("\n  "));
if (broken.length) console.error("FAIL: links to pages that do not exist:\n  " + broken.join("\n  "));
if (unreachable.length || broken.length) process.exit(1);
console.log(`ok - ${seen.size} of ${pages.size} pages reachable from the homepage; the rest are private or redirects; no broken internal links`);
