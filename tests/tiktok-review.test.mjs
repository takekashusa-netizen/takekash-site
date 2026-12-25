// TikTok app review rules that a wording edit could silently break.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("post page shows TikTok's required consent and disclosure wording", () => {
  const h = read("post/index.html");
  assert.match(h, /By posting, you agree to TikTok's \$\{MUC\}/);
  assert.match(h, /By posting, you agree to TikTok's \$\{BCP\} and \$\{MUC\}/);
  assert.match(h, /\$\("go"\)\.title = discMissing \? "You need to indicate if your content promotes yourself, a third party, or both\."/);
});

test("homepage never says TikTok posts are watermarked", () => {
  const h = read("index.html");
  assert.doesNotMatch(h, /Every clip carries a small/);
  assert.match(h, /Free-trial clips carry a small takekash\.com tag\. Clip Club and paid clips are clean\./);
  assert.match(h, /exactly as you chose it, with nothing added/);
});
