// node tests/deploy-check.test.mjs — deploy check: repo vs live comparison (pure, no network)
import { compare, EXPECT } from "../scripts/deploy-check.mjs";
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const repo = (f) => (f.startsWith("store") ? "How delivery works" : "Share kit");
const expect = [{ page: "/store/", file: "store/index.html", marker: "How delivery works" }, { page: "/partners/", file: "partners/index.html", marker: "Share kit" }];
const out = compare(expect, repo, (p) => (p === "/store/" ? "<p>How delivery works</p>" : "<p>old page</p>"));
ok(out[0].status === "LIVE" && out[1].status === "GAP: deploy needed", "live page matches; old page is a gap");
ok(compare(expect, () => null, () => "x")[0].status === "NOT IN REPO", "marker missing from repo is reported");
ok(compare(expect, repo, () => null)[0].status === "UNREACHABLE", "unreachable page is reported, not called a gap");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const real = compare(EXPECT, (f) => fs.readFileSync(path.join(root, f), "utf8"), () => "");
ok(real.every((r) => r.status === "GAP: deploy needed"), "every expected marker is in the repo files (and not yet live)");
console.log(`\n${pass} checks passed`);
