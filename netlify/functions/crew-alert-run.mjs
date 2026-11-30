// Hourly: email the owner when a Clip Crew job has waited for approval for two hours. Each job alerts once.
import { getStore } from "@netlify/blobs";
import crewAlert from "../../lib/crew-alert.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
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
    try { await mail.send(env, { to: access.ownerEmail(env), subject: m.subject, html: m.html }); alerted[a.job] = new Date().toISOString(); }
    catch (e) { console.error("crew alert email failed", a.job, e); }
  }
  await ledger.setJSON("seen", nextSeen);
  await ledger.setJSON("alerted", alerted);
  console.log("[crew-alert]", alerts.length, "sent");
};
export const config = { schedule: "0 * * * *" };
