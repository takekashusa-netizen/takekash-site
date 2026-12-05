// POST /api/engine-posts  (Authorization: Bearer <GitHub Actions OIDC token from owner-streams.yml on main>)
// Body: { clips: [{ contentId, mediaUrl, title }] } -> scheduled into TakeKash Social (lib/autopost.cjs).
import { getStore } from "@netlify/blobs";
import oidc from "../../lib/github-oidc.cjs";
import autopost from "../../lib/autopost.cjs";
import analytics from "../../lib/analytics.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const auth = req.headers.get("authorization") || "";
  const claims = auth.startsWith("Bearer ") ? await oidc.verify(auth.slice(7), { workflow: oidc.OWNER_STREAMS }).catch(() => null) : null;
  if (!claims) return json(401, { error: "unauthorized" });
  let b; try { b = await req.json(); } catch { return json(400, { error: "bad json" }); }
  const channels = await analytics.report(getStore("analytics")).catch(() => []);
  const r = await autopost.schedule(getStore("social"), Array.isArray(b && b.clips) ? b.clips : [], new Date(), { channels });
  console.log("[engine-posts]", r.scheduled.length, "scheduled,", r.skipped, "skipped,", r.full, "waiting for room");
  return json(200, { scheduled: r.scheduled.length, skipped: r.skipped, waiting: r.full });
};
export const config = { path: "/api/engine-posts" };
