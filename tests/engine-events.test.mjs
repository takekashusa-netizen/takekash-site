import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const funnel = createRequire(import.meta.url)("../lib/seo/funnel.cjs");

test("every event the site sends is on the tracker's allow-list", () => {
  const sent = new Set();
  for (const f of ["eco.js", "brands/index.html"]) for (const m of readFileSync(f, "utf8").matchAll(/"((?:eco|ad|adsense|aff|page|site|brand)_[a-z_]+)"/g)) sent.add(m[1]);
  for (const ev of ["eco_shop_to_gear_deals", "eco_guides_to_deals", "ad_view_deals_top", "ad_click_strip", "adsense_view_watch_top",
    "aff_click_guides", "site_ad_request", "brand_kit_request", "page_guides", ...[...sent].filter((e) => !/_$/.test(e))])
    assert.ok(funnel.EVENTS.includes(ev), ev);
});

test("sponsors.json is valid and only uses known slots", () => {
  const d = JSON.parse(readFileSync("sponsors.json", "utf8"));
  for (const a of d.active) {
    assert.ok(["deals_top", "watch_top", "guides_top", "strip"].includes(a.slot), a.slot);
    assert.match(a.url, /^https:\/\//); assert.match(a.start, /^\d{4}-\d{2}-\d{2}$/); assert.match(a.end, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("AdSense is never configured for sales pages", () => {
  const src = readFileSync("tk-config.js", "utf8");
  for (const p of ["/shop", "/clip-studio", "/agents", "/store", "/brands", "/portal"]) assert.ok(!src.includes(`"${p}"`), p);
});
