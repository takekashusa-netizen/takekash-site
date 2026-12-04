// Buyers' own pages (lib/clients.cjs).
//   GET  /api/clients/me?t=           client: their plan, brief questions and answers
//   POST /api/clients/brief {t,brief} client: save the brief -> personal plan by email, owner gets the brief to work from
import { getStore } from "@netlify/blobs";
import C from "../../lib/clients.cjs";
import CM from "../../lib/client-mail.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
import RL from "../../lib/ratelimit.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async (req, context) => {
  const env = process.env, url = new URL(req.url), route = url.pathname.split("/").pop(), store = getStore("clients");
  await access.ensureSigningSecret(getStore("keys"));
  const load = async (t) => { const id = C.verify(t, C.secretOf(env)); return id ? await store.get(`client:${id}`, { type: "json" }) : null; };

  if (req.method === "GET" && route === "me") {
    const c = await load(url.searchParams.get("t"));
    return c ? json(200, C.forClient(c)) : json(404, { error: "This link isn't valid. Reply to your order email and we'll send a new one." });
  }
  if (req.method === "POST" && route === "brief") {
    if (!(await RL.hit(getStore("ratelimit"), "client-brief", RL.ipOf(req, context), 30, 3600e3))) return json(429, { error: "Too many tries. Wait a bit and try again." });
    let body; try { body = await req.json(); } catch { return json(400, { error: "Bad request" }); }
    const c = await load(body && body.t);
    if (!c) return json(404, { error: "This link isn't valid." });
    const { brief, errors } = C.cleanBrief(c.offer.family, body.brief);
    if (errors.length) return json(400, { error: errors.join(" ") });
    const first = !c.briefAt;
    c.brief = brief; c.briefAt = Date.now();
    await store.setJSON(`client:${c.id}`, c);
    const view = { ...c, ...C.forClient(c) }, link = C.pageLink(env, c);
    const reply = env.REPLY_TO || access.ownerEmail(env);
    try {
      const o = CM.ownerBrief(view, link);
      await mail.send(env, { to: access.ownerEmail(env), subject: (first ? "" : "UPDATED ") + o.subject, html: o.html, replyTo: c.email || undefined });
      if (c.email) { const m = CM.briefThanks(view, link); await mail.send(env, { to: c.email, subject: m.subject, html: m.html, replyTo: reply }); }
    } catch (e) { console.error("client brief mail", e); }
    return json(200, C.forClient(c));
  }
  return json(404, { error: "Not found" });
};
export const config = { path: ["/api/clients/me", "/api/clients/brief"] };
