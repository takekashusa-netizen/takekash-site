// TakeKash Admin Hub — owner only, full access.
//   POST /api/admin-hub/signin {email}       -> emails the owner a 30-day sign-in link (same answer for anyone)
//   GET  /api/admin-hub                      -> everything: engine, mail, jobs (with every step), subscribers, lists
//   POST /api/admin-hub {action, ...}        -> requeue | cancel | note | retryMail | dropMail | upsertList | upsertSequence | broadcast
//                                               | reply | closeChat | reopenChat | saveContact | importLeads | leadStage | savePost | postStatus
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import mail from "../../lib/mail.cjs";
import lists from "../../lib/lists.cjs";
import D from "../../lib/seo/delivery.cjs";
import T from "../../lib/timeline.cjs";
import crm from "../../lib/crm.cjs";
import abm from "../../lib/abm.cjs";
import partners from "../../lib/partners.cjs";
import social from "../../lib/social.cjs";
import analytics from "../../lib/analytics.cjs";
import agentlab from "../../lib/agentlab.cjs";
import xq from "../../lib/xqueue.cjs";
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const all = async (store, prefix, limit = 500) => {
  const out = [];
  for (const { key } of (await store.list({ prefix })).blobs) {
    if (out.length >= limit) break;
    const v = await store.get(key, { type: "json" });
    if (v) out.push({ key, ...v });
  }
  return out;
};

