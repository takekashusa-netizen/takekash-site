// TakeKash hand-off board: every step of the business has ONE owner at a time (site, mac, claude, or you), so nothing waits
// on the owner unless it truly needs them, and any new Claude session can resume from a generated brief.
// Store "handoff": ho:<id> = one task, ho-status = last sweep, ho-log = capped ledger of what changed.
// Rules (each one exists because work used to stall silently):
//  - A task is claimed with a lease. If the worker disappears, the lease expires and the task goes back to open.
//  - A task that fails MAX_TRIES times, or sits past its due time with a non-human owner, moves to "you" with the reason.
//  - Sweep tasks (made by the probes) close themselves when the condition clears. Nobody has to tick them off.
//  - The owner is emailed only about tasks that need them, once per task, in one message.
//  - No secrets are ever stored: tasks carry names of variables, never values.
const crypto = require("crypto");

const OWNERS = { site: "The site (runs by itself)", mac: "Your Mac (automatic jobs)", claude: "Claude (next session)", agent: "Helper agent (a local AI agent, research and drafts only)", you: "You" };
const CLEARED = "condition cleared by itself", MAX_TRIES = 3, LEASE_MS = 30 * 60e3, OVERDUE_ESCALATE_MS = 6 * 3600e3, LOG_MAX = 200, KEEP_DONE_MS = 7 * 86400e3;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);
const rid = () => crypto.randomBytes(5).toString("hex");
const keyOf = (id) => `ho:${id}`;

async function list(store) {
  const out = [];
  for (const { key } of (await store.list({ prefix: "ho:" })).blobs) { const v = await store.get(key, { type: "json" }); if (v) out.push(v); }
  return out.sort((a, b) => (a.priority - b.priority) || String(a.due || a.created).localeCompare(String(b.due || b.created)));
}
async function log(store, now, msg) {
  const l = (await store.get("ho-log", { type: "json" })) || [];
  l.unshift({ at: now.toISOString(), msg: clean(msg, 240) }); await store.setJSON("ho-log", l.slice(0, LOG_MAX));
}
const trail = (t, now, msg) => { t.history = [{ at: now.toISOString(), msg: clean(msg, 200) }, ...(t.history || [])].slice(0, 20); t.updated = now.toISOString(); };

// Create a task. A task with a dedupe key that is already open is never doubled up.
async function add(store, raw, { now = new Date(), source = "manual" } = {}) {
  const title = clean(raw.title, 140); if (!title) throw new Error("A task needs a title");
  const owner = OWNERS[raw.owner] ? raw.owner : "claude";
  const key = clean(raw.key, 80);
  if (key) {
    const hit = (await list(store)).find((t) => t.key === key && t.status !== "done" && t.status !== "cancelled");
    if (hit) return { ...hit, existed: true };
  }
  const t = { id: rid(), key, title, detail: clean(raw.detail, 1200), owner, status: "open", priority: [1, 2, 3].includes(+raw.priority) ? +raw.priority : 2,
    cmd: clean(raw.cmd, 4000), url: /^https:\/\//.test(raw.url || "") ? clean(raw.url, 400) : "", due: raw.due && !Number.isNaN(Date.parse(raw.due)) ? new Date(raw.due).toISOString() : "",
    tries: 0, source, created: now.toISOString(), updated: now.toISOString(), history: [] };
  trail(t, now, `created for ${owner}`);
  await store.setJSON(keyOf(t.id), t); await log(store, now, `+ ${owner}: ${title}`); return t;
}
async function get(store, id) { return store.get(keyOf(clean(id, 20).replace(/[^a-f0-9]/g, "")), { type: "json" }); }
async function save(store, t) { await store.setJSON(keyOf(t.id), t); return t; }

