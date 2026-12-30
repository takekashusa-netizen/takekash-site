// Every 3 hours: check the clip engine, job queue and email sender; email the owner about new problems.
// The latest result also shows in Admin Hub → System.
import { getStore } from "@netlify/blobs";
import health from "../../lib/health.cjs";
import backupStatus from "../../lib/backup-status.cjs";
import backupLive from "../../lib/backup-live.cjs";
import offsite from "../../lib/backup-offsite.cjs";
import buy from "../../lib/buy-check.cjs";
import disk from "../../lib/disk.cjs";
import behind from "../../lib/site-behind.cjs";
import notify from "../../lib/notify.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import fs from "fs"; import os from "os"; import path from "path";
function autoUpdateState() {
  const f = path.join(os.homedir(), ".takekash", "auto-update.log");
  try { const st = fs.statSync(f); const t = fs.readFileSync(f, "utf8"); return { logText: t.slice(-4000), logMtimeMs: st.mtimeMs }; } catch { return {}; }
}
function backupState() {
  try { return { logText: fs.readFileSync(path.join(os.homedir(), ".takekash", "backup.log"), "utf8").slice(-4000) }; } catch { return {}; }
}
function macSeen() { try { return JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR || "/data", "mac-heartbeat.json"), "utf8")).at; } catch { return undefined; } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export default async () => {
  const env = process.env, problems = [...await health.check({ requests: getStore("clip-requests"), outbox: getStore("mail-outbox"), macAt: macSeen() }), ...health.autoUpdateProblems(autoUpdateState()), ...health.paymentProblems(env), ...buy.problems(await getStore("health").get("buy-check", { type: "json" })), ...backupStatus.problems(backupState()), ...backupLive.problems(backupLive.read()), ...offsite.problems(await offsite.state(getStore("backup-offsite"))), ...disk.problems(disk.read()), ...await behind.check(getStore("health"), { served: env.SITE_VERSION, main: await behind.mainSha() })];
  const now = await health.due(getStore("health"), problems);
  if (now.length) {
    try { await mail.send(env, { to: access.ownerEmail(env), subject: `⚠️ TakeKash needs attention (${now.length})`, html: `<ul>${now.map((p) => `<li>${esc(p.text)}</li>`).join("")}</ul><p><a href="${env.SITE_URL || "https://takekash.com"}/admin/hub">Open the Admin Hub →</a></p>` }); await notify.telegram(env, `TakeKash needs attention:\n${now.map((p) => "- " + p.text).join("\n")}`); }
    catch (e) { console.error("health alert email failed", e); }
  }
  console.log("[health-run]", problems.map((p) => p.id).join(",") || "ok");
};
export const config = { schedule: "37 */3 * * *" };
