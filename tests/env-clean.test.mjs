import assert from "assert"; import { createRequire } from "module";
const { clean } = createRequire(import.meta.url)("../lib/env-clean.cjs");
const env = { YOUTUBE_CLIENT_ID: "abc.apps.googleusercontent.com\n", META_APP_SECRET: "  s3cret ", PORT: " 8080 ", SITE_URL: "x\n", X_CLIENT_ID: "ok" };
assert.deepEqual(clean(env).sort(), ["META_APP_SECRET", "YOUTUBE_CLIENT_ID"]);
assert.equal(env.YOUTUBE_CLIENT_ID, "abc.apps.googleusercontent.com");
assert.equal(env.META_APP_SECRET, "s3cret");
assert.equal(env.PORT, " 8080 "); assert.equal(env.X_CLIENT_ID, "ok");
console.log("env-clean ok");
