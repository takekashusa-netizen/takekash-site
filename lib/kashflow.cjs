// KashFlow: TakeKash's own workflow engine (replaces Zapier). A flow is a trigger plus a list of steps; each step is one action.
// Everything runs inside takekash.com and reports to the Kash Bots, so the owner sees who ran what in the Admin Hub.
// Triggers: { type: "schedule", everyMin: 15 } or { type: "manual" } (webhook calls and "run now" use manual).
// Actions: mail, post, github_file, llm, http, set, report. Outside calls only go to takekash.com (and its subdomains)
// plus hosts the owner lists in KASHFLOW_HOSTS (own git server, own mail relay, own local model).
// Stores (all in the "kashflow" blob store): flows -> [flow], run:<flowId> -> last 20 runs.
const crypto = require("crypto");
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);
const MAX_FLOWS = 50, KEEP_RUNS = 20, MAX_STEPS = 12;
const ACTION_NAMES = ["mail", "post", "github_file", "llm", "http", "set", "report"];

function tpl(v, scope) {
  if (typeof v === "string") return v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => { const r = p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), scope); return r == null ? "" : typeof r === "object" ? JSON.stringify(r) : String(r); });
  if (Array.isArray(v)) return v.map((x) => tpl(x, scope));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tpl(x, scope)]));
  return v;
}

function hostOk(url, env) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname) && env.KASHFLOW_HOSTS?.includes(u.hostname))) return false;
  const allowed = ["takekash.com", ...String(env.KASHFLOW_HOSTS || "").split(",").map((s) => s.trim()).filter(Boolean)];
  return allowed.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
}

function normalize(input, prev = {}) {
  const id = input.id && /^[a-z0-9-]{3,40}$/.test(input.id) ? input.id : prev.id || crypto.randomBytes(6).toString("hex");
  const steps = (input.steps || prev.steps || []).slice(0, MAX_STEPS).map((s) => {
    if (!ACTION_NAMES.includes(s.action)) throw new Error(`Unknown action: ${s.action}`);
    return { action: s.action, as: clean(s.as, 30) || undefined, args: s.args && typeof s.args === "object" ? s.args : {} };
  });
  if (!steps.length) throw new Error("A flow needs at least one step");
  const t = input.trigger || prev.trigger || { type: "manual" };
  const trigger = t.type === "schedule" ? { type: "schedule", everyMin: Math.min(1440, Math.max(5, Math.round(Number(t.everyMin) || 60))) } : { type: "manual" };
  return { id, name: clean(input.name ?? prev.name, 80) || id, owner: clean(input.owner ?? prev.owner, 40) || "Workflow Runner", enabled: input.enabled ?? prev.enabled ?? true, trigger, steps };
}

async function listFlows(store) { return (await store.get("flows", { type: "json" })) || []; }
async function saveFlow(store, input) {
  const flows = await listFlows(store), i = flows.findIndex((f) => f.id === input.id), flow = normalize(input, i >= 0 ? flows[i] : {});
  if (i >= 0) flows[i] = flow; else { if (flows.length >= MAX_FLOWS) throw new Error("Too many flows"); flows.push(flow); }
  await store.setJSON("flows", flows); return flow;
}
async function removeFlow(store, id) { await store.setJSON("flows", (await listFlows(store)).filter((f) => f.id !== id)); }
async function runsOf(store, id) { return (await store.get("run:" + id, { type: "json" })) || []; }

