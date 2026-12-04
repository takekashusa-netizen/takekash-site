// Daily: every active Clip Club member gets this month's clips once (idempotent per member per month) and a short email.
import { getStore } from "@netlify/blobs";
import C from "../../lib/clients.cjs";
import CM from "../../lib/client-mail.cjs";
import grants from "../../lib/partner-grants.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";

export async function runMonthly({ store, quota, env, now = Date.now(), send = (m) => mail.send(env, m) }) {
  let granted = 0;
  for (const b of (await store.list({ prefix: "client:" })).blobs) {
    const c = await store.get(b.key, { type: "json" }), due = C.dueGrant(c, now);
    if (!due || !c.email) continue;
    await grants.grant(quota, c.email, due.id, due.clips, new Date(now));
    c.grants = [...(c.grants || []), due.id]; await store.setJSON(b.key, c); granted++;
    if (c.createdAt && C.grantIdFor(c, c.createdAt) === due.id) continue;   // signup month: the welcome email already said so
    const m = CM.monthly({ ...c, ...C.forClient(c) }, C.pageLink(env, c), due.clips);
    try { await send({ to: c.email, subject: m.subject, html: m.html, replyTo: env.REPLY_TO || access.ownerEmail(env) }); } catch (e) { console.error("club monthly mail", e); }
  }
  return granted;
}
export default async () => {
  const n = await runMonthly({ store: getStore("clients"), quota: getStore("clip-quota"), env: process.env });
  console.log("[clients-run] monthly grants:", n);
};
export const config = { schedule: "17 13 * * *" };
