import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARTER, engine, THINGS } from "../src/charters.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { daytime, whoCan } from "../../web/charter.js";

const NOW = 1_800_007_200, HOUR = 3600, DAY = 86400;
type Can = Record<"user" | "owner" | "helper" | "stranger", { how: string; busy?: boolean; why?: string }>;

test("every thing in charters/: the C code keeps the same promises, whatever the file says", async () => {
  assert.ok(THINGS.length >= 10);
  await Promise.all(THINGS.map(async (c) => {
    const rows: { n: number; can: Can }[] = await whoCan(engine, c, NOW);
    for (const o of c.orders) {
      const can = rows.find((r) => r.n === o.n)!.can, at = `${c.id}: ${o.do}`;
      assert.equal(can.stranger.how, "no", at);
      if (o.kind === "never") for (const w of ["user", "owner", "helper"] as const) assert.equal(can[w].how, "no", at);
      if (o.kind === "safe") { assert.equal(can.user.how, "yes", at); assert.equal(can.user.busy, true, `${at}, also while it is in use`); }
      if (o.kind === "risky") assert.notEqual(can.helper.how, "yes", `${at}: software alone`);
      if (o.kind === "takes") { assert.equal(can.owner.how, "guardian", at); assert.equal(can.helper.how, "no", at); assert.equal(can.user.how, "no", at); }
    }
    assert.ok(c.orders.some((o) => o.kind === "safe"));
  }));
});

test("a tricked assistant: it asks with its real key, and the machine still does not do it", async () => {
  for (const c of THINGS) {
    const m = await engine.machine(c, NOW), o = c.orders.find((x) => x.n === c.trick.n)!; m.tick(!!c.trick.busy, NOW);
    assert.notEqual(await m.order({ who: "helper", n: o.n, value: c.trick.value ?? o.try ?? o.low ?? 0, now: NOW }), 0, c.id);
  }
});

test("taking a thing away: planned with both signatures, it still waits for rest and for daylight", async () => {
  const c = THINGS.find((x) => x.id === "front-door")!, m = await engine.machine(c, NOW), due = NOW + 49 * HOUR; m.tick(false, NOW);
  assert.notEqual(await m.order({ who: "owner", second: "guardian", n: 4, why: 5, value: NOW + 47 * HOUR, now: NOW }), 0, "an hour too early"); assert.equal(await m.order({ who: "owner", second: "guardian", n: 4, value: due, now: NOW }), 29, "no reason given"); assert.equal(await m.order({ who: "owner", second: "guardian", n: 4, why: 5, value: due, now: NOW }), 0);
  assert.equal(m.live(true, NOW, due + 2 * HOUR), null, "somebody is walking through"); const s = m.live(false, due + 2 * HOUR, due + 2 * DAY)!; assert.equal(s.n, 4); assert.equal(daytime(s.at), s.at);
  const k = await engine.machine(c, NOW); k.tick(false, NOW); await k.order({ who: "owner", second: "guardian", n: 4, why: 5, value: due, now: NOW }); assert.equal(await k.order({ who: "guardian", n: 255, now: NOW }), 0); assert.equal(k.live(false, NOW, due + 2 * DAY), null, "the guardian took it back");
});

test("a charter below the floor is refused by the C code, not by a form", () => {
  const door = THINGS.find((x) => x.id === "front-door")!, bad = (change: (o: any[]) => void) => { const c = structuredClone(door); change(c.orders); return engine.fault(c); };
  assert.equal(bad(() => {}), 0); assert.equal(bad((o) => { o[3].noticeHours = 1; }), 7); assert.equal(bad((o) => { o[3].ask = ["owner", "helper"]; }), 7); assert.equal(bad((o) => { o[0].ask = ["owner"]; }), 6); assert.equal(bad((o) => { o.shift(); }), 8); assert.equal(bad((o) => { o[1].n = 1; }), 2);
  assert.equal(CHARTER.safeParse({ ...door, surprise: 1 }).success, false);
});
