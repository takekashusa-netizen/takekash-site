// node tests/agent-bot.test.mjs: owner chat agent. Owner gate, secret check, commands and replies.
import agentBot from "../lib/agent-bot.cjs";
let pass = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const OWNER = "111";
const upd = (chatId, text) => ({ message: { chat: { id: chatId }, text } });

// who gets an answer
ok(agentBot.command({ update: upd(111, "/status"), ownerChatId: OWNER }) === "/status", "owner's /status is accepted");
ok(agentBot.command({ update: upd(999, "/status"), ownerChatId: OWNER }) === null, "other chats get no answer");
ok(agentBot.command({ update: upd(111, "/status@TakeKashBot"), ownerChatId: OWNER }) === "/status", "group-style @bot suffix is stripped");
ok(agentBot.command({ update: upd(111, "what's up"), ownerChatId: OWNER }) === "/help", "plain text gets the help list");
ok(agentBot.command({ update: upd(111, "/STATUS"), ownerChatId: OWNER }) === "/status", "commands are case-insensitive");
ok(agentBot.command({ update: upd(111, "/status"), ownerChatId: "" }) === null, "no owner id configured: no answers");
ok(agentBot.command({ update: {}, ownerChatId: OWNER }) === null, "updates without a message are ignored");

// webhook secret
ok(agentBot.authorized("s3cret-value", "s3cret-value") === true, "matching secret accepted");
ok(agentBot.authorized("s3cret-valu", "s3cret-value") === false, "short secret rejected");
ok(agentBot.authorized("", "s3cret-value") === false, "missing secret rejected");
ok(agentBot.authorized("anything", "") === false, "unset expected secret never matches");

// replies from a snapshot
const NOW = Date.parse("2026-12-01T12:00:00Z");
const snap = {
  now: NOW, partners: 4, lastSync: { at: "2026-12-01T11:50:00Z" },
  jobs: [
    { job: "j1", status: "awaiting_approval", clips: [{ status: "queued" }, { status: "queued" }] },
    { job: "j2", status: "awaiting_approval", clips: [] },
    { job: "j3", status: "awaiting_approval" },
    { job: "j4", status: "rendered" },
  ],
  decisions: { j3: { approve: [] } },
  turnaround: [],
};
const st = agentBot.reply("/status", snap);
ok(st.includes("Clip Crew: 2 jobs waiting"), "status counts jobs awaiting approval with no decision");
ok(st.includes("Mac last checked in: 10 min ago"), "status shows the Mac's last check-in");
ok(st.includes("Partners: 4"), "status shows the partner count");
ok(st.includes("no measured deliveries yet"), "status says so before any delivery is measured");
const w = agentBot.reply("/waiting", snap);
ok(w.includes("j1 (2 queued)") && w.includes("j2 (0 queued)") && !w.includes("j3"), "waiting lists only undecided jobs");
ok(agentBot.reply("/waiting", { jobs: [] }).includes("Nothing is waiting"), "waiting says so when the queue is empty");
const ta = agentBot.reply("/turnaround", { turnaround: [{ min: 10, at: "1" }, { min: 20, at: "2" }, { min: 60, at: "3" }] });
ok(ta.includes("Measured deliveries: 3") && ta.includes("Median: 20 min"), "turnaround shows the owner every measured delivery");
ok(agentBot.reply("/turnaround", {}).includes("No measured deliveries yet"), "turnaround with no data");
ok(agentBot.reply("/partners", snap) === "Partners: 4", "partners command");
ok(agentBot.reply("/help", {}).includes("/status"), "help lists the commands");
ok(agentBot.reply("/nope", {}).includes("/help"), "unknown command points to help");
ok(agentBot.reply("/status", {}).includes("Mac last checked in: not yet"), "status before the Mac has ever checked in");

ok(agentBot.versionLine({ version: "abc1234", mainVersion: "abc1234" }) === "up to date (abc1234)", "status: live matches main");
ok(/^BEHIND: serving abc1234, main is def5678$/.test(agentBot.versionLine({ version: "abc1234", mainVersion: "def5678" })), "status: host behind main is flagged");
ok(agentBot.versionLine({ version: "abc1234" }) === "serving abc1234" && agentBot.versionLine({}) === "version unknown", "status: GitHub unreachable or no version");
ok(/Site: BEHIND/.test(agentBot.reply("/status", { version: "a", mainVersion: "b" })), "/status includes the site version line");
console.log(`\n${pass} checks passed`);
