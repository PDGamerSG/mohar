import assert from "node:assert/strict";
import { test } from "node:test";
import { PROFILES } from "../src/agent.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { COMPENSATION, compensation, DAY, HOUR } from "../src/policy.ts";
import { AREAS, Room, STATIONS } from "../src/room.ts";
import { sha256 } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { sameNumbers } from "../src/voice.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { checkEvidence } from "../../web/checks.js";

const vault = new Vault("test-master-key-test-master-key-0"), guardian = new Guardian("test-guardian-key-test-guardian-0"), trust = () => ({ vault, guardian, graph: new MemoryGraph() }), NOW = 1_800_000_000;
const room = () => Room.create("roomroom22", trust(), NOW);
const R = "DL-ER-0412", S = "DL-ER-0415", IMRAN = "DL-ER-0418";
const kinds = (r: Room, pack = R) => r.audit.rows.map((x) => JSON.parse(x.entry)).filter((x) => x.pack === pack).map((x) => x.kind);
const versions = (r: Room) => [...r.packs.values()].filter((p) => p.agent).map((p) => p.agent!.view().fwVersion);

test("good firmware goes out in groups and reaches every battery that is online", () => {
  const r = room(); r.get(R).mode = "park"; const o = r.startRollout("good");
  assert.deepEqual(o.waves.map((w) => w.length), [1, 4, 16]);
  assert.throws(() => r.startRollout("good"), /already running/);
  r.advance(12 * HOUR);
  assert.equal(r.rollout!.state, "done");
  assert.equal(versions(r).filter((v) => v === 2).length, 21); assert.equal(versions(r).filter((v) => v === 1).length, 2); // one is offline, one keeps somebody breathing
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

test("an appeal the user wins pays for the hours lost, once", () => {
  const r = room(); r.advance(300); r.advance(5 * HOUR); const a = r.appeal(S, "paid", "Paid in cash"); r.advance(DAY); assert.equal(r.appeal(S), a, "asking again is the same appeal");
  const won = r.rule(a.id, "user", "The receipt is genuine.").compensation;
  assert.equal(won, Math.ceil((r.now - r.get(S).offSince!) / HOUR) * COMPENSATION, "from the moment it went off until the ruling");
  assert.throws(() => r.rule(a.id, "user", "again"), /decided already/);
});

test("fleet brake: three in a day at most here, and freezing takes planned limits back", () => {
  const r = room(), late = [...r.packs.values()].filter((p) => p.agent && p.loan.plan === "rental" && p.loan.consentAt && p.online && p.machine === "battery" && p.id !== "DL-ER-0427");
  for (const p of late) p.agent!.init({ id: p.id, ...r.provisioning(p.id), deviceSeed: vault.simulatedDeviceSeed(r.id, p.id), now: r.now, creditUntil: r.now - 3 * DAY, grace: 7 * DAY });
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
  const f = await fails(rebuilt); assert.ok(f.includes("Mohar signed the end of this log and the summary") && f.includes("The log holds every event the battery counted"), f.join());
  // Even with Mohar's own audit key, the battery's count gives the missing events away.
  const count = rebuilt.audit.rows.filter((x: any) => x.entry && JSON.parse(x.entry).pack === R).length; rebuilt.audit.entriesAboutThisMachine = count;
  rebuilt.audit.signature = vault.signAudit(r.id, prev, R, count, sha256(JSON.stringify({ loan: rebuilt.loan, state: rebuilt.state }))).toString("hex");
  const left = await fails(rebuilt); assert.ok(!left.includes("Mohar signed the end of this log and the summary") && left.includes("The log holds every event the battery counted"), left.join());
  // Hiding an entry as "about somebody else", dropping the battery's report, or changing the summary shows as well.
  const hidden = JSON.parse(file), h = hidden.audit.rows.findIndex((x: any) => x.entry?.includes("payment.captured")); hidden.audit.rows[h] = { digest: sha256(hidden.audit.rows[h].entry) };
  assert.deepEqual(await fails(hidden), ["Nothing about this battery is hidden"]);
  assert.deepEqual(await fails({ ...JSON.parse(file), packReport: null }), ["The battery's own signed report is in the file"]);
  const debt = JSON.parse(file); debt.loan.paid = 0; assert.deepEqual(await fails(debt), ["Mohar signed the end of this log and the summary"]);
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

test("a thief with every lender key: nothing stops now, and few pauses can be planned", async () => {
  const r = room(), d = r.drill();
  assert.equal(d.stoppedNow, 0); assert.deepEqual(d.alone, { "second signature missing": 22 });
  assert.ok(d.planned.length <= 3 && d.planned.every((id) => r.view(r.get(id))!.creditUntil < r.now - 2 * DAY), "only drivers who really are late");
  const e = await checkEvidence(JSON.parse(JSON.stringify(r.evidence(d.planned[0]!))));
  assert.ok(e.checks.some((c: any) => c.ok === false && c.what === "Every command the battery obeyed is in this log"), "the stolen key shows in the evidence");
  assert.equal(r.freeze(true, "drill over").lifted, d.planned.length);
});

test("the drill counts batteries that lost power, not the difference between on and off", () => {
  // Ramesh is stopped the proper way first. The thief's order carries a fresh notice, so his battery comes back on during the drill.
  const r = room(); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, true); r.get(R).mode = "park"; for (let i = 0; i < 96 && r.view(r.get(R))!.on; i++) r.advance(HOUR);
  assert.equal(r.view(r.get(R))!.on, false, "stopped before the drill"); const d = r.drill();
  assert.ok(d.planned.includes(R)); assert.equal(r.view(r.get(R))!.on, true, "a new stop needs a new notice"); assert.equal(d.stoppedNow, 0);
});

test("the company disappears: nothing is ever stopped again, even with its keys", () => {
  const r = room(); r.restrict(R, "SCHEDULE_PAUSE"); const g = r.companyGone(); assert.deepEqual(g, { told: 22, waiting: 1 });
  assert.equal(r.view(r.get(R))!.pauseAt, 0); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false); assert.equal(r.drill().planned.length, 0);
  r.advance(14 * DAY); r.advance(14 * DAY); assert.ok([...r.packs.values()].filter((p) => p.agent && p.online).every((p) => p.agent!.powered && !p.agent!.capped));
  r.setOnline(S, true); assert.equal(r.view(r.get(S))!.on, true, "and the stopped one is freed when it is heard from");
});

test("silence alone: no payment, no command, a month. Capped, never off", () => {
  const r = room(); for (const p of r.packs.values()) if (p.id !== S) { p.online = false; p.reachable = false; p.mode = "park"; }
  r.advance(14 * DAY); r.advance(14 * DAY);
  assert.ok([...r.packs.values()].filter((p) => p.agent && p.id !== S).every((p) => p.agent!.powered)); assert.equal(r.view(r.get(R))!.limited, true);
});

test("one stop, three kinds of battery: each waits for its own safe moment", () => {
  const r = room(), van = r.addCustom({ title: "School van", busyWord: "carrying children", profile: { ...PROFILES.battery, rest: 600, restInUse: 0, close: 14 * HOUR, workdays: true } }).id, ids = [R, van], at = ids.map((id) => { const d = r.restrict(id, "SCHEDULE_PAUSE"); assert.equal(d.ok, true, JSON.stringify(d.checks.filter((c) => !c.ok))); return r.view(r.get(id))!.pauseAt; });
  const care = r.restrict("DL-AM-0301", "SCHEDULE_PAUSE"); assert.equal(care.ok, false); assert.match(care.checks[0]!.detail, /No stop command exists/);
  r.get(R).mode = "jam"; r.get(van).mode = "drive";
  r.advance(Math.max(...at) - r.now + 600);
  assert.equal(r.view(r.get(van))!.on, true); assert.equal(r.packJson(r.get(van)).waits, "it is in use"); 
  r.get(van).mode = "park"; r.advance(DAY + 700); assert.equal(r.view(r.get(van))!.on, false);
  const off = r.audit.rows.map((x) => JSON.parse(x.entry)).filter((e) => e.kind === "pack.event" && e.data.event === "power off" && ids.includes(e.pack));
  for (const e of off) { const h = ((e.at + 19800) % DAY) / HOUR; assert.ok(h >= 10 && h < (e.pack === van ? 14 : 17), `${e.pack} at ${h}`); }
  assert.equal(r.view(r.get("DL-AM-0301"))!.on, true);
});

test("an appeal brings power back and holds. The lender can answer, and only the guardian can decide", () => {
  const r = room(); r.setOnline(S, true); assert.equal(r.view(r.get(S))!.on, false);
  const a = r.appeal(S, "amount", "I owe less"); assert.equal(r.view(r.get(S))!.on, true); assert.match(r.explain(S, "en").text, /guardian protects you/);
  assert.equal(r.restrict(S, "SCHEDULE_PAUSE").ok, false); assert.throws(() => r.rule(a.id, "lender", "fine"), /has not answered/);
  r.answerAppeal(S, "The ledger shows eight days."); assert.throws(() => r.answerAppeal(S, "And more"), /answered this already/);
  r.rule(a.id, "lender", "The ledger is right."); assert.equal(r.view(r.get(S))!.protectedUntil, 0); assert.equal(r.restrict(S, "SCHEDULE_PAUSE").ok, true);
  const again = r.appeal(S, "amount", "Still"); assert.equal(again.protects, false); assert.ok(r.view(r.get(S))!.pauseAt, "a second try within 30 days is heard, but does not stop the lender");
  r.rule(again.id, "user", "New proof."); assert.equal(r.view(r.get(S))!.pauseAt, 0); assert.equal(r.restrict(S, "SCHEDULE_PAUSE").ok, false, "two weeks to put the records right");
  r.advance(14 * DAY); r.advance(HOUR); assert.equal(r.restrict(S, "SCHEDULE_PAUSE").ok, true);
});

test("with the desk open, a person agrees to every limit, and even a thief has to wait for them", () => {
  const r = room(); r.setDesk(true);
  const d = r.restrict(R, "SCHEDULE_PAUSE"); assert.equal(d.ok, false); assert.match(d.checks.at(-1)!.detail, /on their desk/); r.restrict(R, "SCHEDULE_PAUSE"); assert.equal(r.book.asks.length, 1);
  assert.equal(r.view(r.get(R))!.pauseAt, 0); r.decideAsk(r.book.asks[0]!.id, false, "He is in hospital."); assert.equal(r.view(r.get(R))!.pauseAt, 0);
  r.restrict(R, "SCHEDULE_PAUSE"); r.advance(5 * HOUR); const ok = r.decideAsk(r.book.asks[0]!.id, true, ""); assert.equal(ok.ok, true); assert.ok(r.view(r.get(R))!.pauseAt >= r.now + 2 * DAY, "the notice counts from the yes");
  r.freeze(true, "x"); r.freeze(false, ""); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false, "one yes is good for one limit");
  assert.equal(r.drill().planned.length, 0); const id = r.book.asks.find((a) => a.pack === R)!.id; r.appeal(R, "paid", ""); assert.throws(() => r.decideAsk(id, true, ""), /no longer/);
});

test("medical need: protected at once for 30 days, once in half a year", () => {
  const r = room(), id = S; r.setOnline(S, true); r.restrict(id, "SCHEDULE_PAUSE"); r.medical(id);
  assert.equal(r.view(r.get(id))!.pauseAt, 0); assert.equal(r.restrict(id, "SCHEDULE_PAUSE").ok, false); assert.throws(() => r.medical(id), /180 days/);
});

test("a maker's own battery: declared once, then guarded like the rest", () => {
  const r = room(), profile = { busyActivity: 10, busyMa: 2000, rest: 900, restInUse: 0, open: 11 * HOUR, close: 16 * HOUR, notice: 3 * DAY, workdays: true, mayLimit: true, onlySlower: false };
  assert.throws(() => r.addCustom({ title: "x", busyWord: "busy", profile: { ...profile, notice: HOUR } }), /at least 48 hours/);
  const { id } = r.addCustom({ title: "Cargo loader", busyWord: "carrying goods", profile }), p = r.get(id), d = r.restrict(id, "SCHEDULE_PAUSE");
  assert.equal(d.ok, true, JSON.stringify(d.checks.filter((c) => !c.ok))); assert.equal(d.delivery, "accepted");
  const at = r.view(p)!.pauseAt; assert.ok(at - r.now >= 3 * DAY); r.advance(at - r.now + 600);
  assert.equal(r.view(p)!.on, true); assert.equal(r.packJson(p).waits, "it is in use"); p.mode = "jam"; r.advance(1800); assert.equal(r.view(p)!.on, true, "emptied, but the user has not finished");
  p.mode = "park"; r.advance(1200); assert.equal(r.view(p)!.on, false); r.paid(id, 40000, "app", "c"); assert.equal(r.view(p)!.on, true);
  const never = r.addCustom({ title: "School van", busyWord: "carrying children", profile: { ...profile, mayLimit: false } }); assert.equal(r.restrict(never.id, "SCHEDULE_PAUSE").ok, false);
  assert.equal(r.drill().stoppedNow, 0); assert.equal([...r.packs.values()].every((q) => q.logOk), true);
});

test("slower, never off: the lender, the guardian and the battery all refuse a full stop", () => {
  const r = room(), profile = { busyActivity: 10, busyMa: 2000, rest: 900, restInUse: 0, open: 11 * HOUR, close: 16 * HOUR, notice: 3 * DAY, workdays: true, mayLimit: true, onlySlower: true };
  const { id } = r.addCustom({ title: "Water carrier", busyWord: "carrying water", profile }), p = r.get(id); p.mode = "park";
  const no = r.restrict(id, "SCHEDULE_PAUSE"); assert.equal(no.ok, false); assert.match(no.checks.find((c) => !c.ok)!.detail, /never stopped/);
  assert.equal(r.restrict(id, "LIMP").ok, true); r.advance(6 * DAY); assert.equal(r.view(p)!.on, true); assert.equal(r.view(p)!.limited, true);
  r.paid(id, 40000 * 5, "app", "s"); assert.equal(r.view(p)!.limited, false);
  r.drill(); assert.equal(r.view(p)!.pauseAt, 0, "nor can a thief with the lender's keys");
});

test("the lender's four numbers: late, refused, wrong and time to restore", () => {
  const r = room(), n = () => r.stateJson().numbers; const before = n(); assert.deepEqual([before.refused, before.wrong, before.restore], [0, 0, null]); assert.ok(before.late >= 3);
  r.restrict("DL-AM-0301", "SCHEDULE_PAUSE"); assert.equal(n().refused, 1); assert.equal(n().asked, before.asked + 1);
  r.setOnline(S, true); const a = r.appeal(S, "paid"); r.rule(a.id, "user", "Receipt seen"); assert.equal(n().wrong, 1);
  const q = room(); q.advance(HOUR); q.paid(S, 35000, "app", "n"); q.advance(2 * HOUR); q.setOnline(S, true); assert.ok(q.stateJson().numbers.restore! >= 2 * HOUR);
});

test("evidence taken right after an action already holds that action", async () => {
  const r = room(), good = async () => (await checkEvidence(JSON.parse(JSON.stringify(r.evidence(R))))).checks.filter((c: any) => c.ok === false).map((c: any) => c.what);
  r.restrict(R, "SCHEDULE_PAUSE"); assert.deepEqual(await good(), []);
  const a = r.appeal(R, "paid"); assert.deepEqual(await good(), []); r.rule(a.id, "user", "Receipt seen"); assert.deepEqual(await good(), []);
});

test("charging blocked: the gentlest limit. It drives on, will not charge, and a payment ends it", () => {
  const r = room(), p = r.get(R), d = r.restrict(R, "NO_CHARGE"); assert.equal(d.ok, true, JSON.stringify(d.checks.filter((c) => !c.ok))); assert.equal(d.delivery, "accepted");
  assert.equal(r.restrict("DL-AM-0301", "NO_CHARGE").ok, false);
  p.mode = "drive"; const at = r.view(p)!.chargeAt; assert.ok(at >= r.now + 2 * DAY); assert.match(r.explain(R, "en").text, /charging will be blocked, but it keeps running/);
  r.advance(at - r.now + 600); assert.equal(r.view(p)!.on, true); assert.equal(r.view(p)!.noCharge, true); assert.equal(r.get(R).speed > 0, true, "it is still on the road");
  assert.ok(r.notices.some((n) => n.pack === R && n.what === "charge" && /keeps running/.test(n.en))); p.mode = "park"; p.soc = 20; r.advance(600); assert.equal(p.agent!.chargeOk, false); assert.ok(p.soc <= 20);
  r.paid(R, 70000, "app", "c"); r.advance(600); assert.equal(r.view(p)!.noCharge, false); assert.equal(p.agent!.chargeOk, true); assert.ok(p.soc > 20);
});

test("a dispute, a freeze and the guardian's word all lift a charging block", async () => {
  const r = room(); r.restrict(R, "NO_CHARGE"); r.appeal(R, "paid"); assert.equal(r.view(r.get(R))!.chargeAt, 0);
  const q = room(); q.restrict(R, "NO_CHARGE"); assert.equal(q.freeze(true, "x").lifted, 1); assert.equal(q.view(q.get(R))!.chargeAt, 0);
  const e = await checkEvidence(JSON.parse(JSON.stringify(q.evidence(R)))); assert.deepEqual(e.checks.filter((c: any) => c.ok === false), []);
});

test("days that do not count: a broken battery stops the rent, until a technician repaired it", () => {
  const r = room(), p = r.get(R), before = r.view(p)!.creditUntil, owed = p.loan.paid; const a = r.appeal(R, "fault", "It will not start", 2);
  assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false); assert.equal(r.workJson().jobs.find((j) => j.pack === R)!.what, "fault"); r.advance(4 * DAY);
  r.visit({ id: "f1", pack: R, inspected: true, note: "New cable", at: 1 }); assert.equal(r.workJson().jobs.some((j) => j.pack === R), false);
  const m = r.deskJson().appeals[0]!.machine!; assert.equal(m.broken!.days, 4); assert.throws(() => r.rule(a.id, "user", "Repaired", 40), /between 1 and 31/); r.rule(a.id, "user", "Broken for four days", 4);
  assert.ok(r.view(p)!.creditUntil >= r.now + 4 * DAY - 60 && r.view(p)!.creditUntil > before); assert.equal(p.loan.paid, owed, "nothing is forgiven"); assert.equal(p.loan.excused, 4); assert.equal(p.compensation, 0);
  const b = r.appeal(IMRAN, "ill", ""); assert.throws(() => r.rule(b.id, "lender", "no"), /has not answered/); r.answerAppeal(IMRAN, "No doctor's note"); r.rule(b.id, "lender", "No proof"); assert.equal(r.get(IMRAN).loan.excused ?? 0, 0);
});

