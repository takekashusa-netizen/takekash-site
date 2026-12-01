// GET /api/turnaround -> { shown:false } until five clips have been measured, then the median and 90th percentile.
import { getStore } from "@netlify/blobs";
import turnaround from "../../lib/turnaround.cjs";
export default async () => {
  const view = turnaround.publicView(await turnaround.load(getStore("turnaround")));
  return new Response(JSON.stringify(view), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
};
export const config = { path: "/api/turnaround" };
