import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryGraph } from "../src/graph.ts";
import { COMPENSATION, compensation, DAY, HOUR } from "../src/policy.ts";
import { AREAS, Room, STATIONS } from "../src/room.ts";
import { sha256 } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { sameNumbers } from "../src/voice.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { checkEvidence } from "../../web/checks.js";

const vault = new Vault("test-master-key-test-master-key-0"), NOW = 1_800_000_000;
const room = () => Room.create("roomroom22", vault, new MemoryGraph(), NOW);
const R = "DL-ER-0412", S = "DL-ER-0415", IMRAN = "DL-ER-0418";
const kinds = (r: Room, pack = R) => r.audit.rows.map((x) => JSON.parse(x.entry)).filter((x) => x.pack === pack).map((x) => x.kind);
const versions = (r: Room) => [...r.packs.values()].filter((p) => p.agent).map((p) => p.agent!.view().fwVersion);

test("good firmware goes out in groups and reaches every battery that is online", () => {
  const r = room(); r.get(R).mode = "park"; const o = r.startRollout("good");
  assert.deepEqual(o.waves.map((w) => w.length), [1, 4, 16]);
  assert.throws(() => r.startRollout("good"), /already running/);
  r.advance(12 * HOUR);
  assert.equal(r.rollout!.state, "done");
  assert.equal(versions(r).filter((v) => v === 2).length, 21); assert.equal(versions(r).filter((v) => v === 1).length, 1); // one is offline
  assert.equal([...r.packs.values()].every((p) => p.logOk), true);
});

for (const kind of ["crashes", "tampered"] as const) test(`firmware that ${kind === "crashes" ? "crashes" : "was changed on the way"} touches one battery and stops`, () => {
  const r = room(); r.startRollout(kind); r.advance(12 * HOUR);
  assert.equal(r.rollout!.state, "halted"); assert.equal(r.rollout!.stage, 0);
  assert.ok(versions(r).every((v) => v === 1), "every battery is back on, or never left, version 1");
  assert.equal(r.alerts.filter((a) => a.kind === "update").length, 1);
  const first = r.rollout!.waves[0]![0]!; assert.equal(r.view(r.get(first))!.on, true);
  r.startRollout("good"); r.get(R).mode = "park"; r.advance(12 * HOUR); assert.equal(r.rollout!.state, "done", "a fixed build can follow");
});

test("a battery on a ride never installs firmware", () => {
  const r = room(); for (const p of r.packs.values()) p.mode = "drive";
  r.startRollout("good"); r.advance(6 * HOUR);
  assert.ok(versions(r).every((v) => v === 1)); assert.equal(r.rollout!.state, "running");
});

test("overheating warns the driver once, refuses charging, and does not cut the ride", () => {
  const r = room(), p = r.get(R); p.overheat = true; p.soc = 20; r.advance(600);
  const v = r.view(p)!;
  assert.ok(v.hotAt); assert.equal(v.chargeOk, false); assert.equal(v.on, true); assert.ok(p.speed > 0);
  assert.equal(r.notices.filter((n) => n.what === "heat").length, 1); assert.match(r.notices.find((n) => n.what === "heat")!.text, /112/);
  p.mode = "park"; p.charging = true; const soc = p.soc; r.advance(600); assert.ok(p.soc <= soc, "no charge went in while hot");
  p.overheat = false; r.advance(4 * HOUR); assert.equal(r.view(p)!.hotAt, 0); assert.ok(p.soc > soc);
});

test("a promise lifts the limit, blocks new ones, and is allowed once in 30 days", () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE");
  assert.equal(r.promise(R, 35000, r.now + 9 * DAY).ok, false, "too far away for a rental");
  assert.equal(r.promise(R, 100, r.now + DAY).ok, false, "less than a day's rent");
  assert.ok(r.view(r.get(R))!.pauseAt);
  assert.equal(r.promise(R, 70000, r.now + 2 * DAY).ok, true);
  assert.equal(r.view(r.get(R))!.pauseAt, 0); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false);
  r.advance(2 * DAY + 60);
  assert.ok(kinds(r).includes("promise.broken")); assert.equal(r.get(R).loan.promise, null);
  assert.equal(r.promise(R, 70000, r.now + DAY).ok, false); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, true);
});

