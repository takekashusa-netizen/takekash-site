// Owner chat agent (Telegram). Pure logic: which command an update asks for, and what the reply says.
// The Netlify function does the I/O (reads the stores, sends the message). Only the owner's chat gets an answer.
const crypto = require("crypto");
const crewAlert = require("./crew-alert.cjs");
const turnaround = require("./turnaround.cjs");
const backupStatus = require("./backup-status.cjs");
const economics = require("./unit-economics.cjs");
const disk = require("./disk.cjs");

const HELP = [
  "TakeKash agent. Commands:",
  "/status - Clip Crew, Mac, backup, disk and partner summary",
  "/waiting - Clip Crew jobs waiting for your review",
  "/turnaround - measured delivery times",
  "/partners - partner count",
  "/economics - cost and take-home per clip",
  "/help - this list",
].join("\n");

// Telegram sends "/status@BotName" in group chats. Drop the @suffix and lowercase the command word.
function parseCommand(text = "") {
  const first = String(text).trim().split(/\s+/)[0] || "";
  return first.replace(/@\S+$/, "").toLowerCase();
}

// The command this update asks for, or null. Null means: do not answer at all.
function command({ update, ownerChatId }) {
  if (!ownerChatId) return null;
  const message = update && (update.message || update.edited_message);
  if (!message || !message.chat) return null;
  if (String(message.chat.id) !== String(ownerChatId)) return null;
  const text = String(message.text || "").trim();
  return text.startsWith("/") ? parseCommand(text) : "/help";
}

// Jobs the Mac reports as awaiting approval that have no decision yet.
function waitingJobs({ jobs = [], decisions = {} } = {}) {
  return jobs.filter((j) => j && j.status === "awaiting_approval" && !decisions[j.job]);
}

// Live commit vs GitHub main: shows when the host has stopped picking up updates.
function versionLine({ version, mainVersion } = {}) {
  if (!version) return "version unknown";
  if (!mainVersion) return `serving ${version}`;
  return version === mainVersion ? `up to date (${version})` : `BEHIND: serving ${version}, main is ${mainVersion}`;
}

function status(snap, now) {
  const w = waitingJobs(snap).length;
  const hb = crewAlert.staleSync({ lastSync: snap.lastSync, now });
  const mac = hb.minutesSilent == null ? "not yet" : `${hb.minutesSilent} min ago`;
  const ta = turnaround.summary(snap.turnaround || []);
  const tat = ta.n ? `median ${ta.medianMin} min from ${ta.n} measured` : "no measured deliveries yet";
  return [
    `Clip Crew: ${w} job${w === 1 ? "" : "s"} waiting for review`,
    `Mac last checked in: ${mac}`,
    `Partners: ${snap.partners || 0}`,
    `Turnaround: ${tat}`,
    `Site: ${versionLine(snap)}`,
    backupStatus.line({ logText: snap.backupLog }, now),
    ...(snap.disk !== undefined ? [disk.line(snap.disk)] : []),
  ].join("\n");
}

function waiting(snap) {
  const list = waitingJobs(snap);
  if (!list.length) return "Nothing is waiting for your review.";
  const lines = list.slice(0, 10).map((j) => {
    const queued = (j.clips || []).filter((c) => c && c.status === "queued").length;
    return `- ${j.job} (${queued} queued)`;
  });
  if (list.length > 10) lines.push(`...and ${list.length - 10} more`);
  return ["Waiting for your review:", ...lines].join("\n");
}

// Owner view: every measured delivery, not the public threshold.
function turnaroundText(snap) {
  const s = turnaround.summary(snap.turnaround || []);
  if (!s.n) return "No measured deliveries yet.";
  return `Measured deliveries: ${s.n}\nMedian: ${s.medianMin} min\n90th percentile: ${s.p90Min} min`;
}

// The text to send for one command. `snap` is the snapshot the function reads from the stores.
function reply(cmd, snap = {}) {
  const now = snap.now || Date.now();
  switch (cmd) {
    case "/status": return status(snap, now);
    case "/waiting": return waiting(snap);
    case "/turnaround": return turnaroundText(snap);
    case "/partners": return `Partners: ${snap.partners || 0}`;
    case "/economics": return economics.text(snap.env || {}, snap.orders || [], now);
    case "/help":
    case "/start": return HELP;
    default: return "Unknown command. Send /help for the list.";
  }
}

// Constant-time check of the secret Telegram sends back on every webhook call.
function authorized(header, expected) {
  if (!expected || typeof header !== "string" || !header) return false;
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { versionLine, HELP, parseCommand, command, waitingJobs, reply, authorized };
