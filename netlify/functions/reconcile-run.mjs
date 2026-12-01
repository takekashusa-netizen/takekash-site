// Weekly (Monday 14:30 UTC): compare partner credits with paid orders. Emails the owner only when something does not match.
import { getStore } from "@netlify/blobs";
import reconcile from "../../lib/reconcile.cjs";
import mail from "../../lib/mail.cjs";
import access from "../../lib/seo/access.cjs";
export default async () => {
  const env = process.env;
  const r = await reconcile.collect(getStore("orders"), getStore("partners"));
  console.log("[reconcile]", r.ok ? "all matched" : `${r.missingCredit.length} missing, ${r.unknownCredit.length} unknown`);
  if (r.ok) return;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rows = [...r.missingCredit.map((m) => `<li>Paid order ${esc(m.id)} names partner ${esc(m.partner)} but has no commission credit</li>`),
    ...r.unknownCredit.map((u) => `<li>Commission credit ${esc(u.id)} for partner ${esc(u.partner)} has no matching order</li>`)].join("");
  try { await mail.send(env, { to: access.ownerEmail(env), subject: "Partner payouts: reconciliation needs a look", html: `<p>Read-only check. Nothing was changed.</p><ul>${rows}</ul>` }); }
  catch (e) { console.error("reconcile email failed", e); }
};
export const config = { schedule: "30 14 * * 1" };
