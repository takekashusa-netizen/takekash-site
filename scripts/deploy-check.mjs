#!/usr/bin/env node
// Deploy check: is what the repo says is live actually being served? One line per page.
// For each expectation: the marker must be in the repo file AND in the live page. A marker in the repo but
// missing from the live page = "GAP: deploy needed". Exit 1 if any gap, 2 if a page could not be fetched (not a gap), 0 if all live.
// Usage: node scripts/deploy-check.mjs [base-url ...]   (default: https://takekash.netlify.app https://takekash.com)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFile } from "child_process";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const EXPECT = [
  { page: "/store/", file: "store/index.html", marker: "How delivery works" },
  { page: "/partners/", file: "partners/index.html", marker: "Share kit" },
  { page: "/partners/", file: "partners/index.html", marker: 'id="lb"' },
  { page: "/webinar-clips/", file: "webinar-clips/index.html", marker: "takekash.com/webinar-clips\"" },
  { page: "/course-clips/", file: "course-clips/index.html", marker: "takekash.com/course-clips\"" },
];
// Pure comparison: repoText(file) -> string|null, live(page) -> html|null
export function compare(expect, repoText, live) {
  return expect.map((e) => {
    const inRepo = (repoText(e.file) || "").includes(e.marker);
    const html = live(e.page);
    const onSite = html == null ? null : html.includes(e.marker);
    const status = !inRepo ? "NOT IN REPO" : onSite === true ? "LIVE" : onSite === false ? "GAP: deploy needed" : "UNREACHABLE";
    return { ...e, status };
  });
}
// curl (ships with macOS) honours the machine's proxy and CA settings; -f makes HTTP errors fail.
function fetchPage(base, page) {
  return new Promise((resolve) => execFile("curl", ["-sfL", "-m", "20", new URL(page, base).href], { maxBuffer: 8 * 1024 * 1024 },
    (err, stdout) => resolve(err ? null : String(stdout))));
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const bases = process.argv.length > 2 ? process.argv.slice(2) : ["https://takekash.netlify.app", "https://takekash.com"];
  const repoText = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch { return null; } };
  let gaps = 0, unreachable = 0;
  for (const base of bases) {
    const pages = [...new Set(EXPECT.map((e) => e.page))];
    const html = Object.fromEntries(await Promise.all(pages.map(async (p) => [p, await fetchPage(base, p)])));
    for (const r of compare(EXPECT, repoText, (p) => html[p])) {
      if (r.status === "UNREACHABLE") unreachable++; else if (r.status !== "LIVE") gaps++;
      console.log(`${r.status.padEnd(18)} ${base}${r.page}  "${r.marker}"`);
    }
  }
  if (gaps) console.log(`${gaps} gap(s): run the Netlify deploy`);
  if (unreachable) console.log(`${unreachable} page(s) could not be fetched from this machine`);
  if (!gaps && !unreachable) console.log("all expected changes are live");
  process.exit(gaps ? 1 : unreachable ? 2 : 0);
}
