import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import crypto from "crypto";
const X = createRequire(import.meta.url)("../lib/platforms.cjs");
test("every network has a login URL that asks for PKCE and returns to the shared callback", () => {
  const env = { YOUTUBE_CLIENT_ID: "y", X_CLIENT_ID: "x", META_APP_ID: "m", LINKEDIN_CLIENT_ID: "l" };
  const pk = X.pkce(); assert.equal(crypto.createHash("sha256").update(pk.verifier).digest("base64url"), pk.challenge);
  for (const id of ["youtube", "x"]) { const u = new URL(X.P[id].authUrl(env, "tkweb.x.s", pk)); assert.equal(u.searchParams.get("redirect_uri"), "https://takekash.com/oauth-callback"); assert.equal(u.searchParams.get("code_challenge_method"), "S256"); }
  assert.match(X.P.instagram.authUrl(env, "s"), /dialog\/oauth.*instagram_content_publish/);
  assert.match(X.P.linkedin.authUrl(env, "s"), /w_member_social/);
});
test("networks stay hidden until their keys are set", () => {
  assert.equal(X.configured("youtube", {}), false);
  assert.equal(X.configured("youtube", { YOUTUBE_CLIENT_ID: "a", YOUTUBE_CLIENT_SECRET: "b" }), true);
  assert.equal(X.configured("nope", {}), false);
});
test("each network's length and privacy rules run before any upload", () => {
  assert.deepEqual(X.validate("x", { title: "hi", text: "hi", privacy: "public" }), []);
  assert.match(X.validate("x", { title: "a", text: "a".repeat(281), privacy: "public" }).join(), /over 280/);
  assert.match(X.validate("linkedin", { title: "a", text: "a", privacy: "private" }).join(), /public only/);
  assert.deepEqual(X.validate("youtube", { title: "a", text: "a", privacy: "private" }), []);
  assert.match(X.validate("youtube", { title: "a".repeat(101), text: "a", privacy: "public" }).join(), /title is over 100/);
});
test("threads logs in with its own app ID on threads.com and asks to publish", () => {
  const u = new URL(X.P.threads.authUrl({ THREADS_APP_ID: "t" }, "tkweb.threads.s"));
  assert.equal(u.origin + u.pathname, "https://threads.com/oauth/authorize");
  assert.equal(u.searchParams.get("client_id"), "t"); assert.equal(u.searchParams.get("redirect_uri"), "https://takekash.com/oauth-callback");
  assert.match(u.searchParams.get("scope"), /threads_basic.*threads_content_publish/);
  assert.equal(X.configured("threads", { THREADS_APP_ID: "a" }), false);
  assert.match(X.validate("threads", { title: "a", text: "a".repeat(501), privacy: "public" }).join(), /over 500/);
});
