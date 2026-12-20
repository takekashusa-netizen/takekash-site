// KashTown API (owner sign-in, or a worker holding HANDOFF_TOKEN): GET /api/town -> the town right now, built from the Kash Bots' real reports.
import { getStore } from "@netlify/blobs"; import crypto from "crypto";
import access from "../../lib/seo/access.cjs";
import kashbots from "../../lib/kashbots.cjs";
import town from "../../lib/kashtown.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default async (req) => {
  const env = process.env; await access.ensureSigningSecret(getStore("keys"));
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const owner = bearer && access.isOwner(access.verifyToken(bearer, env) || "", env), worker = !!(env.HANDOFF_TOKEN && bearer && same(bearer, env.HANDOFF_TOKEN));
  if (!owner && !worker) return json(401, { error: "Sign in as the owner" });
  if (req.method !== "GET") return json(405, { error: "Method not allowed" });
  return json(200, town.snapshot(await kashbots.list(getStore("handoff")), { env }));
};
export const config = { path: "/api/town" };
