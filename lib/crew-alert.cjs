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

// Mac heartbeat: the Mac worker syncs the crew queue every few minutes. If the last sync is older than maxMs,
// the owner gets one "Mac has stopped checking in" email. It clears itself when the Mac is back.
const SILENT_MS = 45 * 60 * 1000;
function staleSync({ lastSync, alerted = false, now = Date.now(), maxMs = SILENT_MS }) {
  const at = lastSync && Date.parse(lastSync.at);
  if (!Number.isFinite(at)) return { alert: false, clear: false, minutesSilent: null };   // never synced: nothing to watch yet
  const silent = now - at;
  if (silent <= maxMs) return { alert: false, clear: !!alerted, minutesSilent: Math.round(silent / 60000) };
  return { alert: !alerted, clear: false, minutesSilent: Math.round(silent / 60000) };
}
function macEmail(a, env = {}) {
  const site = env.SITE_URL || "https://takekash.netlify.app";
  return { subject: `Mac worker silent for ${a.minutesSilent} min`,
    html: `<p>The Mac worker has not checked in with Clip Crew for about ${a.minutesSilent} minutes, so queued clips will not render or post.</p>` +
      `<p>Check that the Mac is awake and online. The autopilot restarts services on its own, but it cannot wake a sleeping Mac.</p>` +
      `<p><a href="${site}/admin/hub">Open the Command Center →</a></p>` };
}
module.exports = { plan, emailFor, WAIT_MS, staleSync, macEmail, SILENT_MS };
