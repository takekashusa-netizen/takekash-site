// Permanent analytics archive: one rollup per day in the "archive" store (day:YYYY-MM-DD), never deleted.
// Each day keeps the site funnel counters and the YouTube view totals, so long-range research needs no live store.
// Rows not yet emailed go to the owner weekly as CSV, giving an off-machine copy in Gmail.
const A = require("./analytics.cjs");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ymd = (t) => new Date(t).toISOString().slice(0, 10);

async function rollup({ funnelStore, analyticsStore }, day) {
  if (!DAY.test(day)) throw new Error("bad day");
  const funnel = (await funnelStore.get(`day:${day}`, { type: "json" })) || {};
  const youtube = {};
  for (const ch of A.CHANNELS) {
    const s = await analyticsStore.get(`snap:${ch.id}:${day}`, { type: "json" });
    if (s && s.videos) youtube[ch.name] = { videos: Object.keys(s.videos).length, views: Object.values(s.videos).reduce((a, v) => a + (Number(v) || 0), 0) };
  }
  return { day, funnel, youtube };
}

// Archive yesterday plus any earlier day the funnel store has that the archive is missing (first run backfills).
async function run({ funnelStore, analyticsStore, archiveStore }, now = Date.now()) {
  const want = new Set([ymd(now - 864e5)]);
  for (const { key } of (await funnelStore.list({ prefix: "day:" })).blobs) { const d = key.slice(4); if (DAY.test(d) && d < ymd(now)) want.add(d); }
  const have = new Set((await archiveStore.list({ prefix: "day:" })).blobs.map((b) => b.key.slice(4)));
  const added = [];
  for (const d of [...want].sort()) {
    if (have.has(d) && d !== ymd(now - 864e5)) continue;           // past days are final; yesterday is rewritten once complete
    const r = await rollup({ funnelStore, analyticsStore }, d);
    if (!Object.keys(r.funnel).length && !Object.keys(r.youtube).length) continue;
    await archiveStore.setJSON(`day:${d}`, { ...r, archivedAt: new Date(now).toISOString() });
    added.push(d);
  }
  return added;
}

async function all(archiveStore, { from = "0000-00-00", to = "9999-99-99" } = {}) {
  const keys = (await archiveStore.list({ prefix: "day:" })).blobs.map((b) => b.key).filter((k) => { const d = k.slice(4); return DAY.test(d) && d >= from && d <= to; }).sort();
  const out = [];
  for (const k of keys) { const r = await archiveStore.get(k, { type: "json" }); if (r) out.push(r); }
  return out;
}

function toCSV(rows) {
  const cols = new Set();
  for (const r of rows) {
    for (const k of Object.keys(r.funnel || {})) cols.add(`funnel.${k}`);
    for (const [n, v] of Object.entries(r.youtube || {})) for (const k of Object.keys(v)) cols.add(`youtube.${n}.${k}`);
  }
  const head = ["day", ...[...cols].sort()];
  const cell = (r, c) => { if (c === "day") return r.day; const [g, ...rest] = c.split("."); if (g === "funnel") return (r.funnel || {})[rest.join(".")] ?? 0; const key = rest.pop(); return ((r.youtube || {})[rest.join(".")] || {})[key] ?? ""; };
  const q = (x) => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x));
  return [head.map(q).join(","), ...rows.map((r) => head.map((c) => q(cell(r, c))).join(","))].join("\n") + "\n";
}

// Rows archived but not yet emailed (by day), and the marker to save once the email is sent.
async function unsent(archiveStore) {
  const last = (await archiveStore.get("meta:lastEmailed", { type: "json" })) || { day: "0000-00-00" };
  const rows = (await all(archiveStore)).filter((r) => r.day > last.day);
  return { rows, mark: rows.length ? rows[rows.length - 1].day : null };
}
// Year over year: totals for [from, to] against the same dates one year earlier, per funnel counter and YouTube channel.
// change is a percentage (null when last year has no data for that metric, e.g. before the archive existed).
const lastYear = (d) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
function sum(rows) {
  const t = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.funnel || {})) t[`funnel.${k}`] = (t[`funnel.${k}`] || 0) + (Number(v) || 0);
    for (const [n, y] of Object.entries(r.youtube || {})) t[`youtube.${n}.views`] = Math.max(t[`youtube.${n}.views`] || 0, Number(y.views) || 0);
  }
  return t;
}
async function yoy(archiveStore, from, to) {
  if (![from, to].every((d) => DAY.test(d))) throw new Error("bad range");
  const cur = await all(archiveStore, { from, to }), prev = await all(archiveStore, { from: lastYear(from), to: lastYear(to) });
  const a = sum(cur), b = sum(prev), metrics = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
    metrics[k] = { thisYear: a[k] || 0, lastYear: b[k] || 0, change: b[k] ? Math.round((100 * ((a[k] || 0) - b[k])) / b[k]) : null };
  return { range: { from, to }, lastYearRange: { from: lastYear(from), to: lastYear(to) }, days: { thisYear: cur.length, lastYear: prev.length }, metrics };
}
module.exports = { rollup, run, all, toCSV, unsent, yoy };
