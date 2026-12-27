// Every 15 minutes: Backup Keeper reports the live site's last backup and whether that copy was proven to open (lib/backup-live.cjs).
import { getStore } from "@netlify/blobs";
import live from "../../lib/backup-live.cjs";
import kashbots from "../../lib/kashbots.cjs";
export default async () => {
  const r = live.report(live.read()); if (!r) return;
  const s = getStore("handoff"), old = await s.get("bd-backup-keeper", { type: "json" });
  if (old && old.at === r.at.toISOString() && old.status === r.raw.status && old.doing === r.raw.doing) return;   // nothing new
  if (old && old.trail && old.trail[0] && old.trail[0].at === r.at.toISOString()) r.raw.step = "";                 // one step per backup
  await kashbots.report(s, r.raw, { now: r.at });
};
export const config = { schedule: "*/15 * * * *" };
