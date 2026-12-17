// /api/partner — TakeKash Partners (referral / affiliate / creator links)
//   POST {email, name, kind}        -> join: creates (or re-sends) the partner's link and emails it
//   POST {event:"visit", code}      -> counts a visit from a partner link
import { getStore } from "@netlify/blobs";
import partners from "../../lib/partners.cjs";
import mail from "../../lib/mail.cjs";
import RL from "../../lib/ratelimit.cjs";

const ORIGINS = new Set(["https://takekash.com", "https://www.takekash.com", "https://takekash.netlify.app"]);
const cors = (req) => { const o = req.headers.get("origin"); return ORIGINS.has(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" } : {}; };
const json = (req, s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method === "GET" && new URL(req.url).searchParams.get("board") === "1") {
    return json(req, 200, await partners.board(getStore("partners")));
  }
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });
  let b; try { b = await req.json(); } catch { return json(req, 400, { error: "bad request" }); }
  const store = getStore("partners"), ip = RL.ipOf(req, context);
  if (b.event === "visit") {
    if (!(await RL.hit(getStore("ratelimit"), "pvisit", ip, 60, 3600e3))) return json(req, 429, { error: "slow down" });
    return json(req, (await partners.visit(store, b.code)) ? 200 : 404, { ok: true });
  }
  if (!(await RL.hit(getStore("ratelimit"), "pjoin", ip, 5, 86400e3))) return json(req, 429, { error: "Too many sign-ups today. Try tomorrow." });
  let p; try { p = await partners.join(store, b); } catch (e) { return json(req, 400, { error: e.message }); }
  const link = `https://takekash.com/?r=${p.code}`;
  const pct = Number(process.env.PARTNER_COMMISSION_PCT) || null;
  const terms = p.kind === "referral" ? "When someone orders clips through your link, you both get 3 extra clips."
    : p.kind === "operator" ? "Thanks for applying as a delivery partner. We'll email you the terms and onboarding steps before any client work starts."
    : pct ? `You earn ${pct}% of every paid clip package ordered through your link.` : "We'll email you the commission terms for paid packages ordered through your link.";
  try { await mail.send(process.env, { to: p.email, subject: "Your TakeKash partner link", html: `<p>Your link: <a href="${esc(link)}">${esc(link)}</a></p><p>${esc(terms)}</p><p>Share it anywhere: your bio, a video description, a message to a creator friend.</p><p>— TakeKash</p>` }); }
  catch (e) { console.error("partner email failed", e); }
  return json(req, 200, { ok: true, link, kind: p.kind, terms, message: p.existing ? "You already have a link: here it is again (also emailed)." : "Your link is ready (also emailed)." });
};
export const config = { path: "/api/partner" };