test("a flood protects a whole area at once; a payment outage stops limits but not the rent", async () => {
  const r = room(), here = r.get(R).area; r.restrict(R, "SCHEDULE_PAUSE"); const until = r.view(r.get(R))!.creditUntil, far = [...r.packs.values()].find((p) => p.agent && p.area !== here)!;
  const x = r.protectArea(here, "flood", 2); assert.ok(x.machines >= 3); assert.equal(r.view(r.get(R))!.pauseAt, 0); assert.ok(r.view(r.get(R))!.creditUntil > until); assert.equal(r.view(far)!.protectedUntil, 0); assert.ok(x.waiting >= 1, "Sunita has no network and hears it later");
  const q = room(), was = q.view(q.get(R))!.creditUntil; q.protectArea("everywhere", "payments down", 1); assert.equal(q.view(q.get(R))!.creditUntil, was); assert.equal(q.restrict(R, "NO_CHARGE").ok, false); assert.equal(q.drill().planned.length, 0);
  q.advance(DAY); q.advance(HOUR); assert.equal(q.restrict(R, "NO_CHARGE").ok, true); assert.throws(() => q.protectArea("Atlantis", "flood", 1), /No battery there/);
  const e = await checkEvidence(JSON.parse(JSON.stringify(r.evidence(R)))); assert.deepEqual(e.checks.filter((c: any) => c.ok === false), []);
});

