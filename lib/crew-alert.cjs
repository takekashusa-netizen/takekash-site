// Clip Crew waiting-clip alert. Pure planner: given the crew jobs, existing decisions and the
// first-seen/alerted ledger, decides which jobs need the owner's attention now. No I/O here, so
// the rule is testable. A job "waits" when the Mac reports awaiting_approval and no decision exists.
const WAIT_MS = 2 * 60 * 60 * 1000; // alert after 2 hours waiting, so a quick review is not noise

function plan({ jobs = [], decisions = {}, seen = {}, alerted = {}, now = Date.now(), waitMs = WAIT_MS }) {
  const nextSeen = { ...seen }, alerts = [];
  const waiting = new Set();
  for (const j of jobs) {
    if (!j || !j.job || j.status !== "awaiting_approval" || decisions[j.job]) continue;
    waiting.add(j.job);
    if (!nextSeen[j.job]) nextSeen[j.job] = new Date(now).toISOString();
    const waited = now - Date.parse(nextSeen[j.job]);
    if (waited >= waitMs && !alerted[j.job]) {
      const queued = (j.clips || []).filter((c) => c.status === "queued").length;
      alerts.push({ job: j.job, source: j.source || "", queued, waitedMin: Math.round(waited / 60000) });
    }
  }
  // a job that is no longer waiting (decided, applied or re-pushed as done) is forgotten, so a later
  // wait on the same job name starts a fresh clock
  for (const id of Object.keys(nextSeen)) if (!waiting.has(id)) delete nextSeen[id];
  return { alerts, nextSeen };
}

function emailFor(alert, env = {}) {
  const site = env.SITE_URL || "https://takekash.netlify.app";
  const subject = `Clip Crew waiting: ${alert.job} (${alert.queued} clip${alert.queued === 1 ? "" : "s"} to review)`;
  const html = `<p>A Clip Crew job has been waiting for your review for about ${alert.waitedMin} minutes.</p>` +
    `<p><b>Job:</b> ${alert.job}<br><b>Source:</b> ${alert.source || "(unknown)"}<br><b>Clips queued:</b> ${alert.queued}</p>` +
    `<p>Nothing is rendered or posted until you approve. <a href="${site}/admin/hub">Review in the Command Center →</a></p>`;
  return { subject, html };
}

module.exports = { plan, emailFor, WAIT_MS };
