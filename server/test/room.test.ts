import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { DAY, HOUR } from "../src/policy.ts";
import { Room, STATIONS } from "../src/room.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

const vault = new Vault("test-master-key-test-master-key-0"), guardian = new Guardian("test-guardian-key-test-guardian-0"), trust = () => ({ vault, guardian, graph: new MemoryGraph() }), NOW = 1_800_000_000;
const room = (id = "roomroom22") => Room.create(id, trust(), NOW);
const R = "DL-ER-0412", S = "DL-ER-0415", IMRAN = "DL-ER-0418", LEGACY = "DL-ER-0430";

test("a stranger stops an ordinary battery mid-ride but not a sealed one", () => {
  const r = room();
  r.get(LEGACY).mode = "drive"; r.advance(60);
  const old = r.radio(LEGACY, { command: "switch_off", device: "x" });
  assert.deepEqual([old.accepted, old.wasMoving, old.on], [true, true, false]);
  const sealed = r.radio(R, { command: "switch_off", device: "x" });
  assert.deepEqual([sealed.accepted, sealed.wasMoving, sealed.on], [false, true, true]);
});

test("late rent: pause waits for the ride to end, payment brings power back", () => {
  const r = room(), d = r.restrict(R, "SCHEDULE_PAUSE");
  assert.equal(d.ok, true); assert.equal(d.delivery, "accepted");
  const at = r.view(r.get(R))!.pauseAt;
  r.advance(at - r.now + 2 * HOUR);                         // two hours past the pause time, still driving
  assert.equal(r.view(r.get(R))!.on, true);
  assert.deepEqual(r.notices.filter((n) => n.pack === R && n.what === "pause").map((n) => n.hours), [48, 24, 2]);
  r.get(R).mode = "park"; r.advance(115); assert.equal(r.view(r.get(R))!.on, true);
  r.advance(30); assert.equal(r.view(r.get(R))!.on, false);
  const p = r.paid(R, 35000, "app", "t1");
  assert.equal(p.days, 1); assert.equal(r.view(r.get(R))!.on, true); assert.equal(r.restores.length, 1);
  assert.equal(r.audit.verify().ok, true);
});

test("a pause is lifted when a warning cannot reach the driver", () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE"); r.get(R).reachable = false;
  r.advance(3 * DAY);
  assert.equal(r.view(r.get(R))!.pauseAt, 0);
  assert.ok(r.alerts.some((a) => a.kind === "undelivered"));
});

test("a dispute lifts the pause and blocks a new one", () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE"); r.appeal(R, "paid", "I paid on Monday");
  assert.equal(r.view(r.get(R))!.pauseAt, 0);
  assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false);
});

test("a 34-day-late loan may be slowed but not stopped", () => {
  const r = room();
  assert.equal(r.restrict(IMRAN, "SCHEDULE_PAUSE").ok, false);
  assert.equal(r.restrict(IMRAN, "LIMP").ok, true);
});

test("no network: a paid backup code starts a stopped battery once", () => {
  const r = room(); r.advance(300);
  assert.equal(r.view(r.get(S))!.on, false);
  const p = r.paid(S, 35000, "code", "t2");
  assert.equal(p.codes.length, 1);
  assert.equal(r.code(S, p.codes[0]!).accepted, true);
  assert.equal(r.view(r.get(S))!.on, true);
  assert.equal(r.code(S, p.codes[0]!).accepted, false);
});

test("no network: the driver's phone carries the sealed token", () => {
  const r = room(); r.advance(300); r.paid(S, 35000, "app", "t3");
  const [t] = r.get(S).pending; assert.ok(t);
  assert.equal(r.view(r.get(S))!.on, false);
  assert.equal(r.radio(S, { token: Buffer.from(t.token, "base64url"), device: "driver phone" }).accepted, true);
  assert.equal(r.view(r.get(S))!.on, true); assert.equal(r.get(S).pending.length, 0);
});

test("no limit is ever queued for a battery that cannot hear it", () => {
  const r = room(); r.get(R).online = false; const d = r.restrict(R, "SCHEDULE_PAUSE");
  assert.equal(d.ok, false); assert.equal(d.checks.find((c) => c.rule === "The battery can answer now")!.ok, false);
  assert.equal(r.get(R).pending.length, 0);
});

