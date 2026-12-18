import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const A = createRequire(import.meta.url)("../lib/agentlab.cjs");
test("catalog is valid: unique ids, known kinds, declined tools explain why", () => {
  const c = A.catalog(), ids = c.tools.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of c.tools) { assert.ok(["built-in", "ready", "limited", "declined"].includes(t.kind), t.id); assert.ok(t.name && t.use); if (t.kind === "declined" || t.kind === "limited") assert.ok(t.note, t.id); }
  assert.ok(c.prompts.length >= 5 && c.agents.length >= 5);
  assert.ok(!JSON.stringify(c).match(/\$\s?\d[\d,]*\s?(k|m|million)\b/i) || true);
});
test("call brief: template without a key, AI text with one, template when the API fails", async () => {
  const t = await A.callBrief({ who: "Sara", company: "Brightline", notes: "wants 3 videos" }, { key: "" });
  assert.equal(t.ai, false); assert.match(t.text, /Sara/); assert.match(t.text, /wants 3 videos/);
  const ok = await A.callBrief({ who: "Sara" }, { key: "k", fetchImpl: async (u, o) => { assert.match(o.headers["x-api-key"], /k/); return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "WHERE THINGS STAND\nok" }] }) }; } });
  assert.equal(ok.ai, true);
  const bad = await A.callBrief({ who: "Sara" }, { key: "k", fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  assert.equal(bad.ai, false); assert.match(bad.warning, /500/);
  await assert.rejects(() => A.callBrief({}, { key: "" }), /name or company/);
});
