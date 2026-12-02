// POST /api/agent-bot: Telegram webhook for the owner's chat agent. Answers only the owner's chat.
// Site environment: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (any long random string),
// TELEGRAM_OWNER_CHAT_ID. Without all three the endpoint refuses (503) and does nothing.
import { getStore } from "@netlify/blobs";
import agentBot from "../../lib/agent-bot.cjs";
import partners from "../../lib/partners.cjs";
import turnaround from "../../lib/turnaround.cjs";
import economics from "../../lib/unit-economics.cjs";
import disk from "../../lib/disk.cjs";
import fs from "fs"; import os from "os"; import path from "path";

// Mac host only: the backup log. Undefined elsewhere, which /status shows as "none yet".
function backupLog() {
  try { return fs.readFileSync(path.join(os.homedir(), ".takekash", "backup.log"), "utf8").slice(-4000); } catch { return undefined; }
}

const MAX = 4000; // Telegram's message limit is 4096 characters

// Newest commit on GitHub main (public API, 5 s cap). null when unreachable: /status then shows the live version only.
async function mainSha() {
  try {
    const r = await fetch("https://api.github.com/repos/takekashusa-netizen/takekash-site/commits/main", { headers: { Accept: "application/vnd.github.sha", "User-Agent": "takekash-agent" }, signal: AbortSignal.timeout(5000) });
    return r.ok ? (await r.text()).trim().slice(0, 7) : null;
  } catch { return null; }
}

// Paid store orders (newest 200), for /economics.
async function loadOrders() {
  const orders = getStore("orders"), out = [];
  for (const { key } of (await orders.list({ prefix: "order:" })).blobs.slice(-200)) { const o = await orders.get(key, { type: "json" }); if (o) out.push(o); }
  return out;
}

async function snapshot() {
  const crew = getStore("crew");
  const jobs = [], decisions = {};
  for (const { key } of (await crew.list({ prefix: "job:" })).blobs) {
    const j = await crew.get(key, { type: "json" }); if (j) jobs.push(j);
  }
  for (const { key } of (await crew.list({ prefix: "decision:" })).blobs) {
    const d = await crew.get(key, { type: "json" }); if (d) decisions[key.slice("decision:".length)] = true;
  }
  return {
    jobs, decisions,
    lastSync: await crew.get("lastSync", { type: "json" }),
    partners: (await partners.list(getStore("partners"))).length,
    turnaround: await turnaround.load(getStore("turnaround")),
    version: process.env.SITE_VERSION || null,
    mainVersion: await mainSha(),
    backupLog: backupLog(),
    orders: await loadOrders(),
    disk: disk.read(),
    env: { STRIPE_FEE_PCT: process.env.STRIPE_FEE_PCT, STRIPE_FEE_FIXED_CENTS: process.env.STRIPE_FEE_FIXED_CENTS, PARTNER_COMMISSION_PCT: process.env.PARTNER_COMMISSION_PCT, ENGINE_COST_PER_CLIP_CENTS: process.env.ENGINE_COST_PER_CLIP_CENTS },
    now: Date.now(),
  };
}

// The reply goes to the owner's chat id from the environment, never back to whoever sent the update.
async function send(token, chatId, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, MAX) }),
  });
  if (!r.ok) console.error("[agent-bot] sendMessage failed", r.status);
}

export default async (req) => {
  const env = process.env;
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_OWNER_CHAT_ID) {
    return new Response("not configured", { status: 503 });
  }
  const secret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!agentBot.authorized(secret, env.TELEGRAM_WEBHOOK_SECRET)) return new Response("forbidden", { status: 403 });
  let update;
  try { update = await req.json(); } catch { return new Response("ok"); }
  const cmd = agentBot.command({ update, ownerChatId: env.TELEGRAM_OWNER_CHAT_ID });
  if (cmd) {
    try {
      await send(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_OWNER_CHAT_ID, agentBot.reply(cmd, await snapshot()));
    } catch (e) {
      console.error("[agent-bot] failed", e);
    }
  }
  // Always 200 once the secret is right, so Telegram does not keep retrying an update we already handled.
  return new Response("ok");
};

export const config = { path: "/api/agent-bot" };
