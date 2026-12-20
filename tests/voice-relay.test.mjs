// Ringer's web voice line: pairing tokens and socket proofs.
import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "module";
const require = createRequire(import.meta.url); const V = require("../lib/voice-relay.cjs");
const env = { SEO_TOKEN_SECRET: "s3cret" };
test("approve link round-trips, expires and can't be forged", () => {
  const t = V.approveToken(env, "mac-0123456789abcdef", 1000);
  assert.equal(V.readApprove(env, t, 2000), "mac-0123456789abcdef");
  assert.equal(V.readApprove(env, t, 1000 + 8 * 864e5), null);
  assert.equal(V.readApprove({ SEO_TOKEN_SECRET: "other" }, t, 2000), null);
  assert.equal(V.readApprove({}, t, 2000), null);
  const [body] = t.split("."); assert.equal(V.readApprove(env, body + ".00", 2000), null);
});
test("ids and secrets are strict", () => {
  assert.ok(V.validId("mac-0123456789abcdef")); assert.ok(!V.validId("../x")); assert.ok(!V.validId("a"));
  assert.ok(V.validSecret("a".repeat(64))); assert.ok(!V.validSecret("zz"));
});
test("proofs match only for the right secret and message", () => {
  const h = V.hmac("k", "ctl:n1");
  assert.ok(V.same(h, V.hmac("k", "ctl:n1"))); assert.ok(!V.same(h, V.hmac("k", "ctl:n2"))); assert.ok(!V.same(h, V.hmac("j", "ctl:n1")));
});
