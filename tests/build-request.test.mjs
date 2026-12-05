import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const bp = require("../lib/build-plan.cjs");
import { planEmail } from "../netlify/functions/build-request.mjs";

test("known kind gets price range, timeline and ownership terms", () => {
  const p = bp.plan({ type: "Business website", company: "Joe's Barbers", budget: "$1,000 – $3,000" });
  assert.equal(p.price, "$750–$2,500");
  assert.equal(p.fitsBudget, true);
  assert.ok(p.lines.some((l) => /You own the code/.test(l)));
});
test("budget under starting price is flagged", () => {
  const p = bp.plan({ type: "Mobile app", budget: "Under $300" });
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
