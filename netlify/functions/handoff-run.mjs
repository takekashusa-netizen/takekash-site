// Every 3 hours: look at the real state of the business, open tasks for what is wrong, close the ones that fixed themselves,
// hand stuck work to the owner, and email the owner once about anything that truly needs them.
import { getStore } from "@netlify/blobs";
import { runSweep } from "./handoff.mjs";
import kashbots from "../../lib/kashbots.cjs";
export default async () => {
  const r = await runSweep(process.env);
  if (r.made || r.closed || r.escalated || r.broken.length) console.log("[handoff]", r);
  // Kash Bots: Site Fixer reports in on every sweep (never lets a report problem break the sweep)
  const acts = [r.made && `opened ${r.made}`, r.closed && `closed ${r.closed}`, r.escalated && `handed ${r.escalated} to you`, r.broken.length && `${r.broken.length} problem(s) found`].filter(Boolean).join(", ");
  await kashbots.report(getStore("handoff"), { who: "Site Fixer", everyMin: 180, job: "Checks the real state of the business every 3 hours, opens tasks for what is wrong, closes the ones that fix themselves and hands stuck work to you.", status: r.broken.length ? "working" : "idle", doing: acts || "Checked everything, all good", step: acts }).catch((e) => console.log("[kashbots]", e.message));
};
export const config = { schedule: "7 */3 * * *" };
