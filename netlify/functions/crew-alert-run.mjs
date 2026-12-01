// Every 15 min: email the owner when a Clip Crew job has waited for approval for two hours. Each job alerts once.
import { getStore } from "@netlify/blobs";
import crewAlert from "../../lib/crew-alert.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import notify from "../../lib/notify.cjs";
export default async () => {
  const env = process.env;
  const crew = getStore("crew"), ledger = getStore("crew-alerts");
  const jobs = [];
  for (const { key } of (await crew.list({ prefix: "job:" })).blobs) { const j = await crew.get(key, { type: "json" }); if (j) jobs.push(j); }
  const decisions = {};
  for (const { key } of (await crew.list({ prefix: "decision:" })).blobs) {
    const d = await crew.get(key, { type: "json" }); if (d) decisions[key.slice("decision:".length)] = true;
  }
  const seen = (await ledger.get("seen", { type: "json" })) || {};
  const alerted = (await ledger.get("alerted", { type: "json" })) || {};
  const { alerts, nextSeen } = crewAlert.plan({ jobs, decisions, seen, alerted });
  for (const a of alerts) {
    const m = crewAlert.emailFor(a, env);
    try { await mail.send(env, { to: access.ownerEmail(env), subject: m.subject, html: m.html }); alerted[a.job] = new Date().toISOString(); await notify.telegram(env, m.subject); }
    catch (e) { console.error("crew alert email failed", a.job, e); }
  }
  // Mac heartbeat: one email per outage, cleared when the Mac checks in again
  const lastSync = await crew.get("lastSync", { type: "json" });
  const hb = crewAlert.staleSync({ lastSync, alerted: !!(await ledger.get("macSilent", { type: "json" })) });
  if (hb.alert) {
    try { const m = crewAlert.macEmail(hb, env); await mail.send(env, { to: access.ownerEmail(env), subject: m.subject, html: m.html }); await notify.telegram(env, m.subject); await ledger.setJSON("macSilent", { at: new Date().toISOString() }); }
    catch (e) { console.error("mac silent email failed", e); }
  }
  if (hb.clear) await ledger.delete("macSilent");
  await ledger.setJSON("seen", nextSeen);
  await ledger.setJSON("alerted", alerted);
  console.log("[crew-alert]", alerts.length, "sent");
};
export const config = { schedule: "*/15 * * * *" };
