// /api/abm — public side of TakeKash ABM.
//   GET  ?acct=<slug>           -> {name, segment, headline, sub} for that account's personalized /events page
//   POST {acct, event:"visit"|"cta"} -> counts the account's engagement (known slugs only, rate limited)
import { getStore } from "@netlify/blobs";
import abm from "../../lib/abm.cjs";
import RL from "../../lib/ratelimit.cjs";

const ORIGINS = new Set(["https://takekash.com", "https://www.takekash.com", "https://takekash.netlify.app"]);
const cors = (req) => { const o = req.headers.get("origin"); return ORIGINS.has(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" } : {}; };
const json = (req, s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  const store = getStore("abm");
  if (req.method === "GET") {
    const a = await abm.get(store, new URL(req.url).searchParams.get("acct"));
    return json(req, 200, abm.publicView(a));
  }
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });
  if (!(await RL.hit(getStore("ratelimit"), "abm", RL.ipOf(req, context), 60, 3600e3))) return json(req, 429, { error: "slow down" });
  let b; try { b = await req.json(); } catch { return json(req, 400, { error: "bad request" }); }
  const a = await abm.count(store, b.acct, b.event);
  return json(req, a ? 200 : 404, { ok: !!a });
};
export const config = { path: "/api/abm" };
