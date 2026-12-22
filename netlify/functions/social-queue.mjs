// Posting bridge for the owner's Mac (autoclip-pipeline worker/social_bridge.py). Owner sign-in token only.
// GET  /api/social-queue[?peek=1]             -> { posts: [{id, platforms, title, caption, mediaUrl, contentId}] }
// POST /api/social-queue/result {id, platform, status, url?, error?, note?}
// POST /api/social-queue/stats  {id, platform, views}       -> views feed the views engine (lib/views-engine.cjs)
// GET  /api/social-queue/accounts | POST {accounts:[...]}    -> which accounts the autopilot posts to
// GET  /api/social-queue/engine                              -> average views vs the 25K goal, by topic and account
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import social from "../../lib/social.cjs";
import autopost from "../../lib/autopost.cjs";
import VE from "../../lib/views-engine.cjs";
import analytics from "../../lib/analytics.cjs";
import TT from "../../lib/ttdrafts.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const auth = req.headers.get("authorization") || "", env = process.env;
  const email = auth.startsWith("Bearer ") ? access.verifyToken(auth.slice(7), env) : null;
  if (!email || !access.isOwner(email, env)) return json(401, { error: "Owner only" });
  const store = getStore("social"), url = new URL(req.url);
  const path = url.pathname;
  if (path.endsWith("/accounts")) {
    if (req.method === "GET") return json(200, { accounts: await autopost.accounts(store) });
    if (req.method === "POST") {
      let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
      const list = (Array.isArray(b.accounts) ? b.accounts : []).map((x) => String(x).replace(/^@/, "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40)).filter(Boolean).slice(0, 50);
      if (!list.length) return json(400, { error: "Send at least one account handle" });
      await store.setJSON("config:accounts", [...new Set(list)]); return json(200, { accounts: [...new Set(list)] });
    }
  }
  if (path.endsWith("/engine") && req.method === "GET") {
    const ch = await analytics.report(getStore("analytics")).catch(() => []);
    const { samples } = await autopost.learning(store, ch);
    return json(200, VE.summary(samples));
  }
  if (path.endsWith("/stats") && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
    try { await social.recordStats(store, String(b.id || ""), String(b.platform || ""), b.views); return json(200, { ok: true }); }
    catch (e) { return json(400, { error: e.message }); }
  }
  if (req.method === "GET") return json(200, { posts: await social.claimDue(store, { claim: url.searchParams.get("peek") !== "1", skip: TT.ready() ? ["tiktok"] : [] }) });
  if (req.method === "POST" && url.pathname.endsWith("/result")) {
    let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
    try { const p = await social.recordResult(store, String(b.id || ""), String(b.platform || ""), b); return json(200, { ok: true, status: p.status }); }
    catch (e) { return json(400, { error: e.message }); }
  }
  return json(405, { error: "Method not allowed" });
};
export const config = { path: ["/api/social-queue", "/api/social-queue/result", "/api/social-queue/stats", "/api/social-queue/accounts", "/api/social-queue/engine"] };
