// GET /api/town/public -> the same live town for anyone, with every free-text field stripped (lib/town-public.cjs). No sign-in.
// KashTown API (owner sign-in, or a worker holding HANDOFF_TOKEN): GET /api/town -> the town right now, built from the Kash Bots' real reports.
import { getStore } from "@netlify/blobs"; import crypto from "crypto";
import access from "../../lib/seo/access.cjs";
import kashbots from "../../lib/kashbots.cjs";
import town from "../../lib/kashtown.cjs";
import pub from "../../lib/town-public.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// One shared answer for 20 seconds, so public traffic never adds load on the bot store.
let cached = null, cachedAt = 0;
async function publicTown(env) {
  if (!cached || Date.now() - cachedAt > 20e3) { const bots = await kashbots.list(getStore("handoff")); cached = { ...town.snapshot(pub.sanitize(bots), { env }), public: true }; cachedAt = Date.now(); }
  return new Response(JSON.stringify(cached), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=20" } });
}

export default async (req) => {
  if (new URL(req.url).pathname === "/api/town/public") return req.method === "GET" ? publicTown(process.env) : json(405, { error: "Method not allowed" });
  const env = process.env; await access.ensureSigningSecret(getStore("keys"));
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const owner = bearer && access.isOwner(access.verifyToken(bearer, env) || "", env), worker = !!(env.HANDOFF_TOKEN && bearer && same(bearer, env.HANDOFF_TOKEN));
  if (!owner && !worker) return json(401, { error: "Sign in as the owner" });
  if (req.method !== "GET") return json(405, { error: "Method not allowed" });
  return json(200, town.snapshot(await kashbots.list(getStore("handoff")), { env }));
};
export const config = { path: ["/api/town", "/api/town/public"] };