test("a promise paid in two parts is kept", () => {
  const r = room(); r.promise(R, 70000, r.now + 2 * DAY); r.paid(R, 35000, "app", "a");
  assert.equal(r.get(R).loan.promise!.amount, 35000); r.paid(R, 35000, "app", "b");
  assert.equal(r.get(R).loan.promise, null); assert.ok(kinds(r).includes("promise.kept"));
});

test("compensation: first hour free, started hours count, capped at the loan", () => {
  const loan = { ...room().get(R).loan, principal: 1000_00 }, c = (seconds: number, wrongful = false) => compensation({ loan, seconds, wrongful });
  assert.deepEqual([c(HOUR), c(HOUR + 1), c(3 * HOUR), c(99 * HOUR)], [0, COMPENSATION, 2 * COMPENSATION, 1000_00]);
  assert.deepEqual([c(0, true), c(1, true)], [0, COMPENSATION]);
});

test("power back three hours after payment: the driver is credited", () => {
  const r = room(); r.advance(300); const before = r.get(S).loan.paid;
  r.paid(S, 35000, "app", "t"); r.advance(3 * HOUR); r.setOnline(S, true);
  assert.equal(r.view(r.get(S))!.on, true); assert.equal(r.get(S).compensation, 2 * COMPENSATION);
  assert.equal(r.get(S).loan.paid, before + 35000 + 2 * COMPENSATION);
});

test("a backup code typed late is not the lender's delay", () => {
  const r = room(); r.advance(300); const p = r.paid(S, 35000, "code", "t"); r.advance(5 * HOUR);
  assert.equal(r.code(S, p.codes[0]!).accepted, true); assert.equal(r.get(S).compensation, 0);
});

test("a dispute the driver wins pays for the hours lost, once", () => {
  const r = room(); r.advance(300); r.advance(5 * HOUR); r.dispute(S, true, "driver"); r.advance(DAY); r.dispute(S, true, "driver");
  const won = r.dispute(S, false, "lender", true).compensation;
  assert.ok(won >= 5 * COMPENSATION && won <= 6 * COMPENSATION, String(won));
  assert.equal(r.dispute(S, false, "lender", true).compensation, 0);
});

test("fleet brake: three in a day at most here, and freezing takes planned limits back", () => {
  const r = room(), late = [...r.packs.values()].filter((p) => p.agent && p.loan.plan === "rental" && p.loan.consentAt && p.online && p.id !== "DL-ER-0427");
  for (const p of late) p.agent!.init({ id: p.id, ...r.provisioning(p.id), deviceSeed: Buffer.alloc(32, 1), now: r.now, creditUntil: r.now - 3 * DAY, grace: 7 * DAY });
  const ok = late.map((p) => r.restrict(p.id, "LIMP").ok);
  assert.equal(ok.filter(Boolean).length, 3); assert.deepEqual(ok.slice(0, 3), [true, true, true]);
  assert.equal(r.restrict(late[0]!.id, "LIMP").ok, true, "asking again for the same battery is not counted twice");
  assert.equal(r.freeze(true, "test").lifted, 3); assert.equal(r.restrict(late[0]!.id, "LIMP").ok, false);
  assert.equal(r.view(late[0]!)!.limpAt, 0); r.freeze(false, ""); assert.equal(r.restrict(late[0]!.id, "LIMP").ok, true);
});

test("on a loan the speed cap must run for a week before a pause", () => {
  const r = room(), p = r.get(IMRAN); r.restrict(IMRAN, "LIMP"); r.advance(9 * DAY);
  assert.equal(r.restrict(IMRAN, "SCHEDULE_PAUSE").ok, false, "only 43 days late");
  r.advance(14 * DAY); r.advance(4 * DAY);
  const d = r.restrict(IMRAN, "SCHEDULE_PAUSE"); assert.equal(d.ok, true, JSON.stringify(d.checks)); assert.equal(r.view(p)!.limited, true);
});

test("place: rough by default, area only without consent, exact and logged after a removal alarm", () => {
  const r = room(), p = r.get(R); r.advance(600);
  let j = r.packJson(p); assert.equal(j.place, "rough"); assert.equal(j.lat, Math.round(p.lat * 100) / 100);
  r.consent(R, "location", false); j = r.packJson(p); assert.deepEqual([j.place, j.lat, j.lng], ["area", ...AREAS[p.area]!]);
  assert.equal(kinds(r).includes("location.exact"), false);
  r.tamper(R); j = r.packJson(p); r.packJson(p); assert.deepEqual([j.place, j.lat], ["exact", p.lat]);
  assert.equal(kinds(r).filter((k) => k === "location.exact").length, 1);
});

