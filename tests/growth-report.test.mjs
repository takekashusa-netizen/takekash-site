// node tests/growth-report.test.mjs — weekly owner report content
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "gr-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const R = (await import("../lib/growth-report.cjs")).default, funnel = (await import("../lib/seo/funnel.cjs")).default;
const abm = (await import("../lib/abm.cjs")).default, P = (await import("../lib/partners.cjs")).default;
const fs1 = getStore("funnel"), as = getStore("abm"), ps = getStore("partners");
await funnel.track(fs1, "src_youtube"); await funnel.track(fs1, "src_abm"); await funnel.track(fs1, "clip_request");
await abm.count(as, "bigspeak", "visit");
const p = await P.join(ps, { email: "a@b.co", name: "Ann", kind: "referral" }); await P.credit(ps, p.code, { id: "x1", email: "c@d.co" });
const r = await R.build({ funnelStore: fs1, abmStore: as, partnerStore: ps });
ok(/2 tagged visits, 1 requests/.test(r.subject), "subject sums tagged visits and requests");
ok(r.html.includes("BigSpeak (1 visit(s)") && r.accts === 1, "engaged ABM accounts listed");
ok(r.owed === 1 && r.html.includes("Ann"), "rewards owed listed");
ok(fs.readFileSync("netlify/functions/growth-report-run.mjs", "utf8").includes('schedule: "7 14 * * 1"'), "scheduled Mondays");
console.log(`growth-report: ${pass} passed`); await srv.stop(); process.exit(0);