test("cash: the driver is credited at the receipt, part payments add up, and a repeated receipt counts once", () => {
  const r = room(), p = r.get(R), paid = p.loan.paid, one = r.takeCash({ id: "c1", pack: R, amount: 20000 }); assert.equal(one.days, 0); assert.equal(p.loan.carry, 20000, "200 rupees buy no day yet, and are not lost");
  const two = r.takeCash({ id: "c2", pack: R, amount: 20000 }); assert.equal(two.days, 1); assert.equal(p.loan.carry, 5000); assert.equal(r.takeCash({ id: "c2", pack: R, amount: 20000 }).again, true); assert.equal(p.loan.paid, paid + 40000);
  assert.ok(r.view(p)!.creditUntil > r.now); assert.equal(r.stateJson().cash.held, 40000); assert.equal(r.settleCash("A-7").amount, 40000); assert.throws(() => r.settleCash("A-7"), /holds no cash/);
  assert.ok(r.notices.some((n) => n.what === "cash" && /400|200/.test(n.en))); assert.throws(() => r.takeCash({ id: "c3", pack: R, amount: 90_00_000 }), /left to pay/);
});

test("an agent's visit is announced a day ahead with a code, never at the door of somebody the guardian protects", () => {
  const r = room(), v = r.planVisit(R), h = ((v.from + 19800) % DAY) / HOUR; assert.equal(h, 8); assert.equal((v.until - v.from) / HOUR, 11); assert.ok(v.from - r.now >= 8 * HOUR); assert.match(r.notices.at(-1)!.en, new RegExp(`right code is ${v.code}`)); assert.equal(r.planVisit(R), v);
  r.appeal(R, "ill", ""); assert.equal(r.collectJson().list.find((c) => c.pack === R)!.leave, true); assert.equal(r.collectJson().list.some((c) => c.pack === "DL-AM-0301"), false, "nobody collects from an ambulance");
});

