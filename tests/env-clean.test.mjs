import test from "node:test"; import assert from "assert"; import { createRequire } from "module";
const { clean } = createRequire(import.meta.url)("../lib/env-clean.cjs");
const env = { YOUTUBE_CLIENT_ID: "abc.apps.googleusercontent.com\n", META_APP_SECRET: "  s3cret ", PORT: " 8080 ", SITE_URL: "x\n", X_CLIENT_ID: "ok" };
assert.deepEqual(clean(env).sort(), ["META_APP_SECRET", "YOUTUBE_CLIENT_ID"]);
assert.equal(env.YOUTUBE_CLIENT_ID, "abc.apps.googleusercontent.com");
assert.equal(env.META_APP_SECRET, "s3cret");
assert.equal(env.PORT, " 8080 "); assert.equal(env.X_CLIENT_ID, "ok");
console.log("env-clean ok");

test("a host's temporary address never reaches buyers: SITE_URL and PORTAL_URL use the real domain", async () => {
  const { createRequire } = await import("node:module"), E = createRequire(import.meta.url)("../lib/env-clean.cjs");
  const env = { SITE_URL: "https://site-production-1.up.railway.app/", PORTAL_URL: "https://x.netlify.app/portal" };
  assert.deepEqual(E.realAddress(env), ["SITE_URL", "PORTAL_URL"]); assert.deepEqual(env, { SITE_URL: "https://takekash.com", PORTAL_URL: "https://takekash.com/portal" });
  const own = { SITE_URL: "https://staging.takekash.com", PORTAL_URL: "http://localhost:8080/portal" }, copy = { ...own }; assert.deepEqual(E.realAddress(own), []); assert.deepEqual(own, copy);
});
