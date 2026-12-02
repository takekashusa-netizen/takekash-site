// node tests/telegram-setup.test.mjs: Mac helper that finishes the Telegram owner agent (pure parts only, no network).
import { parseEnv, setEnv, chatFromUpdates, validToken } from "../scripts/mac-host/telegram-setup.mjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const text = "# site env\nSITE_URL=https://takekash.com\nTELEGRAM_BOT_TOKEN=\"123456:abc\"\n\n";
ok(parseEnv(text).TELEGRAM_BOT_TOKEN === "123456:abc" && parseEnv(text).SITE_URL === "https://takekash.com", "parses KEY=value with quotes");
const out = setEnv(text, { TELEGRAM_WEBHOOK_SECRET: "s1", SITE_URL: "https://x.co" });
ok(out.startsWith("# site env\n") && out.includes("SITE_URL=https://x.co") && out.includes('TELEGRAM_BOT_TOKEN="123456:abc"'), "replaces in place, keeps comments and other keys");
ok(out.trimEnd().endsWith("TELEGRAM_WEBHOOK_SECRET=s1") && out.endsWith("\n") && !out.includes("\n\nTELEGRAM_WEBHOOK"), "appends new keys at the end, no blank gap");
ok(setEnv(out, { TELEGRAM_WEBHOOK_SECRET: "s2" }).split("TELEGRAM_WEBHOOK_SECRET=").length === 2, "re-run replaces, never duplicates");
ok(setEnv("", { A: "1" }) === "A=1\n", "empty file");
const ups = [
  { message: { chat: { id: -100, type: "group", title: "g" }, text: "/start" } },
  { message: { chat: { id: 42, type: "private", first_name: "Gtax" }, text: "/start" } },
  { my_chat_member: {} },
];
ok(chatFromUpdates(ups).id === "42" && chatFromUpdates(ups).name === "Gtax", "picks the private chat, not a group");
ok(chatFromUpdates([{ message: { chat: { id: 1, type: "private" } } }, { message: { chat: { id: 2, type: "private", username: "z" } } }]).id === "2", "newest private chat wins");
ok(chatFromUpdates([]) === null, "no messages: null");
ok(validToken("1234567890:AAH" + "x".repeat(32)) && !validToken("") && !validToken("not-a-token"), "token shape check");
console.log(`telegram-setup: ${pass} checks passed`);
