// Daily: ask customers whose clips were delivered ~2 days ago for a quick review (once per job).
import { getStore } from "@netlify/blobs";
import R from "../../lib/reviews.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
export async function runAsk({ store, env, now = Date.now(), send = (m) => mail.send(env, m) }) {
  const secret = env.SEO_TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET, owner = access.ownerEmail(env);
  const site = (env.SITE_URL && !/netlify\.app/.test(env.SITE_URL) ? env.SITE_URL : "https://takekash.com").replace(/\/$/, "");
  let n = 0;
  for (const b of (await store.list({ prefix: "req:" })).blobs) {
    const r = await store.get(b.key, { type: "json" });
    if (!R.shouldAsk(r, owner, now)) continue;
    const link = `${site}/review?t=${R.sign({ jid: b.key.slice(4), e: r.email }, secret, "ask", 30, now)}`;
    try {
      await send({ to: r.email, replyTo: env.REPLY_TO || owner, subject: "How did your clips do?",
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;line-height:1.55"><p>Hey,</p><p>Your clips went out 2 days ago. Quick favor: how did they turn out? It takes 20 seconds, and it helps other streamers decide.</p><p><a href="${link}" style="display:inline-block;background:#E8452F;color:#fff;text-decoration:none;font-weight:bold;border-radius:8px;padding:12px 18px">Rate my clips</a></p><p>Not happy with something? Reply to this email and I'll fix it.</p><p>TakeKash Gaming</p></div>` });
      r.reviewAskedAt = new Date(now).toISOString(); await store.setJSON(b.key, r); n++;
    } catch (e) { console.error("review ask", e); }
  }
  return n;
}
export default async () => { console.log("[reviews-run] asked:", await runAsk({ store: getStore("clip-requests"), env: process.env })); };
export const config = { schedule: "23 16 * * *" };
