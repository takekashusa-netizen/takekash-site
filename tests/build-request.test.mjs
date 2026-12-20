import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const bp = require("../lib/build-plan.cjs");
import { planEmail } from "../netlify/functions/build-request.mjs";

test("known kind gets price range, timeline and ownership terms", () => {
  const p = bp.plan({ type: "Business website", company: "Joe's Barbers", budget: "$50 – $150/mo" });
  assert.equal(p.price, "$49/mo, or included in All-Access ($997/yr)");
  assert.ok(!p.lines.some((l) => /50% to start|one-time invoice\b(?!,)/.test(l) && !/no one-time/.test(l)));
  assert.equal(p.fitsBudget, true);
  assert.ok(p.lines.some((l) => /You own the code/.test(l)));
});
test("budget under starting price is flagged", () => {
  const p = bp.plan({ type: "Mobile app", budget: "Under $50/mo" });
  assert.equal(p.price, "$400/mo or $4,000/yr");
  assert.equal(p.fitsBudget, false);
  const m = planEmail({ name: "Ann Lee", notes: "app" }, p);
  assert.match(m.html, /smaller first version/);
});
test("unknown kind is quoted after a look, never a made-up number", () => {
  const p = bp.plan({ type: "something weird" });
  assert.equal(p.kind, "Not sure yet");
  assert.match(p.price, /Quoted/);
});
test("rush adds the rush line and html is escaped", () => {
  const p = bp.plan({ type: "Fix or update my code", rush: true });
  assert.ok(p.lines.some((l) => /Rush/.test(l)));
  const m = planEmail({ name: "<b>x</b>", notes: "<script>" }, p);
  assert.ok(!m.html.includes("<script>"));
});
