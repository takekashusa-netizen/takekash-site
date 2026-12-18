// Agent Lab: owner-only tools for the business and its AI agents (Admin Hub > Agent Lab).
// callBrief writes a brief before a call and a follow-up draft. It never sends anything.
const fs = require("fs"), path = require("path");
const MODEL = process.env.AGENTLAB_MODEL || "claude-haiku-5-5";
const catalog = () => JSON.parse(fs.readFileSync(path.join(__dirname, "../content/agent-toolbox.json"), "utf8"));
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);

function fallback(i) {
  return `CALL BRIEF: ${i.who || "the call"}${i.company ? ` (${i.company})` : ""}\n\nWHERE THINGS STAND\n${i.notes || "No notes added yet."}\n\nASK ON THE CALL\n- What is the deadline for the first piece?\n- Who signs off?\n- What is the budget range?\n\nFOLLOW-UP DRAFT\nHi ${i.who || "there"},\n\nThanks for the time today. Here is what I heard and what happens next:\n- [next step 1]\n- [next step 2]\n\nI will send the first draft by [date].\n\nTakeKash\n\n(Template only: add ANTHROPIC_API_KEY in Railway for a full AI brief from your notes.)`;
}
async function callBrief(raw, { key = process.env.ANTHROPIC_API_KEY, fetchImpl = fetch } = {}) {
  const i = { who: clean(raw.who, 120), company: clean(raw.company, 120), when: clean(raw.when, 80), notes: clean(raw.notes, 6000) };
  if (!i.who && !i.company) throw new Error("Add a name or company");
  if (!key) return { ai: false, text: fallback(i) };
  const r = await fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 900,
      system: "You prepare the owner of TakeKash (clip production, automation, free creator tools) for a business call. Use ONLY the notes given; say 'not in the notes' instead of guessing facts, prices or dates. Output plain text with these headings: WHERE THINGS STAND, FROM THE NOTES, ASK ON THE CALL (3 to 5 questions), FOLLOW-UP DRAFT (short, ready to copy, not sent). Never name rival clipping tools; call them competitors. No dollar revenue targets.",
      messages: [{ role: "user", content: `Call with ${i.who}${i.company ? " at " + i.company : ""}${i.when ? ", " + i.when : ""}.\n\nNotes:\n${i.notes || "(none)"}` }] }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ai: false, text: fallback(i), warning: `AI unavailable (${r.status}); template shown` };
  const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
  return text ? { ai: true, text } : { ai: false, text: fallback(i) };
}
module.exports = { catalog, callBrief, fallback };