test("a paid day still counts after a month without network", () => {
  const r = room(); r.paid(S, 35000, "app", "t"); r.advance(14 * DAY); r.advance(14 * DAY); r.advance(5 * DAY);
  assert.equal(r.view(r.get(S))!.on, false); r.setOnline(S, true);
  assert.equal(r.view(r.get(S))!.on, true); assert.equal(r.get(S).pending.length, 0);
});

test("the last instalment ends lender control", () => {
  const r = room(), id = "DL-ER-0427";
  assert.equal(r.paid(id, 35000, "app", "t4").released, true);
  assert.equal(r.view(r.get(id))!.released, true);
  assert.equal(r.restrict(id, "SCHEDULE_PAUSE").ok, false);
});

test("three batteries hit by strangers raise one attack alert", async () => {
  const r = room();
  for (const [i, id] of [R, S, IMRAN, "DL-ER-0421"].entries()) r.radio(id, { command: "switch_off", device: `phone-${i % 2}` });
  const a = r.alerts.filter((x) => x.kind === "attack");
  assert.equal(a.length, 1); assert.equal(a[0]!.packs.length, 4);
  assert.equal((await r.graph.campaigns(r.id, 0))[0]!.devices.length, 2);
});

test("removed battery: grace, stop, station sighting, inspection", async () => {
  const r = room(), id = "DL-ER-0424"; r.tamper(id);
  r.advance(1500); assert.equal(r.view(r.get(id))!.on, true);
  r.advance(600); assert.equal(r.view(r.get(id))!.on, false);
  assert.equal((await r.scan(id, STATIONS[3]!)).stolen, true);
  assert.equal((await r.graph.trace(r.id, id)).path.length, 1);
  assert.equal(r.clearTamper(id, false).ok, false);
  assert.equal(r.clearTamper(id, true).ok, true); assert.equal(r.view(r.get(id))!.on, true);
});

test("a leaked lender key is replaced across the fleet and commands still work", () => {
  const r = room(), out = r.rotateKey("lender");
  assert.equal(Object.values(out).filter((x) => x === "accepted").length, 22);
  assert.equal(r.restrict(R, "SCHEDULE_PAUSE").delivery, "accepted");
});

test("a room survives a restart, and its log still verifies", async () => {
  const db = await openStore(process.env.TEST_DATABASE_URL ?? "", ""), r = room("saveroom22"); r.restrict(R, "SCHEDULE_PAUSE"); r.advance(HOUR); await r.save(db);
  const q = (await Room.load(db, "saveroom22", trust()))!;
  assert.deepEqual(q.stateJson(), r.stateJson());
  assert.equal(q.audit.verify().ok, true);
  q.paid(R, 35000, "app", "t5"); await q.save(db);
  assert.equal((await Room.load(db, "saveroom22", trust()))!.audit.rows.length, q.audit.rows.length);
  await db.close();
});

test("two weeks of fleet time stay quick and the battery logs add up", () => {
  // CPU time, so a busy machine does not fail the test.
  const r = room(), t = process.cpuUsage(); r.advance(14 * DAY); const used = process.cpuUsage(t), ms = (used.user + used.system) / 1000;
  assert.ok(ms > 10 && ms < 6000, `${ms} ms`); console.log(`14 days: ${Math.round(ms)} ms of CPU`);
  assert.ok([...r.packs.values()].every((p) => p.logOk));
});

test("two servers hold the same fleet: the one with the old copy cannot overwrite the new one", async () => {
  const db = await openStore("", ""), first = Room.create("roomroom33", trust(), NOW); await Promise.all([first.save(db), first.save(db)]);
  const second = (await Room.load(db, "roomroom33", trust()))!; second.claimPaid("DL-ER-0412", "512345678901", 35000); await second.save(db);
  first.freeze(true, "old copy"); await assert.rejects(first.save(db), /another server/); assert.equal(first.stale, true);
  const now = (await Room.load(db, "roomroom33", trust()))!; assert.equal(now.stuck.length, 1, "kept over a restart"); assert.equal(now.frozen, null); assert.equal(now.audit.verify().ok, true);
  now.reportStolen("DL-ER-0412", ""); await now.save(db); const again = (await Room.load(db, "roomroom33", trust()))!; assert.equal(again.thefts.length, 1); assert.equal(again.registerJson().cases.length, 2);
  for (const r of [first, second, now, again]) r.dispose(); await db.close();
});
