// node tests/mac-host.test.mjs — autopilot watchdog + auto-publish, run against fake launchctl/curl in a sandbox HOME
import { execSync } from "child_process"; import fs from "fs"; import os from "os"; import path from "path";
if (process.platform === "win32") process.exit(0);
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const S = path.resolve("."), T = fs.mkdtempSync(path.join(os.tmpdir(), "mh-")), sh = (c) => execSync(c, { shell: "/bin/bash", encoding: "utf8" });
for (const d of ["bin", "Library/LaunchAgents", "loaded", "running", ".takekash"]) fs.mkdirSync(path.join(T, d), { recursive: true });
fs.writeFileSync(`${T}/bin/launchctl`, `#!/bin/bash
echo "$*" >> ${T}/calls
case "$1" in
 print) l=\${2##*/}; [ -e ${T}/loaded/$l ] || exit 1; [ -e ${T}/running/$l ] && echo "state = running" || echo "state = not running";;
 bootstrap) l=$(basename "$3" .plist); touch ${T}/loaded/$l;;
 kickstart) l=\${3##*/}; touch ${T}/running/$l;;
esac`, { mode: 0o755 });
fs.writeFileSync(`${T}/bin/curl`, `#!/bin/sh\n[ -e ${T}/siteok ] && echo "short, high-impact clips" || exit 7\n`, { mode: 0o755 });
for (const l of ["site", "edge", "autoupdate"]) fs.writeFileSync(`${T}/Library/LaunchAgents/com.takekash.${l}.plist`, "x");
for (const l of ["site", "autoupdate"]) fs.writeFileSync(`${T}/loaded/com.takekash.${l}`, "");
const env = `HOME=${T} PATH=${T}/bin:$PATH SITE_DIR=${S}`, check = () => sh(`${env} bash ${S}/scripts/mac-host/autopilot.sh check`);
const last = () => fs.readFileSync(`${T}/.takekash/autopilot.log`, "utf8").trim().split("\n").pop();
check(); ok(/reloaded:com.takekash.edge/.test(last()) && /restarted:com.takekash.site/.test(last()), "stopped or unloaded services are brought back");
fs.rmSync(`${T}/running/com.takekash.site`); check(); ok(/site\(no answer x2\)/.test(last()), "site that doesn't answer twice is restarted");
fs.writeFileSync(`${T}/siteok`, ""); fs.writeFileSync(`${T}/.takekash/autopilot.log`, ""); check();
ok(fs.readFileSync(`${T}/.takekash/autopilot.log`, "utf8") === "" && JSON.parse(fs.readFileSync(`${T}/.takekash/autopilot.json`, "utf8")).fixes === "", "healthy: no action, state recorded");
// auto-publish: a manual git pull still gets published; no change -> no restart; a broken push is rolled back
const G = (c, d) => sh(`cd ${d} && git -c user.email=a@b -c user.name=t ${c}`);
sh(`git init -q --bare -b main ${T}/o.git && mkdir -p ${T}/seed/netlify/functions ${T}/seed/server ${T}/seed/scripts/mac-host`);
fs.writeFileSync(`${T}/seed/netlify/functions/a.mjs`, "export default 1;"); fs.writeFileSync(`${T}/seed/server/s.mjs`, "export const x = 1;");
fs.copyFileSync(`${S}/scripts/mac-host/auto-update.sh`, `${T}/seed/scripts/mac-host/auto-update.sh`);
fs.copyFileSync(`${S}/scripts/mac-host/autopilot.sh`, `${T}/seed/scripts/mac-host/autopilot.sh`); fs.copyFileSync(`${S}/scripts/mac-host/node-path.sh`, `${T}/seed/scripts/mac-host/node-path.sh`); fs.chmodSync(`${T}/seed/scripts/mac-host/autopilot.sh`, 0o755);
fs.rmSync(`${T}/Library/LaunchAgents/com.takekash.watchdog.plist`, { force: true }); fs.rmSync(`${T}/loaded/com.takekash.watchdog`, { force: true });
G(`init -q -b main`, `${T}/seed`); G(`add -A`, `${T}/seed`); G(`commit -qm one`, `${T}/seed`); G(`-c push.negotiate=false push -q ${T}/o.git main`, `${T}/seed`);
sh(`git clone -q -b main ${T}/o.git ${T}/site`); fs.writeFileSync(`${T}/calls`, "");
const pub = () => sh(`HOME=${T} PATH=${T}/bin:$PATH SITE_DIR=${T}/site bash ${T}/site/scripts/mac-host/auto-update.sh once || true`);
const kicks = () => fs.readFileSync(`${T}/calls`, "utf8").split("\n").filter((l) => l.startsWith("kickstart")).length;
pub(); ok(kicks() === 1, "first run publishes what's checked out (covers a manual git pull)");
ok(fs.existsSync(`${T}/Library/LaunchAgents/com.takekash.watchdog.plist`) && fs.existsSync(`${T}/Library/LaunchAgents/com.takekash.awake.plist`), "auto-publish turns the autopilot on by itself (zero-touch)");
pub(); ok(kicks() === 1, "nothing new -> no restart");
fs.writeFileSync(`${T}/seed/netlify/functions/a.mjs`, "export default ("); G(`commit -qam bad`, `${T}/seed`); G(`-c push.negotiate=false push -q ${T}/o.git main`, `${T}/seed`);
pub(); ok(fs.readFileSync(`${T}/site/netlify/functions/a.mjs`, "utf8") === "export default 1;" && kicks() === 1, "broken code is rolled back, site not restarted");
console.log(`mac-host: ${pass} passed`);
