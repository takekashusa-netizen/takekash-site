// Daily 12:17 am Central (06:17 UTC): add yesterday to the permanent analytics archive (lib/archive.cjs).
// Sundays: email the owner every archived day not emailed before, as CSV, so a full copy also lives in Gmail.
import { getStore } from "@netlify/blobs";
import archive from "../../lib/archive.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
export default async () => {
  const archiveStore = getStore("archive");
  const added = await archive.run({ funnelStore: getStore("funnel"), analyticsStore: getStore("analytics"), archiveStore });
  console.log("[archive-run] archived", added.length, "day(s)", added.slice(-3).join(" "));
  if (new Date().getUTCDay() !== 0) return;
  const { rows, mark } = await archive.unsent(archiveStore);
  if (!rows.length) return;
  const to = new Date(Date.now() - 864e5).toISOString().slice(0, 10), from = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const y = await archive.yoy(archiveStore, from, to);
  const keyRows = Object.entries(y.metrics).filter(([k]) => /^(funnel\.(page_home|purchase|clip_request|pros_request|checkout_started)|youtube\.)/.test(k));
  const yoyHtml = y.days.lastYear ? `<h3>This week vs the same week last year</h3><table border="1" cellpadding="4" style="border-collapse:collapse;font-size:12px"><tr><th>Metric</th><th>${from} to ${to}</th><th>Last year</th><th>Change</th></tr>${keyRows.map(([k, m]) => `<tr><td>${k}</td><td>${m.thisYear}</td><td>${m.lastYear}</td><td>${m.change === null ? "new" : m.change + "%"}</td></tr>`).join("")}</table>`
    : `<p>Year-over-year: no data for the same week last year yet; comparisons start once the archive is a year old.</p>`;
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const html = `<p>Analytics archive: ${rows.length} new day(s), ${rows[0].day} to ${mark}. Keep this email; together these emails are a full copy of the archive. The complete file is at /api/archive?format=csv (owner sign-in); add ?compare=yoy for this year vs last year.</p>${yoyHtml}<pre style="font-size:11px">${esc(archive.toCSV(rows))}</pre>`;
  try {
    await mail.send(process.env, { to: access.ownerEmail(process.env), subject: `TakeKash analytics archive: ${rows[0].day} to ${mark}`, html });
    await archiveStore.setJSON("meta:lastEmailed", { day: mark, at: new Date().toISOString() });
  } catch (e) { console.error("archive email failed", e); }
};
export const config = { schedule: "17 6 * * *" };
