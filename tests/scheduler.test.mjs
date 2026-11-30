import test from "node:test";
import assert from "node:assert/strict";
import { parseCron, matches, startScheduler } from "../server/scheduler.mjs";

const at = (iso) => new Date(iso);

test("every 15 minutes", () => {
  const c = parseCron("*/15 * * * *");
  for (const m of [0, 15, 30, 45]) assert.ok(matches(c, at(`2026-11-30T10:${String(m).padStart(2, "0")}:00Z`)));
  assert.ok(!matches(c, at("2026-11-30T10:14:00Z")));
});

test("minute 11 every 6 hours (analytics-run)", () => {
  const c = parseCron("11 */6 * * *");
  for (const h of ["00", "06", "12", "18"]) assert.ok(matches(c, at(`2026-11-30T${h}:11:00Z`)));
  assert.ok(!matches(c, at("2026-11-30T07:11:00Z")));
  assert.ok(!matches(c, at("2026-11-30T06:12:00Z")));
});

test("ranges, lists and day-of-week", () => {
  const c = parseCron("0 9-17/4 * * 1,5");
  assert.ok(matches(c, at("2026-11-30T13:00:00Z")));   // Monday 13:00
  assert.ok(!matches(c, at("2026-12-01T13:00:00Z")));  // Tuesday
  assert.ok(!matches(c, at("2026-11-30T11:00:00Z")));
});

test("bad expressions are rejected", () => {
  for (const e of ["* * * *", "61 * * * *", "*/0 * * * *", "a * * * *"]) assert.throws(() => parseCron(e));
});

test("runs due jobs once per minute, never overlapping, survives errors", async () => {
  let clock = at("2026-11-30T10:15:00.010Z"), timers = [];
  const runs = [], logs = [];
  let release;
  const stop = startScheduler([
    { name: "slow", schedule: "*/15 * * * *", run: () => { runs.push("slow"); return new Promise((r) => (release = r)); } },
    { name: "boom", schedule: "* * * * *", run: () => { runs.push("boom"); throw new Error("x"); } },
  ], { now: () => clock, log: (m) => logs.push(m), setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {} });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(runs.sort(), ["boom", "slow"]);
  timers.shift()();                                   // same minute: nothing reruns
  await new Promise((r) => setImmediate(r));
  assert.equal(runs.length, 2);
  clock = at("2026-11-30T10:30:00.010Z"); timers.shift()();   // slow still busy -> skipped
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(runs.filter((x) => x === "slow").length, 1);
  release();
  await new Promise((r) => setImmediate(r));
  clock = at("2026-11-30T10:45:00.010Z"); timers.shift()();
  await new Promise((r) => setImmediate(r));
  assert.equal(runs.filter((x) => x === "slow").length, 2);
  assert.ok(logs.some((l) => l.includes("boom failed")));
  stop();
});
