// Every 5 minutes: bring the scheduled Claude tasks' check-ins into KashTown (see lib/crew-checkin.cjs).
import { getStore } from "@netlify/blobs";
import kashbots from "../../lib/kashbots.cjs";
import checkin from "../../lib/crew-checkin.cjs";
export default async () => {
  const r = await checkin.sync(getStore("handoff"), kashbots);
  if (r.updated || r.missing.length) console.log("[crew-checkin]", r);
};
export const config = { schedule: "*/5 * * * *" };
