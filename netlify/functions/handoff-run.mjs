// Every 15 minutes: look at the real state of the business, open tasks for what is wrong, close the ones that fixed themselves,
// hand stuck work to the owner, and email the owner once about anything that truly needs them.
import { runSweep } from "./handoff.mjs";
export default async () => {
  const r = await runSweep(process.env);
  if (r.made || r.closed || r.escalated || r.broken.length) console.log("[handoff]", r);
};
export const config = { schedule: "*/15 * * * *" };
