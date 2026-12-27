// Kash Bots: every helper (a machine, an agent, a Claude session) is named for its job (the job title) and has a brief description of what it does. It reports what it is doing as it goes.
// who = the job title shown as its name; job = the brief description shown when you click it in the Admin Hub.
// The owner sees who is online, what each one is doing right now, and its last steps, without opening a terminal.
const ONLINE_MS = 20 * 60e3, KEEP = 15, MAX = 40;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const slug = (s) => clean(s, 40).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const STATES = ["working", "idle", "blocked", "done"];

async function report(store, raw, { now = new Date() } = {}) {
  const who = clean(raw.who, 40), id = slug(who);
  if (!id) throw new Error("Say who is reporting");
  const old = (await store.get("bd-" + id, { type: "json" })) || {};
  const every = Math.min(10080, Math.max(0, Math.round(Number(raw.everyMin) || 0))) || old.everyMin || 0;
  const b = { who, id, everyMin: every, job: clean(raw.job, 280) || old.job || "", status: STATES.includes(raw.status) ? raw.status : old.status || "working",
    doing: clean(raw.doing, 200) || old.doing || "", at: now.toISOString(), trail: old.trail || [] };
  const step = clean(raw.step, 300);
  if (step) b.trail = [{ at: b.at, msg: step }, ...b.trail].slice(0, KEEP);
  await store.setJSON("bd-" + id, b);
  const idx = (await store.get("bd-index", { type: "json" })) || [];
  if (!idx.includes(id)) { if (idx.length >= MAX) throw new Error("Too many Kash Bots"); await store.setJSON("bd-index", [...idx, id]); }
  return b;
}
async function list(store, { now = new Date() } = {}) {
  const idx = (await store.get("bd-index", { type: "json" })) || [], out = [];
  for (const id of idx) {
    const b = await store.get("bd-" + id, { type: "json" }); if (!b) continue;
    const age = now.getTime() - Date.parse(b.at), window = Math.max(ONLINE_MS, (b.everyMin || 0) * 60e3 * 1.34);
    out.push({ ...b, online: age <= window, minutesAgo: Math.max(0, Math.round(age / 60e3)) });
  }
  return out.sort((a, b) => (b.online - a.online) || a.who.localeCompare(b.who));
}
const briefLines = (bs) => bs.length ? bs.map((b) => `- ${b.who} (${b.job || "no job set"}): ${b.online ? b.status : "offline"}${b.doing ? `, ${b.doing}` : ""}, last seen ${b.minutesAgo} min ago`) : ["- nobody has reported in yet"];
module.exports = { report, list, briefLines, STATES, ONLINE_MS };