// A worker takes a task. Only one worker can hold it at a time; the lease expires on its own.
async function claim(store, id, who, { now = new Date() } = {}) {
  const t = await get(store, id); if (!t) throw new Error("No such task");
  if (t.status === "claimed" && Date.parse(t.lease) > now.getTime() && t.claimedBy !== who) throw new Error(`Already being worked by ${t.claimedBy}`);
  if (t.status === "done" || t.status === "cancelled") throw new Error(`Task is ${t.status}`);
  Object.assign(t, { status: "claimed", claimedBy: clean(who, 40) || "worker", lease: new Date(now.getTime() + LEASE_MS).toISOString() });
  trail(t, now, `claimed by ${t.claimedBy}`); return save(store, t);
}
// A helper agent asks for its next job: the most urgent open task in its lane (or one whose lease ran out). Never takes the owner's tasks.
async function next(store, owner, who, { now = new Date() } = {}) {
  if (!OWNERS[owner] || owner === "you") throw new Error("Unknown lane");
  const ready = (await list(store)).filter((t) => t.owner === owner && (t.status === "open" || (t.status === "claimed" && Date.parse(t.lease) <= now.getTime())))
    .sort((a, b) => a.priority - b.priority || (a.due || "9").localeCompare(b.due || "9") || a.created.localeCompare(b.created));
  return ready.length ? claim(store, ready[0].id, who, { now }) : null;
}
// What an outside agent is allowed to see of a task: never the shell command meant for the owner's own machine.
function forWorker(t) { if (!t) return t; const { cmd, ...rest } = t; return rest; }
async function complete(store, id, note = "", { now = new Date() } = {}) {
  const t = await get(store, id); if (!t) throw new Error("No such task");
  Object.assign(t, { status: "done", doneAt: now.toISOString(), lease: "", claimedBy: "" }); trail(t, now, `done${note ? ": " + clean(note, 160) : ""}`);
  if (note !== CLEARED && /^st:/.test(t.key || "")) { const d = (await store.get("ho-standing-done", { type: "json" })) || []; if (!d.includes(t.key)) await store.setJSON("ho-standing-done", [...d, t.key].slice(-60)); }
  await log(store, now, `✓ ${t.title}`); return save(store, t);
}
// A worker could not finish. After MAX_TRIES the task moves to the owner with the real reason.
async function fail(store, id, reason, { now = new Date() } = {}) {
  const t = await get(store, id); if (!t) throw new Error("No such task");
  t.tries = (t.tries || 0) + 1; t.lastError = clean(reason, 300); t.lease = ""; t.claimedBy = "";
  if (t.tries >= MAX_TRIES && t.owner !== "you") { t.status = "open"; t.detail = `${t.detail}\n\nAutomation tried ${t.tries} times and stopped. Last error: ${t.lastError}`.trim().slice(0, 1200); t.owner = "you"; t.notified = false; trail(t, now, `handed to you after ${t.tries} tries: ${t.lastError}`); await log(store, now, `→ you: ${t.title}`); }
  else { t.status = "open"; trail(t, now, `try ${t.tries} failed: ${t.lastError}`); }
  return save(store, t);
}
async function snooze(store, id, hours, { now = new Date() } = {}) {
  const t = await get(store, id); if (!t) throw new Error("No such task");
  t.status = "snoozed"; t.until = new Date(now.getTime() + Math.min(Math.max(+hours || 24, 1), 24 * 14) * 3600e3).toISOString(); trail(t, now, `snoozed until ${t.until}`); return save(store, t);
}
async function reassign(store, id, owner, { now = new Date() } = {}) {
  const t = await get(store, id); if (!t) throw new Error("No such task"); if (!OWNERS[owner]) throw new Error("Unknown owner");
  t.owner = owner; t.status = "open"; t.notified = owner !== "you"; t.tries = 0; trail(t, now, `reassigned to ${owner}`); return save(store, t);
}

// Housekeeping that needs no worker: expired leases reopen, snoozes wake, stale machine-owned tasks go to you, old done tasks are cleared.
async function tidy(store, { now = new Date() } = {}) {
  const n = now.getTime(), out = { reopened: 0, woke: 0, escalated: 0, cleared: 0 };
  for (const t of await list(store)) {
    let dirty = false;
    if (t.status === "claimed" && Date.parse(t.lease) <= n) { t.status = "open"; t.claimedBy = ""; t.lease = ""; trail(t, now, "lease expired, back in the pool"); out.reopened++; dirty = true; }
    if (t.status === "snoozed" && Date.parse(t.until) <= n) { t.status = "open"; trail(t, now, "snooze over"); out.woke++; dirty = true; }
    if (t.status === "open" && t.owner !== "you" && t.due && n - Date.parse(t.due) > OVERDUE_ESCALATE_MS) {
      t.owner = "you"; t.notified = false; t.detail = `${t.detail}\n\nNobody picked this up within 6 hours of its due time.`.trim().slice(0, 1200); trail(t, now, "overdue, handed to you"); await log(store, now, `→ you (overdue): ${t.title}`); out.escalated++; dirty = true;
    }
    if (t.status === "done" && Date.parse(t.doneAt || t.updated) < n - KEEP_DONE_MS) { await store.delete(keyOf(t.id)); out.cleared++; continue; }
    if (dirty) await save(store, t);
  }
  return out;
}

