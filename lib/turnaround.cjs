// Turnaround: minutes from "Request received" to "Delivered" for each delivered clip job, measured from the
// job timeline. Recorded once per delivered job so the owner can set the delivery promise from real numbers.
const minutes = (r) => {
  const ev = Array.isArray(r && r.events) ? r.events : [];
  const req = ev.find((e) => e.s === "requested"), done = ev.find((e) => e.s === "delivered");
  if (!req || !done) return null;
  const m = (Date.parse(done.at) - Date.parse(req.at)) / 60000;
  return Number.isFinite(m) && m >= 0 ? Math.round(m) : null;
};
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
// summary over recorded jobs: { min, at }[] (most recent 30 are used)
function summary(list = []) {
  const recent = list.filter((x) => Number.isFinite(x.min)).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);
  if (!recent.length) return { n: 0, medianMin: null, p90Min: null };
  const s = recent.map((x) => x.min).sort((a, b) => a - b);
  return { n: s.length, medianMin: pct(s, 50), p90Min: pct(s, 90) };
}
async function record(store, r) {
  const m = minutes(r); if (m == null) return null;
  await store.setJSON(`ta:${r.id}`, { min: m, at: new Date().toISOString() });
  return m;
}
async function load(store) {
  const out = [];
  for (const { key } of (await store.list({ prefix: "ta:" })).blobs) { const v = await store.get(key, { type: "json" }); if (v) out.push(v); }
  return out;
}
// What the public may see: a median only after `min` measured deliveries, so a promise is never made from guesses.
function publicView(list = [], min = 5) {
  const s = summary(list);
  if (s.n < min) return { shown: false, n: s.n, needed: min - s.n };
  return { shown: true, n: s.n, medianMin: s.medianMin, p90Min: s.p90Min };
}
module.exports = { minutes, summary, record, load, publicView };