// ---- actions: each gets (args already templated, ctx) and returns an object that later steps read as {{name.field}}
const ACTIONS = {
  async mail(a, { env, mail }) { await mail.send(env, { to: a.to, subject: clean(a.subject, 200), html: String(a.html || a.text || "") }); return { sent: true, to: a.to }; },
  async post(a, { social, stores, now }) {
    const platforms = [].concat(a.platforms || []);
    const { post } = await social.upsert(stores.social, { platforms, caption: a.caption, title: a.title, mediaUrl: a.mediaUrl, account: a.account, scheduledAt: a.at || new Date(now.getTime() + 600e3).toISOString(), schedule: true, contentId: a.contentId }, now);
    return { postId: post.id, status: post.status };
  },
  // Works with GitHub or a self-hosted Forgejo/Gitea: GIT_API is the API base (default GitHub), GIT_TOKEN the token (kept only in the server's variables).
  async github_file(a, { env, f }) {
    const base = (env.GIT_API || "https://api.github.com").replace(/\/$/, ""); if (!hostOk(base, env) && !/^https:\/\/api\.github\.com$/.test(base)) throw new Error("Git server is not on the allowed list");
    if (!env.GIT_TOKEN) throw new Error("No GIT_TOKEN set");
    const repo = clean(a.repo, 120), path = clean(a.path, 300).replace(/^\/+/, ""); if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !path || path.includes("..")) throw new Error("Bad repo or path");
    const url = `${base}/repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, hdr = { Authorization: `token ${env.GIT_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" };
    const cur = await f(url + (a.branch ? `?ref=${encodeURIComponent(a.branch)}` : ""), { headers: hdr }); let sha;
    if (cur.ok) sha = (await cur.json()).sha;
    const r = await f(url, { method: sha ? "PUT" : "POST", headers: hdr, body: JSON.stringify({ message: clean(a.message, 200) || "Update from KashFlow", content: Buffer.from(String(a.content ?? "")).toString("base64"), branch: a.branch || undefined, sha }) });
    if (!r.ok) throw new Error(`git ${r.status}`); return { path, updated: !!sha };
  },
  // Local model (Ollama API). LOCAL_LLM_URL is the owner's own machine; nothing goes to an outside AI company.
  async llm(a, { env, f }) {
    if (!env.LOCAL_LLM_URL) throw new Error("No local model set (LOCAL_LLM_URL)");
    if (!hostOk(env.LOCAL_LLM_URL, env)) throw new Error("Local model host is not on the allowed list (KASHFLOW_HOSTS)");
    const r = await f(env.LOCAL_LLM_URL.replace(/\/$/, "") + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: env.LOCAL_LLM_MODEL || "qwen2.5-coder:7b", prompt: String(a.prompt || ""), stream: false }), signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`local model ${r.status}`); return { text: String((await r.json()).response || "").trim() };
  },
  async http(a, { env, f }) {
    if (!hostOk(a.url, env)) throw new Error("That address is not on the allowed list");
    const r = await f(a.url, { method: a.method || "GET", headers: a.headers || undefined, body: a.body ? (typeof a.body === "string" ? a.body : JSON.stringify(a.body)) : undefined, signal: AbortSignal.timeout(30000) });
    const text = await r.text(); if (!r.ok) throw new Error(`http ${r.status}`); let json; try { json = JSON.parse(text); } catch {}
    return { status: r.status, text: text.slice(0, 4000), json };
  },
  async set(a) { return { ...a }; },
  async report(a, { kashbots, stores, now }) { await kashbots.report(stores.handoff, { who: a.who, job: a.job, status: a.status || "idle", doing: a.doing, step: a.step }, { now }); return { reported: true }; },
};

async function run(stores, flow, input, ctx) {
  const now = ctx.now || new Date(), scope = { input: input || {} }, log = []; let ok = true, error = "";
  const c = { ...ctx, stores, now, f: ctx.f || fetch };
  for (const [i, s] of flow.steps.entries()) {
    const name = s.as || `s${i + 1}`;
    try { scope[name] = await ACTIONS[s.action](tpl(s.args, scope), c); log.push({ step: name, action: s.action, ok: true }); }
    catch (e) { ok = false; error = `${s.action}: ${e.message}`; log.push({ step: name, action: s.action, ok: false, error: e.message }); break; }
  }
  const rec = { at: now.toISOString(), ok, error, steps: log };
  const runs = [rec, ...(await runsOf(stores.kashflow, flow.id))].slice(0, KEEP_RUNS); await stores.kashflow.setJSON("run:" + flow.id, runs);
  try { await ctx.kashbots.report(stores.handoff, { who: flow.owner, everyMin: flow.trigger.type === "schedule" ? flow.trigger.everyMin : undefined, job: `Runs the "${flow.name}" workflow.`, status: ok ? "idle" : "blocked", doing: ok ? `Ran "${flow.name}" (${log.length} step${log.length === 1 ? "" : "s"})` : `"${flow.name}" failed`, step: ok ? "" : error }, { now }); } catch {}
  return rec;
}

async function due(stores, now = new Date()) {
  const out = [];
  for (const fl of await listFlows(stores.kashflow)) {
    if (!fl.enabled || fl.trigger.type !== "schedule") continue;
    const last = (await runsOf(stores.kashflow, fl.id))[0];
    if (!last || now - Date.parse(last.at) >= fl.trigger.everyMin * 60e3 - 30e3) out.push(fl);
  }
  return out;
}
async function tick(stores, ctx) { const now = ctx.now || new Date(), res = []; for (const fl of await due(stores, now)) res.push({ id: fl.id, ...(await run(stores, fl, {}, { ...ctx, now })) }); return res; }

module.exports = { tpl, hostOk, normalize, listFlows, saveFlow, removeFlow, runsOf, run, due, tick, ACTION_NAMES };
