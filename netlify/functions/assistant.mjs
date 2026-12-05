// POST /api/assistant {message, history:[{role,content}]} -> {reply, links:[{url,title}], human:bool, ai:bool}
// AI answers from the site's own pages. Limits: 20 questions per visitor per hour; ASSISTANT_DAILY_LIMIT model calls
// a day (default 400); past the cap, or with no ANTHROPIC_API_KEY, it answers from the best matching page instead.
import { getStore } from "@netlify/blobs";
import A from "../../lib/assistant.cjs";
import RL from "../../lib/ratelimit.cjs";

const IX = A.index(A.loadDocs());
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function underCap(store, now = new Date()) {
  const cap = +process.env.ASSISTANT_DAILY_LIMIT || 400, day = now.toISOString().slice(0, 10);
  const c = (await store.get("assistant:calls", { type: "json" })) || {};
  if (c.day !== day) { c.day = day; c.n = 0; }
  if (c.n >= cap) return false;
  c.n += 1; await store.setJSON("assistant:calls", c); return true;
}

export default async (req, context) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const store = getStore("ratelimit");
  if (!(await RL.hit(store, "assistant", RL.ipOf(req, context), 20, 3600e3))) return json(429, { error: "You've asked a lot this hour. Tap \"Talk to a person\" and we'll answer by email." });
  const body = await req.json().catch(() => ({}));
  const q = String(body.message || "").trim().slice(0, 600);
  if (!q) return json(400, { error: "Type a question" });
  const hits = A.search(IX, q, 4);
  const links = hits.slice(0, 3).map((h) => ({ url: h.url, title: h.title }));
  const human = A.needsHuman(q);
  const logIt = (ai) => A.logQuestion(getStore("assistant"), q, hits, ai).catch(() => {});
  if (process.env.ANTHROPIC_API_KEY && (await underCap(getStore("assistant")))) {
    try { const reply = await A.ask(q, Array.isArray(body.history) ? body.history : [], hits); await logIt(true); return json(200, { reply, links, human, ai: true }); }
    catch (e) { console.error("[assistant] model failed", e?.message || e); }
  }
  await logIt(false);
  return json(200, { reply: A.fallback(hits, q, human), links: human ? [{ url: "/portal", title: "Customer portal" }] : links, human, ai: false });
};
export const config = { path: "/api/assistant" };
