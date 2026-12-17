// Mondays 8:07 am Central (14:07 UTC): email the owner the weekly growth report (growth tree, sources, ABM, partners).
import { getStore } from "@netlify/blobs";
import disk from "../../lib/disk.cjs";
import report from "../../lib/growth-report.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import assistant from "../../lib/assistant.cjs";
import scorecard from "../../lib/scorecard.cjs";
export default async () => {
  const env = process.env;
  const r = await report.build({ funnelStore: getStore("funnel"), abmStore: getStore("abm"), partnerStore: getStore("partners"), turnaroundStore: getStore("turnaround"), orderStore: getStore("orders"), env: process.env, diskInfo: disk.read() });
  const ai = assistant.insights(await getStore("assistant").get("log", { type: "json" }));
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const aiHtml = `<h3>Website assistant</h3><p>${ai.count} question(s) this week.${ai.topPages.length ? " Most-sent pages: " + ai.topPages.map(([u, n]) => `${esc(u)} (${n})`).join(", ") + "." : ""}</p>` +
    (ai.ideas && ai.ideas.length ? `<p>Publish next, most-asked first. Each is a question the site couldn't answer well; a page that answers it closes the gap:</p><ol>${ai.ideas.map((g) => `<li><b>${esc(g.title)}</b> (asked ${g.n}x)</li>`).join("")}</ol>` : ai.gaps.length ? `<p>Questions the site couldn't answer well (ideas for new posts):</p><ul>${ai.gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : "");
  const sc = scorecard.html(await scorecard.build(env).catch(() => ({ connected: false })));
  const link = sc + aiHtml + `<p><a href="${env.SITE_URL || "https://takekash.netlify.app"}/admin/hub">Open the Command Center →</a></p>`;
  try { await mail.send(env, { to: access.ownerEmail(env), subject: r.subject, html: r.html + link }); } catch (e) { console.error("growth report email failed", e); }
  console.log("[growth-report]", r.subject);
};
export const config = { schedule: "7 14 * * 1" };
