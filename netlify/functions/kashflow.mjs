// KashFlow API (owner sign-in, or a worker holding HANDOFF_TOKEN):
//   GET  /api/kashflow                    -> flows with their last runs
//   POST /api/kashflow {action:"save", flow:{...}} | {action:"remove", id} | {action:"run", id, input}
import { getStore } from "@netlify/blobs"; import crypto from "crypto";
import access from "../../lib/seo/access.cjs";
import K from "../../lib/kashflow.cjs";
import kashbots from "../../lib/kashbots.cjs";
import social from "../../lib/social.cjs";
import mail from "../../lib/mail.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const stores = () => ({ kashflow: getStore("kashflow"), social: getStore("social"), handoff: getStore("handoff") });
export const ctx = (env = process.env) => ({ env, f: fetch, mail, social, kashbots });

export default async (req) => {
  const env = process.env; await access.ensureSigningSecret(getStore("keys"));
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const owner = bearer && access.isOwner(access.verifyToken(bearer, env) || "", env), worker = !!(env.HANDOFF_TOKEN && bearer && same(bearer, env.HANDOFF_TOKEN));
  if (!owner && !worker) return json(401, { error: "Sign in as the owner" });
  const st = stores();
  if (req.method === "GET") { const flows = await K.listFlows(st.kashflow); return json(200, { flows: await Promise.all(flows.map(async (f) => ({ ...f, runs: (await K.runsOf(st.kashflow, f.id)).slice(0, 5) }))) }); }
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let b; try { b = await req.json(); } catch { return json(400, { error: "Bad JSON" }); }
  try {
    if (b.action === "save") return json(200, { flow: await K.saveFlow(st.kashflow, b.flow || {}) });
    if (b.action === "remove") { await K.removeFlow(st.kashflow, String(b.id || "")); return json(200, { ok: true }); }
    if (b.action === "run") { const fl = (await K.listFlows(st.kashflow)).find((f) => f.id === b.id); if (!fl) return json(404, { error: "No such flow" }); return json(200, { run: await K.run(st, fl, b.input || {}, ctx(env)) }); }
    return json(400, { error: "Unknown action" });
  } catch (e) { return json(400, { error: e.message }); }
};
export const config = { path: "/api/kashflow" };