test("papers: a closing certificate only when all is paid, a record with facts, and the papers still owed", () => {
  const r = room(), p = r.get(R); assert.throws(() => r.closing(R), /not fully paid/); const rec = JSON.parse(Buffer.from(r.record(R).split("d=")[1]!.split("&")[0]!, "base64url").toString()); assert.equal(rec.kind, "record"); assert.equal(rec.until - rec.issued, 30 * DAY);
  r.paid(R, p.loan.principal - p.loan.paid, "app", "last"); assert.equal(r.view(p)!.released, true); assert.match(r.closing(R), /^\/paper#d=/); assert.ok(r.packJson(p).closedAt); r.papersGiven(R); assert.ok(r.packJson(p).papersAt); assert.throws(() => r.takeCash({ id: "z", pack: R, amount: 100 }), /fully paid/);
});

test("money stuck at a bank: believed at once, counted once, and the bank's answer decides", async () => {
  const r = room(), p = r.get(R), paid = p.loan.paid, U = "512345678901"; r.restrict(R, "SCHEDULE_PAUSE"); assert.ok(r.view(p)!.pauseAt);
  const x = r.claimPaid(R, U, 35000); assert.equal(x.protects, true); assert.equal(r.view(p)!.pauseAt, 0, "the planned stop is gone"); assert.equal(r.restrict(R, "SCHEDULE_PAUSE").ok, false); assert.equal(p.loan.paid, paid, "a claim is not a payment");
  assert.equal(r.claimPaid(R, U, 35000), x, "sent twice, kept once"); assert.throws(() => r.claimPaid(IMRAN, U, 35000), /another battery/);
  assert.equal(r.bankAnswer(x.id, true).days, 1); assert.equal(p.loan.paid, paid + 35000); assert.ok(r.view(p)!.creditUntil > r.now); assert.equal(r.view(p)!.protectedUntil <= r.now, true); assert.throws(() => r.bankAnswer(x.id, true), /already/); assert.equal(r.claimPaid(R, U, 35000).state, "arrived"); assert.equal(p.loan.paid, paid + 35000);
  const e = await checkEvidence(JSON.parse(JSON.stringify(r.evidence(R)))); assert.deepEqual(e.checks.filter((c: any) => c.ok === false), []);
});

test("money stuck at a bank: sent back, never found, and no endless protection", () => {
  const r = room(), p = r.get(R), a = r.claimPaid(R, "512345678901", 35000); r.bankAnswer(a.id, false); assert.match(r.notices.at(-1)!.en, /sent the money back/); assert.throws(() => r.claimPaid(R, "512345678901", 35000), /pay again/);
  assert.equal(r.restrict(R, "NO_CHARGE").ok, true, "the lender may go on"); const b = r.claimPaid(R, "512345678902", 35000); assert.equal(b.protects, true); assert.equal(r.view(p)!.chargeAt, 0);
  r.advance(5 * DAY + HOUR); assert.equal(b.state, "silent"); assert.match(r.notices.findLast((n) => n.what === "bank")!.en, /did not answer/); assert.ok(r.view(p)!.protectedUntil <= r.now);
  const c = r.claimPaid(R, "512345678903", 35000); assert.equal(c.protects, false, "third in a month"); assert.equal(r.restrict(R, "NO_CHARGE").ok, true); const paid = p.loan.paid; r.bankAnswer(b.id, true); assert.equal(p.loan.paid, paid + 35000, "late money still counts");
});

test("stolen: a case with sightings and a paper, no way to stop or to dodge, and the days go to the guardian", async () => {
  const r = room(), p = r.get(R), x = r.reportStolen(R, "Gone from the stand"); assert.equal(r.reportStolen(R, "again"), x); assert.equal(r.view(p)!.on, true, "a report switches nothing off"); assert.equal(r.restrict(R, "NO_CHARGE").ok, true, "and blocks no limit");
  assert.equal(r.packJson(p).place, "exact"); assert.equal(r.collectJson().list.find((c) => c.pack === R)!.leave, true); assert.equal(r.passport(R, new Uint8Array(32)).reportedStolen, true); assert.equal(r.passport(S, new Uint8Array(32)).reportedStolen, false);
  assert.equal((await r.scan(R, STATIONS[0]!)).stolen, true); assert.equal((await r.scan(R, STATIONS[1]!, true)).genuine, false); assert.equal(x.seen.length, 1, "a copy with the same label is no sighting"); r.theftFir(R, "FIR 214/2026");
  const file = JSON.parse(Buffer.from(r.theftFile(R).split("d=")[1]!.split("&")[0]!, "base64url").toString()); assert.equal(file.fir, "FIR 214/2026"); assert.equal(file.seen.length, 1); assert.doesNotMatch(JSON.stringify(file), /loan|paid|principal/);
  r.advance(3 * DAY - 60); assert.deepEqual(r.theftBack(R), { days: 3, asked: true }); assert.equal(r.packJson(p).theft, null); assert.throws(() => r.theftBack(R), /No theft/); assert.notEqual(r.packJson(p).place, "exact");
  const a = r.deskJson().appeals[0]!; assert.equal(a.reason, "stolen"); assert.match(a.words, /214/); r.rule(a.id, "user", "Police number seen", 3); assert.equal(p.loan.excused, 3);
  const e = await checkEvidence(JSON.parse(JSON.stringify(r.evidence(R)))); assert.deepEqual(e.checks.filter((c: any) => c.ok === false), []);
});

test("the complaints register writes itself: owner, date, late or not, and the lender cannot tidy it", () => {
  const r = room(), rows = () => r.registerJson().cases, of = (k: string) => rows().filter((c) => c.kind === k); assert.deepEqual(rows(), []);
  const a = r.appeal(R, "paid"), x = r.claimPaid(IMRAN, "512345678901", 35000); r.appeal(S, "fault", "", 2); r.reportStolen(R, ""); assert.equal(rows().length, 7); assert.equal(rows().every((c) => !c.late), true); assert.equal(of("payment")[0]!.due, x.until); assert.equal(of("theft")[0]!.due, null);
  r.advance(3 * DAY); assert.equal(of("answer").every((c) => c.late), true); assert.equal(of("decision").some((c) => c.late), false); assert.equal(r.packJson(r.get(R)).waiting.filter((c) => c.late).length, 1);
  r.answerAppeal(R, "Paid, sorry"); r.rule(a.id, "user", "Receipt seen"); const done = of("answer").find((c) => c.pack === R)!; assert.ok(done.closed); assert.equal(done.late, true, "answered, but late, and it stays late"); assert.equal(of("decision").find((c) => c.pack === R)!.late, false);
  r.bankAnswer(x.id, true); assert.equal(of("payment")[0]!.outcome, "Arrived and counted"); const p = r.get(R); r.paid(R, p.loan.principal - p.loan.paid, "app", "last"); r.advance(31 * DAY); r.advance(14 * DAY); r.advance(5 * DAY); assert.equal(of("papers")[0]!.late, true, "30 days for the papers"); r.papersGiven(R); assert.ok(of("papers")[0]!.closed);
});