// Public GitHub API (repo is public): latest clip-engine and owner-stream runs. Never fails the overview.
async function engineRuns() {
  const repo = "takekashusa-netizen/autoclip-pipeline", out = {};
  for (const wf of ["owner-streams.yml", "customer-job.yml"]) {
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/runs?per_page=8`, { headers: { "User-Agent": "takekash-admin", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(6000) });
      const d = r.ok ? await r.json() : { workflow_runs: [] };
      out[wf.replace(".yml", "")] = (d.workflow_runs || []).map((x) => ({ id: x.id, status: x.status, conclusion: x.conclusion, branch: x.head_branch, event: x.event, at: x.created_at, url: x.html_url }));
    } catch { out[wf.replace(".yml", "")] = null; }
  }
  return out;
}

const escH = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function overview() {
  const req = getStore("clip-requests"), box = getStore("mail-outbox"), m = getStore("mail");
  const jobs = (await all(req, "req:", 1000)).map(({ key, cbk, slots, ...r }) => r)
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200);
  const subs = (await all(m, "sub:", 5000)).map(({ key, ...s }) => s);
  const byStatus = subs.reduce((a, s) => ((a[s.status] = (a[s.status] || 0) + 1), a), {});
  const perList = {};
  for (const s of subs) if (s.status === "active") for (const l of s.lists || []) perList[l] = (perList[l] || 0) + 1;
  return {
    engine: {
      lastPoll: await req.get("engine:lastPoll", { type: "json" }),
      queued: (await req.list({ prefix: "queue:" })).blobs.length,
      macLastPoll: await req.get("mac:lastPoll", { type: "json" }),
      macQueued: (await req.list({ prefix: "macqueue:" })).blobs.length,
      running: (await all(req, "running:")).map((r) => ({ id: r.key.slice(8), at: new Date(r.at).toISOString(), run: r.run, tries: r.tries })),
    },
    mail: {
      provider: mail.provider(process.env),
      senderLastPoll: await box.get("sender:lastPoll", { type: "json" }),
      queued: (await box.list({ prefix: "msg:" })).blobs.length,
      sending: (await box.list({ prefix: "lease:" })).blobs.length,
      failed: (await all(box, "failed:", 50)).map(({ key, html, ...f }) => f),
    },
    jobs,
    jobCounts: jobs.reduce((a, j) => ((a[j.status] = (a[j.status] || 0) + 1), a), {}),
    subscribers: { total: subs.length, byStatus, perList, recent: subs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50) },
    lists: (await all(m, "list:")).map(({ key, ...l }) => l),
    sequences: (await all(m, "seq:")).map(({ key, ...s }) => ({ id: s.id, name: s.name, steps: s.steps.map((x) => ({ delayHours: x.delayHours, subject: x.subject })) })),
    customers: (await req.list({ prefix: "jobs:" })).blobs.length,
    inbox: (await crm.listAll(getStore("crm"), "conv:", 500)).map(({ _key, key, ...c }) => c)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 200),
    contacts: (await crm.contacts({ requests: req, mail: m, crm: getStore("crm"), access: getStore("seo-access") })).slice(0, 1000),
    leads: (await crm.listAll(getStore("crm"), "lead:", 2000)).map(({ _key, ...l }) => l)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
    partners: await partners.list(getStore("partners")), partnerPct: Number(process.env.PARTNER_COMMISSION_PCT) || null,
    abm: { accounts: await abm.list(getStore("abm")), stages: abm.STAGES,
           segments: Object.fromEntries(Object.entries(abm.SEGMENTS).map(([k, v]) => [k, { label: v.label, opener: v.opener }])) },
    leadStages: crm.STAGES,
    runs: await engineRuns(),
    stats: await analytics.report(getStore("analytics")),
    health: await getStore("health").get("health:last", { type: "json" }),
    orders: (await crm.listAll(getStore("orders"), "order:", 1000)).map(({ _key, key, ...o }) => ({ ...o, sid: undefined, ref: String(o.sid || "").slice(-10) }))
      .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt))),
    social: { posts: social.attachStats(await social.list(getStore("social")), await analytics.report(getStore("analytics"))), platforms: social.PLATFORMS, limits: social.LIMITS, auto: social.AUTO },
    agentlab: agentlab.catalog(),
    xqueue: { auth: await xq.authStatus(getStore("social"), process.env), auths: Object.fromEntries(await Promise.all(Object.keys(xq.PLAT).map(async (k) => [k, await xq.authStatus(getStore("social"), process.env, k)]))), status: await getStore("social").get("xq-status", { type: "json" }), posts: (await xq.list(getStore("social"))).slice(0, 160).map(({ id, platform, label, text, mediaUrl, at, status, error, url, tries }) => ({ id, platform, label, text, mediaUrl, at, status, error, url, tries })) },
    stepLabels: T.LABELS,
  };
}

async function act(b) {
  const req = getStore("clip-requests"), box = getStore("mail-outbox"), m = getStore("mail");
  const job = async (id) => (/^[a-z0-9]{8,40}$/.test(String(id)) ? req.get(`req:${id}`, { type: "json" }) : null);
  switch (b.action) {
    case "requeue": {
      const r = await job(b.id); if (!r) return { error: "no such job" };
      r.cbk = D.newCallbackKey(); r.status = "processing"; T.step(r, "requeued", "by owner");
      await req.setJSON(`req:${r.id}`, r); await req.delete(`running:${r.id}`);
      await req.setJSON(`${D.needsOwnerMachine(r.url) ? "macqueue" : "queue"}:${r.id}`, { jid: r.id, url: r.url, clips: r.reserved || 1, cbk: r.cbk, at: new Date().toISOString() });   // YouTube -> the Mac
      return { ok: true };
    }
    case "cancel": {
      const r = await job(b.id); if (!r) return { error: "no such job" };
      await req.delete(`queue:${r.id}`); await req.delete(`macqueue:${r.id}`); await req.delete(`running:${r.id}`);
      if (r.slots && r.reserved) await D.refund(getStore("clip-quota"), r.slots);
      Object.assign(r, { status: "failed", reserved: 0 }); T.step(r, "cancelled", "allowance refunded");
      await req.setJSON(`req:${r.id}`, r); return { ok: true };
    }
    case "deliver": {                                       // hand-made clips (e.g. YouTube jobs made on the Mac)
      const r = await job(b.id); if (!r) return { error: "no such job" };
      let link; try { link = new URL(String(b.link || "")); } catch { return { error: "Paste a full https link to the clips" }; }
      if (link.protocol !== "https:") return { error: "Paste a full https link to the clips" };
      Object.assign(r, { status: "delivered", download: link.toString(), delivered: Number(b.clips) || r.reserved || 0, deliveredAt: new Date().toISOString() });
      T.step(r, "delivered", "by owner"); await req.delete(`queue:${r.id}`); await req.setJSON(`req:${r.id}`, r);
      const site = process.env.SITE_URL || "https://takekash.netlify.app";
      await mail.send(process.env, { to: r.email, subject: "Your TakeKash clips are ready", html: `<p>Your clips are ready:</p><p><a href="${escH(link.toString())}"><b>Download your clips →</b></a></p><p>You can also see every job at <a href="${site}/portal">My clips</a>. Reply to this email with any questions.</p><p>— TakeKash</p>` });
      T.step(r, "delivery_email"); await req.setJSON(`req:${r.id}`, r);
      return { ok: true };
    }
    case "note": {
      const r = await job(b.id); if (!r) return { error: "no such job" };
      await req.setJSON(`req:${r.id}`, T.step(r, "note", String(b.text || "").slice(0, 300))); return { ok: true };
    }
    case "dropMail": {   // a failed email that can't be fixed by retrying (e.g. queued without a recipient)
      if (!(await box.get(`failed:${b.id}`, { type: "json" }))) return { error: "no such email" };
      await box.delete(`failed:${b.id}`); return { ok: true };
    }
    case "retryMail": {
      const f = await box.get(`failed:${b.id}`, { type: "json" }); if (!f) return { error: "no such email" };
      await box.delete(`failed:${b.id}`); await box.setJSON(`msg:${b.id}`, { ...f, tries: 0 }); return { ok: true };
    }
    case "xqAdd": return { ok: true, post: await xq.add(getStore("social"), b) };
    case "xqEdit": return { ok: true, post: await xq.edit(getStore("social"), b.id, b) };
    case "callBrief": return { ok: true, ...(await agentlab.callBrief(b)) };
    case "upsertList": return { ok: true, list: await lists.upsertList(m, b.list) };
    case "upsertSequence": return { ok: true, sequence: await lists.upsertSequence(m, b.sequence) };
    case "broadcast": {
      if (!b.list || !b.subject || !b.html) return { error: "list, subject and html required" };
      return { ok: true, ...(await lists.broadcast(m, process.env, b.list, b.subject, b.html)) };
    }
    case "reply": {
      const c = await crm.getConv(getStore("crm"), b.id); if (!c) return { error: "no such conversation" };
      await crm.addMessage(getStore("crm"), c, "owner", b.text);
      const link = `${process.env.SITE_URL || "https://takekash.netlify.app"}/contact?c=${c.id}&k=${encodeURIComponent(c.key)}`;
      await mail.send(process.env, { to: c.email, subject: "TakeKash replied to your message",
        html: `<p>${esc(String(b.text)).replace(/\n/g, "<br>")}</p><p style="color:#666">— TakeKash</p><p><a href="${link}">Reply in the chat →</a> or just reply to this email.</p>` });
      return { ok: true };
    }
    case "closeChat": case "reopenChat": {
      const s = getStore("crm"), c = await crm.getConv(s, b.id); if (!c) return { error: "no such conversation" };
      c.status = b.action === "closeChat" ? "closed" : "open"; c.unread = 0; await s.setJSON(`conv:${c.id}`, c); return { ok: true };
    }
    case "saveContact": return { ok: true, contact: await crm.saveContact(getStore("crm"), b.email, b) };
    case "statsNow": return { ok: true, result: await analytics.snapshot(getStore("analytics")) };
    case "importLeads": return { ok: true, ...(await crm.importLeads(getStore("crm"), b.leads, b.source || "import")) };
    case "partnerCsv": return { ok: true, csv: partners.owedCsv(await partners.list(getStore("partners"))) };
    case "partnerSettle": return { ok: true, partner: await partners.settle(getStore("partners"), b.code, b.id) };
    case "abmUpsert": return { ok: true, account: await abm.upsert(getStore("abm"), b.account || {}) };
    case "leadStage": return { ok: true, lead: await crm.setLeadStage(getStore("crm"), b.email, b.stage) };
    case "savePost": return { ok: true, ...(await social.upsert(getStore("social"), b.post || {})) };
    case "postStatus": return { ok: true, post: await social.setStatus(getStore("social"), b.id, b.status, b.postedUrls) };
    default: return { error: "unknown action" };
  }
}

export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const env = process.env, url = new URL(req.url);
  await lists.ensureDefaults(getStore("mail"));

  if (url.pathname.endsWith("/signin")) {
    if (req.method !== "POST") return json(405, { error: "Method not allowed" });
    let email; try { email = access.normEmail((await req.json()).email); } catch { return json(400, { error: "Invalid request" }); }
    const SAME = { ok: true, message: "If that's the owner email, a sign-in link is on its way." };
    if (!access.isOwner(email, env)) return json(200, SAME);
    const rl = getStore("portal"), k = `rl-admin`, now = Date.now(), v = (await rl.get(k, { type: "json" })) || { start: now, n: 0 };
    if (now - v.start > 3600e3) { v.start = now; v.n = 0; }
    if (v.n >= 5) return json(200, SAME);
    v.n += 1; await rl.setJSON(k, v);
    const link = `${env.SITE_URL || "https://takekash.netlify.app"}/admin/hub?t=${encodeURIComponent(access.signToken(email, env))}`;
    await mail.send(env, { to: email, subject: "TakeKash Admin Hub sign-in", html: `<p><a href="${link}"><b>Open the Admin Hub →</b></a></p><p>Works for 30 days on this device. Didn't ask? Ignore this email.</p>` });
    return json(200, SAME);
  }

  const auth = req.headers.get("authorization") || "";
  const email = auth.startsWith("Bearer ") ? access.verifyToken(auth.slice(7), env) : null;
  if (!email || !access.isOwner(email, env)) return json(401, { error: "Owner only. Sign in first." });
  if (req.method === "GET") return json(200, await overview());
  if (req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json(400, { error: "Invalid request" }); }
    try { const r = await act(b); return json(r.error ? 400 : 200, r); } catch (e) { return json(400, { error: String(e.message || e) }); }
  }
  return json(405, { error: "Method not allowed" });
};

export const config = { path: ["/api/admin-hub", "/api/admin-hub/signin"] };
