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
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const html = `<p>Analytics archive: ${rows.length} new day(s), ${rows[0].day} to ${mark}. Keep this email; together these emails are a full copy of the archive. The complete file is at /api/archive?format=csv (owner sign-in).</p><pre style="font-size:11px">${esc(archive.toCSV(rows))}</pre>`;
  try {
    await mail.send(process.env, { to: access.ownerEmail(process.env), subject: `TakeKash analytics archive: ${rows[0].day} to ${mark}`, html });
    await archiveStore.setJSON("meta:lastEmailed", { day: mark, at: new Date().toISOString() });
  } catch (e) { console.error("archive email failed", e); }
};
export const config = { schedule: "17 6 * * *" };
