// Ringer pairing and status for the web voice line (the sockets themselves live in server/voice-relay.mjs).
//   POST /api/voice/register {agent, secret}  -> saved as pending, owner gets an approve link by email
//   GET  /api/voice/approve?t=...             -> owner's link: the Mac may connect
//   GET  /api/voice/status                    -> {online} so the Talk button knows whether to show
import { getStore } from "@netlify/blobs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import V from "../../lib/voice-relay.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export default async (req) => {
  const url = new URL(req.url), env = process.env, store = getStore("voice-relay");
  if (url.pathname.endsWith("/status")) return json(200, { online: !!(globalThis.__voiceRelay && globalThis.__voiceRelay.online()) });
  if (url.pathname.endsWith("/approve")) {
    const agent = V.readApprove(env, url.searchParams.get("t"));
    const rec = agent && (await store.get(`agent:${agent}`, { type: "json" }));
    if (!rec) return new Response("This link is not valid or has expired.", { status: 400, headers: { "content-type": "text/plain" } });
    rec.status = "approved"; rec.approvedAt = Date.now(); await store.setJSON(`agent:${agent}`, rec);
    return new Response("<p style='font:18px system-ui;padding:24px'>Approved. Ringer on your Mac can now answer the Talk to us button on takekash.com.</p>", { headers: { "content-type": "text/html" } });
  }
  if (url.pathname.endsWith("/register") && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json(400, { error: "bad json" }); }
    if (!V.validId(b.agent) || !V.validSecret(b.secret)) return json(400, { error: "bad agent" });
    const prev = await store.get(`agent:${b.agent}`, { type: "json" });
    if (prev) return json(200, { status: prev.status });   // never let a second registration replace a known secret
    const pending = []; for (const k of (await store.list({ prefix: "agent:" })).blobs || []) pending.push(k);
    if (pending.length >= 5) return json(429, { error: "too many devices; remove one first" });
    await store.setJSON(`agent:${b.agent}`, { secret: b.secret, status: "pending", name: String(b.name || "Mac").slice(0, 40), createdAt: Date.now() });
    const link = `${(env.SITE_URL || "https://takekash.com").replace(/\/$/, "")}/api/voice/approve?t=${V.approveToken(env, b.agent)}`;
    try { await mail.send(env, { to: access.ownerEmail(env), subject: "Approve Ringer on your Mac", html: `<p>A Mac (${esc(b.name || "Mac")}, device ${esc(b.agent)}) asked to answer the Talk to us button on takekash.com.</p><p><a href="${link}">Approve this Mac</a> (link works for 7 days).</p><p>If this wasn't you, ignore this email and nothing happens.</p>` }); } catch (e) { console.error("voice approve mail failed", e); }
    return json(200, { status: "pending" });
  }
  return json(404, { error: "not found" });
};
export const config = { path: ["/api/voice/register", "/api/voice/approve", "/api/voice/status"] };
