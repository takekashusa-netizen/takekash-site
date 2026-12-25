// One brand: TakeKash. Fails if the old name creeps back into anything the site serves or posts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const { rebrand, account } = createRequire(import.meta.url)("../lib/brand.cjs");
const root = new URL("../", import.meta.url).pathname;
// The rename map itself, history and tests.
const ALLOW = /^(lib\/brand\.cjs|DECISIONS-LEDGER\.md|tests\/)/;
const walk = (d) => fs.readdirSync(root + d, { withFileTypes: true }).flatMap((e) =>
  e.name === "node_modules" || e.name === ".git" ? [] : e.isDirectory() ? walk(d + e.name + "/") : [d + e.name]);

test("no served or posted file uses the old brand", () => {
  const bad = walk("").filter((f) => /\.(html|js|mjs|cjs|json|txt|xml|css|svg|webmanifest)$/.test(f) && !ALLOW.test(f))
    .filter((f) => {
      const s = f + "\n" + fs.readFileSync(root + f, "utf8");
      // Also look with tags removed, so a name split across elements (Gtax<b>Zombies</b>) is caught.
      return /gtax[ _-]?zombies/i.test(s) || /gtax[ _-]?zombies/i.test(s.replace(/<\/?(b|i|em|strong|span)\b[^>]*>/gi, ""));
    });
  assert.deepEqual(bad, []);
});

test("old-brand captions and accounts are renamed on the way out", () => {
  assert.equal(rebrand("Clip #GtaxZombies by GtaxZombies twitch.tv/gtaxzombies"), "Clip #TakeKashGaming by TakeKash Gaming twitch.tv/takekashgaming");
  assert.equal(rebrand("youtube.com/@gtaxzombies"), "youtube.com/@gtaxzombies");
  assert.equal(account("gtaxzombies"), "takekashgaming");
  assert.equal(account(undefined), "takekashgaming");
});
