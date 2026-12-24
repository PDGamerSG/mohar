import assert from "node:assert/strict";
import { test } from "node:test";
import { PROFILES } from "../src/agent.ts";
import { DAY, daytime, fleetCap, liveRules } from "../src/policy.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { MACHINES, simulate } from "../../web/simulate.js";
// @ts-expect-error plain JavaScript shared with the browser
import { opens } from "../../web/conform.js";

const hours = PROFILES.battery, ours = { ...liveRules(), waitsForUse: true, daytimeOnly: true, knowsPayment: true, brake: fleetCap(MACHINES) };
const harsh = { daysLate: 1, noticeHours: 0, waitsForUse: false, daytimeOnly: false, knowsPayment: false, brake: 0 };

test("the browser's idea of allowed hours is the rules engine's", () => {
  for (let i = 0; i < 2000; i++) { const t = 1_800_000_000 + i * 3571; for (const p of [PROFILES.battery, PROFILES.meter]) assert.equal(opens(t, p), daytime(t, p)); }
  assert.ok(DAY);
});

test("the simulator: same rule, same numbers; each safeguard removes the harm it is for", () => {
  const a = simulate(ours, { hours }); assert.deepEqual(a, simulate(ours, { hours }));
  assert.deepEqual(a.marks.slice(0, 3), [0, 0, 0]); assert.equal(a.marks[3], a.stops); assert.ok(a.stops > 0, "people who are late can still be stopped");
  const h = simulate(harsh, { hours }); assert.ok(h.stops > a.stops && h.marks.slice(0, 3).every((n: number) => n > 0) && h.hoursLost > 0); assert.equal(h.marks.reduce((x: number, y: number) => x + y), h.stops);
  assert.equal(simulate({ ...harsh, knowsPayment: true }, { hours }).marks[0], 0);
  const used = simulate({ ...harsh, knowsPayment: true, waitsForUse: true }, { hours }); assert.equal(used.marks[1], 0);
});

test("when payment records stand still, the brake and the battery's own count hold", () => {
  const bad = simulate(harsh, { hours, outage: true }), braked = simulate({ ...harsh, brake: fleetCap(MACHINES) }, { hours, outage: true });
  assert.ok(bad.marks[0] > simulate(harsh, { hours }).marks[0]); assert.ok(braked.marks[0] < bad.marks[0]);
  assert.equal(simulate(ours, { hours, outage: true }).marks[0], 0);
});
