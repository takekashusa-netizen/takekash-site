// Mondays 8:07 am Central (14:07 UTC): email the owner the weekly growth report (growth tree, sources, ABM, partners).
import { getStore } from "@netlify/blobs";
import disk from "../../lib/disk.cjs";
import report from "../../lib/growth-report.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
export default async () => {
  const env = process.env;
  const r = await report.build({ funnelStore: getStore("funnel"), abmStore: getStore("abm"), partnerStore: getStore("partners"), turnaroundStore: getStore("turnaround"), orderStore: getStore("orders"), env: process.env, diskInfo: disk.read() });
  const link = `<p><a href="${env.SITE_URL || "https://takekash.netlify.app"}/admin/hub">Open the Command Center →</a></p>`;
  try { await mail.send(env, { to: access.ownerEmail(env), subject: r.subject, html: r.html + link }); } catch (e) { console.error("growth report email failed", e); }
  console.log("[growth-report]", r.subject);
};
export const config = { schedule: "7 14 * * 1" };
