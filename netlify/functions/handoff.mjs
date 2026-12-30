// TakeKash hand-off board API. Owner only (Admin Hub sign-in), or a worker holding HANDOFF_TOKEN if you choose to set one.
//   GET  /api/handoff          -> { tasks, status, log, flows }
//   GET  /api/handoff/brief    -> text/markdown brief for a new Claude session
//   POST /api/handoff {action} -> add | claim | complete | fail | snooze | reassign | sweep
import { getStore } from "@netlify/blobs"; import fs from "fs"; import path from "path"; import crypto from "crypto"; import { fileURLToPath } from "url";
import access from "../../lib/seo/access.cjs"; import mail from "../../lib/mail.cjs"; import xq from "../../lib/xqueue.cjs"; import H from "../../lib/handoff.cjs"; import B from "../../lib/kashbots.cjs"; import buy from "../../lib/buy-check.cjs";
const FLOWS = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content/handoff-flows.json"), "utf8"));
const STANDING = (() => { try { return JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content/handoff-standing.json"), "utf8")); } catch { return []; } })();
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
export const notifyOwner = (env) => (subject, text) => mail.send(env, { to: access.ownerEmail(env), subject: `⚠️ ${subject}`, html: `<pre style="white-space:pre-wrap;font:14px sans-serif">${esc(text)}</pre>` });
export const runSweep = (env, now = new Date()) => H.sweep(getStore("handoff"), { social: getStore("social"), xq, env, f: fetch, standing: STANDING, buying: async () => buy.tasks(await getStore("health").get("buy-check", { type: "json" })) }, { now, notify: notifyOwner(env) });

export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const env = process.env, url = new URL(req.url), auth = req.headers.get("authorization") || "", bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const owner = bearer && access.isOwner(access.verifyToken(bearer, env) || "", env), worker = !!(env.HANDOFF_TOKEN && bearer && same(bearer, env.HANDOFF_TOKEN));
  if (!owner && !worker) return json(401, { error: "Owner only. Sign in to the Admin Hub first." });
  const s = getStore("handoff");
  if (req.method === "GET") {
    const tasks = await H.list(s), status = await s.get("ho-status", { type: "json" }), log = (await s.get("ho-log", { type: "json" })) || [];
    if (url.pathname.endsWith("/brief")) { if (!owner) return json(403, { error: "The brief is for the owner and Claude sessions." }); }
    if (url.pathname.endsWith("/brief")) return new Response(H.brief(tasks, status, FLOWS.flows, FLOWS.rules, log, await B.list(s)), { status: 200, headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" } });
    return json(200, { tasks: owner ? tasks : tasks.map(H.forWorker), status, log: owner ? log.slice(0, 40) : [], flows: FLOWS.flows, owners: H.OWNERS, bots: await B.list(s) });
  }
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
  if (!owner && !["add", "next", "claim", "complete", "fail", "report"].includes(b.action)) return json(403, { error: "A worker token can add, take, finish, fail or report on tasks only." });
  if (!owner && b.action === "add") { delete b.cmd; delete b.url; }
  if (!owner && ["claim", "complete", "fail"].includes(b.action)) { const t0 = await H.get(s, b.id); if (!t0 || t0.owner !== "agent") return json(403, { error: "A worker token only works on tasks in the helper agent lane." }); }
  try {
    switch (b.action) {
      case "add": return json(200, { ok: true, task: await H.add(s, b, { source: worker ? "agent" : "manual" }) });
      case "claim": return json(200, { ok: true, task: owner ? await H.claim(s, b.id, b.who || "owner") : H.forWorker(await H.claim(s, b.id, b.who || "agent")) });
      case "next": { const t = await H.next(s, b.owner || "agent", b.who || "agent"); return json(200, { ok: true, task: worker ? H.forWorker(t) : t }); }
      case "complete": return json(200, { ok: true, task: await H.complete(s, b.id, b.note) });
      case "fail": return json(200, { ok: true, task: await H.fail(s, b.id, b.reason || "no reason given") });
      case "snooze": return json(200, { ok: true, task: await H.snooze(s, b.id, b.hours) });
      case "reassign": return json(200, { ok: true, task: await H.reassign(s, b.id, b.owner) });
      case "report": return json(200, { ok: true, bot: await B.report(s, { ...b, who: b.who }) });
      case "sweep": return json(200, { ok: true, status: await runSweep(env) });
      default: return json(400, { error: "unknown action" });
    }
  } catch (e) { return json(400, { error: String(e.message || e) }); }
};
export const config = { path: ["/api/handoff", "/api/handoff/brief"] };
