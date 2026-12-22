// /api/post-desk  (Authorization: Bearer <owner Admin Hub / Mac token>) — TakeKash Post Desk: our own scheduler, no outside service.
// The owner (hub or `kashbots post add`) queues posts; the owner's Mac kit pulls the ones that are due, publishes them
// with its own platform tokens (never stored here), and reports the result. Nothing posts unless the owner queued it.
//   GET                          -> { items: [...] }  newest first
//   POST {action:"add", caption, video_url, at, networks?}   -> queue one post
//   POST {action:"cancel", id}                                -> cancel a queued post
//   POST {action:"pull"}                                      Mac -> posts due now (marks them "sending")
//   POST {action:"report", id, ok, result}                    Mac -> done or failed
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import access from "../../lib/seo/access.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const NETS = new Set(["instagram"]);          // add a network here once its publisher exists in the kit
const ID = /^p[a-f0-9]{16}$/;
const STALE_SENDING_MS = 30 * 60 * 1000;      // a post stuck "sending" this long goes back to the queue (Mac crashed mid-post)

export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const auth = req.headers.get("authorization") || "";
  const email = auth.startsWith("Bearer ") ? access.verifyToken(auth.slice(7), process.env) : null;
  if (!email || !access.isOwner(email, process.env)) return json(401, { error: "unauthorized" });
  const store = getStore("postdesk");
  const all = async () => {
    const out = [];
    for (const { key } of (await store.list({ prefix: "post:" })).blobs) { const p = await store.get(key, { type: "json" }); if (p) out.push(p); }
    return out;
  };
  if (req.method === "GET") return json(200, { items: (await all()).sort((a, b) => String(b.at).localeCompare(String(a.at))) });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let body; try { body = await req.json(); } catch { return json(400, { error: "bad json" }); }
  const now = new Date();

  if (body.action === "add") {
    const caption = String(body.caption || "").trim();
    if (!caption || caption.length > 2200) return json(400, { error: "caption needs 1 to 2200 characters" });
    let vurl; try { vurl = new URL(String(body.video_url || "")); } catch { return json(400, { error: "video_url must be a public https link" }); }
    if (vurl.protocol !== "https:") return json(400, { error: "video_url must be a public https link" });
    const at = new Date(String(body.at || ""));
    if (Number.isNaN(at.getTime())) return json(400, { error: "at must be a date and time" });
    const networks = (Array.isArray(body.networks) && body.networks.length ? body.networks : ["instagram"]).map(String);
    if (!networks.every((n) => NETS.has(n))) return json(400, { error: "unsupported network" });
    const id = "p" + crypto.randomBytes(8).toString("hex");
    const post = { id, caption, video_url: vurl.href, networks, at: at.toISOString(), status: "queued", created: now.toISOString(), by: email };
    await store.setJSON(`post:${id}`, post);
    return json(200, { ok: true, post });
  }
  if (body.action === "cancel") {
    if (!ID.test(String(body.id || ""))) return json(400, { error: "bad id" });
    const p = await store.get(`post:${body.id}`, { type: "json" });
    if (!p) return json(404, { error: "unknown post" });
    if (p.status !== "queued") return json(409, { error: `already ${p.status}` });
    await store.setJSON(`post:${p.id}`, { ...p, status: "cancelled", cancelledAt: now.toISOString() });
    return json(200, { ok: true });
  }
  if (body.action === "pull") {
    const due = [];
    for (const p of await all()) {
      const stale = p.status === "sending" && now - new Date(p.sentAt || 0) > STALE_SENDING_MS;
      if ((p.status === "queued" || stale) && new Date(p.at) <= now) {
        const next = { ...p, status: "sending", sentAt: now.toISOString() };
        await store.setJSON(`post:${p.id}`, next); due.push(next);
      }
    }
    due.sort((a, b) => a.at.localeCompare(b.at));
    await store.setJSON("lastSync", { at: now.toISOString() });
    return json(200, { due: due.slice(0, 5) });                    // at most 5 per pull, oldest first
  }
  if (body.action === "report") {
    if (!ID.test(String(body.id || ""))) return json(400, { error: "bad id" });
    const p = await store.get(`post:${body.id}`, { type: "json" });
    if (!p) return json(404, { error: "unknown post" });
    if (p.status !== "sending") return json(409, { error: `post is ${p.status}` });
    const result = JSON.parse(JSON.stringify(body.result || {}).slice(0, 4000));
    await store.setJSON(`post:${p.id}`, { ...p, status: body.ok === true ? "posted" : "failed", doneAt: now.toISOString(), result });
    return json(200, { ok: true });
  }
  return json(400, { error: "unknown action" });
};

export const config = { path: "/api/post-desk" };
