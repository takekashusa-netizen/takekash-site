import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "module";
const T = createRequire(import.meta.url)("../lib/kashtown.cjs");
const bot = (who, status, online = true, extra = {}) => ({ id: who.toLowerCase().replace(/\W+/g, "-"), who, job: extra.job || "Does a job", status, doing: extra.doing || "", online, minutesAgo: online ? 3 : 900, trail: extra.trail || [] });
const at = (iso) => new Date(iso);

test("same bots at the same minute make the same town", () => {
  const bots = [bot("Site Fixer", "working"), bot("Auto Poster", "idle")], now = at("2026-12-21T18:00:00Z");
  assert.deepEqual(T.snapshot(bots, { now }), T.snapshot(bots, { now }));
});
test("every bot gets its own house and the houses are stable", () => {
  const bots = Array.from({ length: 40 }, (_, i) => bot("Bot " + i, "idle")), s = T.snapshot(bots, { now: at("2026-12-21T18:00:00Z") });
  assert.equal(new Set(s.residents.map((r) => r.lot)).size, 40); assert.equal(s.stats.vacant, 0);
  const a = T.assignLots(bots.slice(0, 3)), b = T.assignLots(bots.slice(0, 3)); assert.deepEqual(a, b);
});
test("real status drives where a resident is", () => {
  const now = at("2026-12-21T03:00:00Z"); // 9 PM Central, Sunday: porch time
  const s = T.snapshot([bot("Site Fixer", "working", true, { job: "repairs and monitors the site" }), bot("Auto Poster", "blocked"), bot("Blog Writer", "done"), bot("Backup Keeper", "idle", false)], { now });
  const by = Object.fromEntries(s.residents.map((r) => [r.title, r]));
  assert.equal(by["Site Fixer"].at, "garage"); assert.match(by["Site Fixer"].activity, /laced up/);
  assert.equal(by["Auto Poster"].at, "garage"); assert.match(by["Auto Poster"].activity, /pinned down/);
  assert.equal(by["Blog Writer"].at, "diner");
  assert.equal(by["Backup Keeper"].at, "home"); assert.equal(by["Backup Keeper"].status, "offline");
});
test("an idle resident follows the real Central clock", () => {
  const idle = [bot("Growth Reporter", "idle")];
  const at3am = T.snapshot(idle, { now: at("2026-12-21T09:00:00Z") }).residents[0], noon = T.snapshot(idle, { now: at("2026-12-21T19:00:00Z") }).residents[0];
  assert.equal(at3am.at, "home"); assert.match(at3am.activity, /asleep|coffee|porch|cooking|grill|game/);
  assert.notEqual(noon.at, "home"); assert.equal(T.clock(at("2026-12-21T19:00:00Z"), "America/Chicago").hour, 13);
});
test("jobs map to places", () => {
  assert.equal(T.jobPlace({ who: "Auto Poster", job: "posts clips" }), "post"); assert.equal(T.jobPlace({ who: "Site Fixer", job: "" }), "garage");
  assert.equal(T.jobPlace({ who: "Clip Scout", job: "scans VODs" }), "studio"); assert.equal(T.jobPlace({ who: "Mystery", job: "" }), "townhall");
});
test("the log carries real steps, the town meeting is on Monday at 9, and bad text is cleaned", () => {
  const now = at("2026-12-21T17:00:00Z"), trail = [{ at: now.toISOString(), msg: "fixed 2 links\u0007" }];
  const s = T.snapshot([bot("Site Fixer", "idle", true, { trail }), bot("Growth Reporter", "idle")], { now });
  assert.equal(s.event.id, "meeting"); assert.ok(s.residents.every((r) => r.at === "townhall"));
  assert.ok(s.log.some((l) => /fixed 2 links/.test(l.text) && !/\u0007/.test(l.text)));
});
test("an empty town is quiet, and 41 bots cap at 40 homes", () => {
  assert.equal(T.snapshot([], { now: at("2026-12-21T18:00:00Z") }).stats.population, 0);
  assert.equal(T.snapshot(Array.from({ length: 41 }, (_, i) => bot("B" + i, "idle")), { now: at("2026-12-21T18:00:00Z") }).stats.population, 40);
});

test("task force: assignments, ranks, squads, and blocked work lets zombies through", () => {
  const now = at("2026-12-21T07:00:00Z"); // 11 PM Pacific: outbreak hours
  const trail = Array.from({ length: 9 }, (_, i) => ({ at: now.toISOString(), msg: "step " + i }));
  const calm = T.snapshot([bot("Site Fixer", "working", true, { trail, doing: "patrol" }), bot("Auto Poster", "working", true, { job: "posts clips" })], { now });
  const hit = T.snapshot([bot("Site Fixer", "working", true, { trail }), bot("Auto Poster", "blocked"), bot("Blog Writer", "blocked")], { now });
  assert.equal(calm.location, "Rancho Cucamonga, CA"); assert.equal(calm.residents[0].rank === "Corporal" || calm.residents[1].rank === "Corporal", true);
  assert.ok(hit.taskForce.wave > calm.taskForce.wave); assert.equal(hit.taskForce.zombies.length, hit.taskForce.wave);
  assert.equal(calm.taskForce.squads.length, 2); assert.equal(T.snapshot([], { now }).taskForce.threat === "quiet" || T.snapshot([], { now }).taskForce.wave > 0, true);
  assert.deepEqual(T.snapshot([bot("A", "idle")], { now }).taskForce, T.snapshot([bot("A", "idle")], { now }).taskForce);
});

test("the story layer: a chapter a day, fading residents, and never a word about real-world groups", () => {
  const now = at("2026-12-21T07:00:00Z"), s = T.snapshot([{ ...bot("Auto Poster", "blocked"), minutesAgo: 90 }, bot("Site Fixer", "working")], { now });
  assert.ok(s.lore.title && s.lore.text && s.lore.chapter >= 1); assert.equal(s.residents.find((r) => r.title === "Auto Poster").fading, true);
  assert.deepEqual(T.snapshot([bot("A", "idle")], { now }).lore, T.snapshot([bot("A", "idle")], { now }).lore);
  assert.doesNotMatch(JSON.stringify(s), /police|cop\b|officer down/i);
});

import fs from "fs";
test("the welcome page is on-brand and clean", () => {
  const h = fs.readFileSync(new URL("../town/welcome/index.html", import.meta.url), "utf8");
  assert.match(h, /Made by TakeKash/); assert.doesNotMatch(h, /netlify|starnet|opus|police/i); assert.ok(fs.existsSync(new URL("../town/welcome/preview.png", import.meta.url)));
});
