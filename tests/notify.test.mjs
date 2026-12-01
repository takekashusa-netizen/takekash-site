// node tests/notify.test.mjs — Telegram owner alerts: off until configured, sends to the owner chat only, never throws
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const N = (await import("../lib/notify.cjs")).default;
let calls = [];
const fake = (status) => async (u, o) => { calls.push({ u, body: JSON.parse(o.body) }); return { ok: status === 200, status }; };
ok((await N.telegram({}, "x", { fetchImpl: fake(200) })).reason === "not configured" && calls.length === 0, "no token/chat: nothing sent");
const env = { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_OWNER_CHAT_ID: "42" };
ok((await N.telegram(env, "Mac silent", { fetchImpl: fake(200) })).sent && calls[0].body.chat_id === "42" && /bot123:abc\/sendMessage$/.test(calls[0].u), "sends to the owner chat");
ok((await N.telegram(env, "y".repeat(5000), { fetchImpl: fake(200) })) && calls[1].body.text.length === 4000, "long text trimmed to Telegram's limit");
ok((await N.telegram(env, "x", { fetchImpl: fake(500) })).reason === "telegram 500", "Telegram error reported, not thrown");
ok((await N.telegram(env, "x", { fetchImpl: async () => { throw new Error("down"); } })).reason === "down", "network failure reported, not thrown");
console.log(`notify: ${pass} passed`);
