// Runs the site's scheduled functions (health-run, lists-run, social-run, analytics-run) on their own
// `config.schedule` cron, the way Netlify did, so the self-hosted server needs no outside scheduler.
// Times are UTC like Netlify. A run never overlaps itself; errors are logged and the next tick still runs.

function field(spec, min, max) {
  const out = new Set();
  for (const part of String(spec).split(",")) {
    const [range, stepRaw] = part.split("/");
    const step = stepRaw ? Number(stepRaw) : 1;
    if (!Number.isInteger(step) || step < 1) throw new Error(`bad cron step: ${part}`);
    let lo = min, hi = max;
    if (range !== "*") {
      const [a, b] = range.split("-").map(Number);
      lo = a; hi = b === undefined ? (stepRaw ? max : a) : b;
    }
    if (![lo, hi].every((n) => Number.isInteger(n) && n >= min && n <= max) || lo > hi) throw new Error(`bad cron field: ${part}`);
    for (let n = lo; n <= hi; n += step) out.add(n);
  }
  return out;
}

export function parseCron(expr) {
  const f = String(expr).trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`cron needs 5 fields: ${expr}`);
  const [mi, h, dom, mo, dow] = f;
  return {
    minute: field(mi, 0, 59), hour: field(h, 0, 23), dom: field(dom, 1, 31), month: field(mo, 1, 12),
    dow: new Set([...field(dow.replace(/\b7\b/g, "0"), 0, 6)]),
    domAny: dom === "*", dowAny: dow === "*",
  };
}

export function matches(cron, d) {
  if (!cron.minute.has(d.getUTCMinutes()) || !cron.hour.has(d.getUTCHours()) || !cron.month.has(d.getUTCMonth() + 1)) return false;
  const domOk = cron.dom.has(d.getUTCDate()), dowOk = cron.dow.has(d.getUTCDay());
  if (cron.domAny && cron.dowAny) return true;
  if (cron.domAny) return dowOk;
  if (cron.dowAny) return domOk;
  return domOk || dowOk;     // standard cron: either day field may match
}

// jobs: [{ name, schedule, run }]. Returns a stop() function.
export function startScheduler(jobs, { now = () => new Date(), log = console.log, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const parsed = jobs.map((j) => ({ ...j, cron: parseCron(j.schedule), busy: false }));
  let timer = null, stopped = false, lastMinute = -1;
  const tick = () => {
    if (stopped) return;
    const t = now(), minuteKey = Math.floor(t.getTime() / 60000);
    if (minuteKey !== lastMinute) {
      lastMinute = minuteKey;
      for (const j of parsed) {
        if (!matches(j.cron, t) || j.busy) continue;
        j.busy = true;
        Promise.resolve().then(() => j.run(new Request("http://localhost/.scheduled/" + j.name, { method: "POST" }), {}))
          .catch((e) => log(`[scheduler] ${j.name} failed: ${e?.message || e}`))
          .finally(() => { j.busy = false; });
      }
    }
    timer = setTimer(tick, 60000 - (now().getTime() % 60000) + 50);   // wake just after each minute boundary
  };
  tick();
  log(`[scheduler] ${parsed.map((j) => `${j.name} (${j.schedule})`).join(", ") || "no jobs"}`);
  return () => { stopped = true; if (timer) clearTimer(timer); };
}