test("taking back consent lifts a limit at once and blocks the next", () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE"); r.consent(R, "limits", false);
  assert.equal(r.view(r.get(R))!.pauseAt, 0); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false);
});

test("a station refuses a copied label and accepts the real battery", async () => {
  const r = room(); assert.deepEqual(await r.scan(R, STATIONS[0]!, true), { genuine: false, stolen: false });
  assert.equal(r.alerts.at(-1)!.kind, "copy"); assert.deepEqual(await r.scan(R, STATIONS[0]!), { genuine: true, stolen: false });
});

test("evidence: a true file passes, and each kind of forgery is caught", async () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE"); r.rotateKey("lender"); r.advance(DAY); r.paid(R, 35000, "app", "t"); r.restrict(IMRAN, "LIMP"); r.freeze(true, "x");
  const file = JSON.stringify(r.evidence(R)), key = vault.auditPublic(r.id).toString("hex"), fails = async (e: any, k?: string) => (await checkEvidence(e, k)).checks.filter((c: any) => c.ok === false).map((c: any) => c.what);
  assert.deepEqual(await fails(JSON.parse(file), key), []);
  assert.deepEqual(await fails(JSON.parse(file), "00".repeat(32)), ["The signing key is the one you expected"]);
  assert.doesNotMatch(file, /Imran|DL-ER-0418/, "nothing about another driver");
  const edited = JSON.parse(file); const own = edited.audit.rows.findIndex((x: any) => x.entry?.includes("decision.allowed")); edited.audit.rows[own].entry = edited.audit.rows[own].entry.replace(/"at":\d+/, '"at":1');
  assert.ok((await fails(edited)).includes("No log entry was changed, removed or reordered"));
  // A lender who rewrites the whole chain neatly still cannot sign its end, or drop what the battery counted.
  const rebuilt = JSON.parse(file); let prev = "0".repeat(64);
  rebuilt.audit.rows = rebuilt.audit.rows.filter((x: any) => !(x.entry?.includes('"pack.event"') && x.entry.includes('"command"'))).map((x: any, i: number) => (x.entry ? { entry: JSON.stringify({ ...JSON.parse(x.entry), seq: i + 1 }) } : x));
  for (const x of rebuilt.audit.rows) prev = sha256(prev + (x.entry ? sha256(x.entry) : x.digest));
  rebuilt.audit.head = prev;
  const f = await fails(rebuilt); assert.ok(f.includes("Mohar signed the end of this log") && f.includes("The log holds every event the battery counted"), f.join());
  // Even with Mohar's own audit key, the battery's count gives the missing events away.
  rebuilt.audit.signature = vault.signAudit(r.id, prev).toString("hex");
  assert.deepEqual(await fails(rebuilt), ["The log holds every event the battery counted"]);
});

test("a translation that changes a number is noticed", () => {
  assert.equal(sameNumbers("You owe 700 rupees in 5 days", "5 দিনে 700 টাকা"), true);
  assert.equal(sameNumbers("You owe 700 rupees in 5 days", "5 দিনে 7000 টাকা"), false);
  assert.equal(sameNumbers("You owe 700 rupees", "সাতশো টাকা"), false);
});

test("paid while the battery is offline: the driver hears the step that is left, and no new limit starts", () => {
  const r = room(); r.advance(300);
  assert.match(r.explain(S, "en").text, /off because rent is due/);
  const p = r.paid(S, 35000, "app", "t"); assert.match(p.receipt, /नेटवर्क नहीं है/);
  const waiting = r.explain(S, "en").text; assert.match(waiting, /payment is received.*Send over Bluetooth.*turns on/); assert.doesNotMatch(waiting, /as soon as you pay|You owe/);
  const d = r.restrict(S, "SCHEDULE_PAUSE"); assert.equal(d.ok, false); assert.equal(d.checks.find((c) => c.rule === "No payment on its way")!.ok, false);
  r.setOnline(S, true); assert.match(r.explain(S, "en").text, /^The battery is on\. Rent is paid/); assert.match(r.paid(S, 35000, "app", "u").receipt, /1 दिन जुड़/);
  r.setOnline(S, false); assert.match(r.paid(S, 35000, "code", "v").receipt, /कोड बैटरी पर डालें/);
});
