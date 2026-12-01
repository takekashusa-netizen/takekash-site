// node tests/auto-update.test.mjs — Mac auto-publish self-heals stray local edits; health alerts on failures
import { execSync as x } from "child_process"; import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const H = (await import("../lib/health.cjs")).default;
ok(H.autoUpdateProblems({}).length === 0, "no log (not a Mac host): no alert");
ok(H.autoUpdateProblems({ logText: "2026-12-01 10:00:00 published abc1234 (was def5678)\n" }).length === 0, "healthy publish: no alert");
ok(H.autoUpdateProblems({ logText: "x\n2026-12-01 10:10:00 fetch failed\n" })[0].id === "autoupdate-failing", "fetch failure alerts");
ok(H.autoUpdateProblems({ logText: "2026-12-01 syntax error in netlify/functions/a.mjs: rolling back\n" }).length === 1, "syntax rollback alerts");
// self-heal: a Mac clone with a stray local commit still lands on origin/main, and the edit is kept as a patch
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "au-")), home = path.join(tmp, "home"), origin = path.join(tmp, "origin.git"), site = path.join(home, "takekash-site");
const sh = (c, cwd = tmp) => x(c, { cwd, stdio: "pipe", env: { ...process.env, HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).toString();
fs.mkdirSync(home, { recursive: true }); sh(`git init -q --bare -b main ${origin}`);
const seed = path.join(tmp, "seed"); sh(`git clone -q ${origin} ${seed}`); fs.mkdirSync(path.join(seed, "scripts/mac-host"), { recursive: true });
fs.copyFileSync("scripts/mac-host/auto-update.sh", path.join(seed, "scripts/mac-host/auto-update.sh")); fs.writeFileSync(path.join(seed, "a.txt"), "v1");
sh("git add -A && git commit -qm v1 && git push -q origin HEAD:main", seed);
sh(`git clone -q ${origin} ${site}`);
fs.writeFileSync(path.join(site, "a.txt"), "local edit"); sh("git commit -qam stray", site);      // diverge on the "Mac"
fs.writeFileSync(path.join(seed, "a.txt"), "v2"); sh("git commit -qam v2 && git push -q origin HEAD:main", seed);
// launchctl does not exist here; the run ends after the reset, which is what we check
try { sh(`PATH=${path.dirname(process.execPath)}:/usr/bin:/bin SITE_DIR=${site} bash ${site}/scripts/mac-host/auto-update.sh once`, site); } catch {}
ok(fs.readFileSync(path.join(site, "a.txt"), "utf8") === "v2", "diverged Mac clone is brought to origin/main");
const log = fs.readFileSync(path.join(home, ".takekash/auto-update.log"), "utf8");
const patch = fs.readdirSync(path.join(home, ".takekash")).find((f) => f.startsWith("local-changes-"));
const kept = patch ? fs.readFileSync(path.join(home, ".takekash", patch), "utf8") : "";
ok(/SELF-HEALED/.test(log) && /stray/.test(kept) && /local edit/.test(kept), "local edit kept as a patch file and logged");
ok(!/rolling back/.test(log), "no false rollback when a glob matches nothing");
console.log(`auto-update: ${pass} passed`);