// Probes look at the real state of the business and report what is wrong. A finding becomes a task; when it stops being reported the task closes itself.
// Each probe returns [{key, title, detail, owner, priority, cmd, url, due}]. They never throw: a broken probe is itself a finding.
function probes({ store, social, xq, env, f = fetch, now = new Date(), standing = [], buying = async () => [] }) {
  const HOUR = 3600e3;
  return {
    async logins() {
      const out = [];
      for (const [pl, name] of Object.entries(xq.PLAT)) {
        const a = await xq.authStatus(social, env, pl);
        if (!a.connected) out.push({ key: `login:${pl}`, title: `Connect ${name} to the post queue`, detail: `${name} posts cannot go out until it is connected once. Sign in on the Post page, then press the queue link.`, owner: "you", priority: 1, url: `${env.SITE_URL || "https://takekash.com"}/post` });
      }
      return out;
    },
    // Posts that failed for the same reason on the same network are one task, not one each: one fix clears them all.
    async queueFailures() {
      const groups = new Map(), posts = await xq.list(social);
      for (const p of posts.filter((x) => ["failed", "unknown", "invalid"].includes(x.status))) {
        const pl = p.platform || "x", why = clean(p.error || "unknown", 200), same = why.toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/[\d"'#]+/g, "").replace(/\s+/g, " ").slice(0, 80), k = `${pl}:${p.status}:${crypto.createHash("sha1").update(same).digest("hex").slice(0, 8)}`;
        const g = groups.get(k) || { pl, status: p.status, why, n: 0, first: p, url: "" }; g.n++; g.url ||= p.url || ""; groups.set(k, g);
      }
      return [...groups].map(([k, g]) => { const auth = /not connected|token|expired|login|permission|OAuth/i.test(g.why), name = xq.PLAT[g.pl] || g.pl;
        return { key: `post:${k}`, title: g.n > 1 ? `${g.n} ${name} posts ${g.status}` : `${name} post ${g.status}: ${clean(g.first.label || g.first.text, 50)}`, detail: `Reason: ${g.why}. ${g.status === "unknown" ? "They may or may not have gone out, so they were not retried. Check the account before re-queuing." : ""}`.trim(), owner: auth || g.status === "unknown" ? "you" : "claude", priority: 2, url: g.url }; });
    },
    // The Mac uploads each clip about 28 h ahead. If a video that posts within 6 h still is not up, the Mac job is stuck.
    async clipsStaged() {
      const out = [], soon = (await xq.list(social)).filter((p) => p.status === "scheduled" && p.mediaUrl && Date.parse(p.at) - now.getTime() < 6 * HOUR && Date.parse(p.at) - now.getTime() > -HOUR);
      const seen = new Set();
      for (const p of soon) {
        if (seen.has(p.mediaUrl)) continue; seen.add(p.mediaUrl);
        let up = false; try { const r = await f(p.mediaUrl, { method: "HEAD", signal: AbortSignal.timeout(8000) }); up = r.ok; } catch { up = false; }
        if (!up) out.push({ key: `clip:${p.mediaUrl.split("/").pop()}`, title: `Clip not uploaded yet: ${p.mediaUrl.split("/").pop()}`, detail: `It posts ${p.at}. The hourly Mac uploader should have sent it. Run it by hand, or check ~/autoclip-pipeline/logs/clip_stage.log.`, owner: "mac", priority: 1, cmd: "bash ~/autoclip-pipeline/clip_stage.sh", due: new Date(Date.parse(p.at) - HOUR).toISOString() });
      }
      return out;
    },
    // Fewer than 48 hours of posts left means the queue will run dry.
    async runway() {
      const left = (await xq.list(social)).filter((p) => p.status === "scheduled").map((p) => Date.parse(p.at)).filter((t) => t > now.getTime());
      const last = left.length ? Math.max(...left) : 0;
      return last - now.getTime() < 48 * HOUR ? [{ key: "runway", title: "Post queue has under 48 hours left", detail: left.length ? `The last scheduled post goes out ${new Date(last).toISOString()}. Load the next batch so the channels never go quiet.` : "Nothing is scheduled. Load the next batch.", owner: "claude", priority: 2 }] : [];
    },
    // A network on hold (missing permission, expired login, no credits): posts wait, the owner has the one fix.
    async holds() {
      return Object.entries(await xq.loadHolds(social)).map(([pl, h]) => ({ key: `hold:${pl}`, title: `${xq.PLAT[pl]} posting is on hold`, detail: `${h.fix}\nReason: ${h.reason}`, owner: "you", priority: 1, url: `${env.SITE_URL || "https://takekash.com"}/post` }));
    },
    // A Kash Bot that is quiet or stuck: its alternate route takes over, and the task stays open until it is back.
    async bots() { return require("./crew-roster.cjs").gaps(await require("./kashbots.cjs").list(store, { now }), { now: now.getTime() }); },
    // Standing tasks kept in content/handoff-standing.json: they stay open until the line is removed from that file.
    // One you tick off stays off.
    async standing() { const done = (await store.get("ho-standing-done", { type: "json" })) || []; return standing.filter((x) => x && x.key && x.title && !done.includes(x.key)); },
    // The daily buy-button test (lib/buy-check.cjs). Money first: these are always priority 1.
    async buying() { return buying(); },
    // Variables only the owner can set. Names only: values are never read.
    async variables() {
      const need = ["ANTHROPIC_API_KEY", "GITHUB_DISPATCH_TOKEN"].filter((k) => !env[k]);
      return need.length ? [{ key: "vars", title: `Add ${need.length} missing Railway variable${need.length > 1 ? "s" : ""}`, detail: `Missing: ${need.join(", ")}. Enter them in the Railway dashboard (site service, Variables). Never paste them in chat.`, owner: "you", priority: 3, url: "https://railway.com/dashboard" }] : [];
    },
  };
}

// Run every probe, turn findings into tasks, close sweep tasks that no longer apply, tidy, and email the owner about what needs them.
async function sweep(store, ctx, { now = new Date(), notify = async () => {} } = {}) {
  const found = new Map(), broken = [];
  for (const [name, run] of Object.entries(probes({ ...ctx, store, now }))) {
    try { for (const x of await run()) found.set(x.key, x); } catch (e) { broken.push(name); found.set(`probe:${name}`, { key: `probe:${name}`, title: `Health probe "${name}" is broken`, detail: String(e.message || e).slice(0, 300), owner: "claude", priority: 2 }); }
  }
  let made = 0, closed = 0;
  for (const x of found.values()) { const t = await add(store, x, { now, source: "sweep" }); if (!t.existed) made++; }
  for (const t of await list(store)) {
    if (t.source === "sweep" && t.key && !found.has(t.key) && ["open", "claimed", "snoozed"].includes(t.status)) { await complete(store, t.id, CLEARED, { now }); closed++; }
  }
  const tidied = await tidy(store, { now });
  // One email, only for tasks that need the owner and have not been mentioned yet.
  const fresh = (await list(store)).filter((t) => t.owner === "you" && t.status === "open" && !t.notified);
  if (fresh.length) {
    const body = fresh.map((t) => `• ${t.title}\n  ${t.detail.split("\n")[0]}${t.url ? "\n  " + t.url : ""}${t.cmd ? "\n  Paste in Terminal: " + t.cmd : ""}`).join("\n\n");
    try { await notify(`${fresh.length} thing${fresh.length > 1 ? "s need" : " needs"} you`, `${body}\n\nEverything else is being handled. Full board: ${ctx.env.SITE_URL || "https://takekash.com"}/admin/hub (Hand-off tab).`); for (const t of fresh) { t.notified = true; await save(store, t); } } catch { /* retried next sweep */ }
  }
  const all = await list(store), open = all.filter((t) => ["open", "claimed"].includes(t.status));
  const status = { at: now.toISOString(), made, closed, ...tidied, broken, open: open.length, needYou: open.filter((t) => t.owner === "you").length };
  await store.setJSON("ho-status", status); return status;
}

// A short brief any new Claude session can read first, so nothing has to be re-explained.
function brief(tasks, status, flows, rules, log = [], bots = []) {
  const by = (o) => tasks.filter((t) => t.owner === o && ["open", "claimed", "snoozed"].includes(t.status));
  const line = (t) => `- [P${t.priority}] ${t.title}${t.status === "claimed" ? ` (being worked by ${t.claimedBy})` : ""}${t.due ? ` · due ${t.due.slice(0, 16)}Z` : ""}\n  ${t.detail.split("\n")[0]}${t.cmd ? `\n  command: ${t.cmd}` : ""}${t.url ? `\n  link: ${t.url}` : ""}`;
  const sec = (o) => `## ${OWNERS[o]} (${by(o).length})\n${by(o).map(line).join("\n") || "- nothing waiting"}`;
  return [`# TakeKash hand-off brief`, `Built ${status?.at || "just now"}. ${status ? `${status.open} open, ${status.needYou} need the owner.` : ""}`,
    `## Standing rules (always apply)`, ...rules.map((r) => `- ${r}`),
    `## The pipeline and who owns each step`, ...flows.map((s) => `- ${s.step}: ${OWNERS[s.owner]}. ${s.how}`),
    `## Kash Bots (who is working, on what)`, ...require("./kashbots.cjs").briefLines(bots),
    sec("claude"), sec("mac"), sec("agent"), sec("site"), sec("you"),
    `## Last changes`, ...(log.slice(0, 12).map((l) => `- ${l.at.slice(0, 16)}Z ${l.msg}`)),
    `## How to work`, `1. Take a task with POST /api/handoff {action:"claim", id, who}. 2. Do it. 3. {action:"complete", id, note} or {action:"fail", id, reason}. Failing 3 times hands it to the owner automatically.`,
    `4. Never ask the owner for something listed under "You" unless it blocks the task you are on; move to the next task.`].join("\n\n");
}

module.exports = { OWNERS, MAX_TRIES, list, add, get, claim, next, forWorker, complete, fail, snooze, reassign, tidy, probes, sweep, brief };
