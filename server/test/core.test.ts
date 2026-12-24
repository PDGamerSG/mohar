import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BLIND, chain, FAULTS, PackAgent, profileFault, profileHash, PROFILES, RESULTS, ZERO_HEAD, type Profile } from "../src/agent.ts";
import { cancel, DAY, daytime, HOUR, isDecision, payment, restrict, warningsDue, type Decision, type Loan } from "../src/policy.ts";
import { selfTest } from "../src/selftest.ts";
import { Guardian, newBook } from "../src/guardian.ts";
import { AuditLog, openStore, verifyChain } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
import { status, warning } from "../src/words.ts";

const vault = new Vault("test-master-key-test-master-key-0"), now = 1_800_000_000;
const loan = (o: Partial<Loan> = {}): Loan => ({ plan: "rental", principal: 100000, paid: 0, dailyRent: 35000, consentAt: 1, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0, ...o });
const fleet = { size: 24, limitedToday: 0, frozen: false };
const facts = (daysLate: number, o = {}) => ({ creditUntil: now - daysLate * DAY, pauseAt: 0, limpAt: 0, released: false, tamperedAt: 0, ...o });

test("the vault refuses anything the rules engine did not make", () => {
  const real = cancel("P", "x") as Decision;
  assert.ok(isDecision(real));
  assert.throws(() => vault.seal("r", { ...real }, { counter: 1, issued: now, expires: now + 1 }), /rules engine/);
  assert.throws(() => vault.seal("r", { ok: true, pack: "P", role: "lender", action: "SCHEDULE_PAUSE", value: 1, checks: [] }, { counter: 1, issued: now, expires: now + 1 }), /rules engine/);
});

test("rules: gates, consent, dispute, release", () => {
  const go = (action: "LIMP" | "SCHEDULE_PAUSE", f = facts(0), l = loan()) => restrict({ pack: "P", action, facts: f, loan: l, fleet, now }).ok;
  assert.equal(go("SCHEDULE_PAUSE", facts(1)), false);
  assert.equal(go("SCHEDULE_PAUSE", facts(2)), true);
  const l = loan({ plan: "loan" });
  assert.equal(go("LIMP", facts(29), l), false);
  assert.equal(go("LIMP", facts(30), l), true);
  assert.equal(go("SCHEDULE_PAUSE", facts(59), l), false);
  assert.equal(go("SCHEDULE_PAUSE", facts(60), l), false); // the speed cap has to be tried first
  assert.equal(go("SCHEDULE_PAUSE", facts(60, { limpAt: now - 6 * DAY }), l), false);
  assert.equal(go("SCHEDULE_PAUSE", facts(60, { limpAt: now - 7 * DAY }), l), true);
  assert.equal(go("SCHEDULE_PAUSE", facts(9), loan({ consentAt: null })), false);
  assert.equal(go("SCHEDULE_PAUSE", facts(9), loan({ disputeOpen: true })), false);
  assert.equal(go("SCHEDULE_PAUSE", facts(9, { released: true })), false);
});

test("a limit starts in Indian daytime and never inside 48 hours", () => {
  for (let h = 0; h < 24; h++) {
    const t = now + h * HOUR, d = restrict({ pack: "P", action: "SCHEDULE_PAUSE", facts: { ...facts(0), creditUntil: t - 3 * DAY }, loan: loan(), fleet, now: t }) as Decision;
    const ist = ((d.value + 19800) % DAY) / HOUR;
    assert.ok(ist >= 10 && ist <= 17, `hour ${ist}`);
    assert.ok(d.value - t > 2 * DAY && d.value - t < 3.1 * DAY);
    assert.equal(daytime(d.value), d.value);
  }
});

test("money: whole days only, and the last instalment releases", () => {
  assert.equal(payment({ pack: "P", loan: loan(), amount: 34999 })[0]!.ok, false);
  assert.equal((payment({ pack: "P", loan: loan(), amount: 70000 })[0] as Decision).value, 2 * DAY);
  assert.deepEqual(payment({ pack: "P", loan: loan({ paid: 100000 }), amount: 35000 }).map((d) => d.action), ["ADD_CREDIT", "RELEASE"]);
  assert.deepEqual(payment({ pack: "P", loan: loan({ paid: 100000 }), amount: 5000 }).map((d) => [d.ok, d.action]), [[true, "RELEASE"]], "a small last instalment is not rounded up");
});

test("warnings at 48, 24 and 2 hours, once each", () => {
  const at = now + 50 * HOUR;
  assert.deepEqual(warningsDue(at, now, []), []);
  assert.deepEqual(warningsDue(at, at - 47 * HOUR, []), [48]);
  assert.deepEqual(warningsDue(at, at - 47 * HOUR, [48]), []);
  assert.deepEqual(warningsDue(at, at - 1 * HOUR, [48, 24]), [2]);
  assert.deepEqual(warningsDue(at, at, []), []);
});

test("cloud and battery agree on seals, codes and the log chain", () => {
  const id = "DL-ER-0412", keys = [...(["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic("r", r)), Buffer.alloc(32, 9)], secret = vault.packSecret("r", id);
  const p = new PackAgent().init({ id, keys, secret, deviceSeed: Buffer.alloc(32, 7), now, creditUntil: now, grace: 0 });
  const pay = payment({ pack: id, loan: loan(), amount: 35000 })[0] as Decision;
  assert.equal(RESULTS[p.receive(vault.seal("r", pay, { counter: 1, issued: now, expires: now + 60 }), now)], "accepted");
  assert.equal(p.view().creditUntil, now + DAY);
  for (let i = 1; i <= 20; i++) assert.equal(p.code(Number(vault.shortCode("r", id, i)), now), 0, `code ${i}`);
  assert.equal(RESULTS[p.receive(vault.seal("other-room", pay, { counter: 2, issued: now, expires: now + 60 }), now)], "bad seal");
  const v = p.view(), ev = p.eventsAfter(0, v.logSeq);
  assert.equal(ev.length, 22);
  assert.equal(chain(ZERO_HEAD, ev), v.logHead);
  assert.notEqual(chain(ZERO_HEAD, ev.toSpliced(3, 1)), v.logHead);
  assert.notEqual(chain(ZERO_HEAD, ev.with(21, { ...ev[21]!, result: 0 })), v.logHead);
  const flash = p.save(), q = new PackAgent().load(flash);
  assert.deepEqual(q.view(), v);
  p.dispose(); q.dispose();
});

test("audit log: an edit, a gap or a swap is found", () => {
  const log = new AuditLog("roomroom22");
  for (let i = 0; i < 10; i++) log.add(now + i, "k", "P", { i });
  assert.equal(log.verify().ok, true);
  assert.equal(verifyChain(log.rows.with(4, { ...log.rows[4]!, entry: log.rows[4]!.entry.replace('"i":4', '"i":5') })).brokenAt, 5);
  assert.equal(verifyChain(log.rows.toSpliced(4, 1)).ok, false);
  assert.equal(verifyChain(log.rows.with(3, log.rows[4]!)).ok, false);
});

test("the guardian: believes the battery, keeps its own count, and never limits anyone alone", () => {
  const g = new Guardian("test-guardian-key-test-guardian-0"), keys = [...(["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic("g", r)), g.publicKey("g")], book = newBook(), at = daytime(now + 49 * HOUR);
  const make = (i: number, late: number) => { const p = new PackAgent().init({ id: `G-${i}`, keys, secret: Buffer.alloc(32), deviceSeed: Buffer.alloc(32, i + 1), now, creditUntil: now - late * DAY, grace: 0 }); g.enrol(book, `G-${i}`, p.deviceKey(), PROFILES.battery, "rental"); return p; };
  const packs = Array.from({ length: 6 }, (_, i) => make(i, i === 5 ? 0 : 3)), thief = (i: number, value = at, issued = now) => vault.sealAsThief("g", `G-${i}`, "SCHEDULE_PAUSE", value, { counter: 1, issued, expires: now + DAY });
  const why = (r: { checks: { rule: string; ok: boolean }[] }) => r.checks.filter((c) => !c.ok).map((c) => c.rule);
  assert.deepEqual(why(g.cosign("g", book, thief(5), packs[5]!.status(), now)), ["The battery itself says 2 days unpaid"]);
  assert.match(why(g.cosign("g", book, thief(0), packs[1]!.status(), now))[0]!, /signed by the battery itself/, "another battery's report does not count");
  const forged = packs[5]!.status(); forged.report.writeUInt32LE(now - 9 * DAY, 26);
  assert.match(why(g.cosign("g", book, thief(5), forged, now))[0]!, /signed by the battery itself/, "nor does an edited one");
  assert.deepEqual(why(g.cosign("g", book, thief(0, now + 47 * HOUR), packs[0]!.status(), now)), ["48 hours, and at an hour when help is near"]);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => g.cosign("g", book, thief(i), packs[i]!.status(), now).ok), [true, true, true, false, false], "three a day");
  const signed = g.cosign("g", book, thief(0), packs[0]!.status(), now).token!; assert.equal(RESULTS[packs[0]!.receive(signed, now)], "accepted");
  assert.throws(() => g.help("g", book, "nobody", "RELEASE", 0, now), /does not know/);
  assert.equal(RESULTS[packs[0]!.receive(g.help("g", book, "G-0", "PROTECT", now + DAY, now), now)], "accepted"); assert.equal(packs[0]!.view().pauseAt, 0);
  assert.equal(g.enrol(book, "G-0", Buffer.alloc(32), PROFILES.battery, "rental"), false, "a second key for the same number is refused");
  for (const p of packs) p.dispose();
});

const cold: Profile = { busyActivity: 10, busyMa: 2000, rest: 900, restInUse: 0, open: 11 * HOUR, close: 16 * HOUR, notice: 3 * DAY, workdays: true, mayLimit: true, onlySlower: false };

test("a declared profile: the C floor holds, and the hash is the same in C and here", () => {
  for (const p of Object.values(PROFILES)) assert.equal(profileFault(p), 0);
  assert.equal(profileFault(cold), 0);
  const bad: [Partial<Profile>, RegExp][] = [[{ busyActivity: 0 }, /more than zero/], [{ rest: 30 }, /at least 2 minutes/], [{ restInUse: 600 }, /at least 30 minutes/], [{ open: 0, close: DAY }, /between 10:00 and 17:00/], [{ notice: HOUR }, /at least 48 hours/], [{ busyActivity: BLIND, busyMa: BLIND }, /cannot sense use/]];
  for (const [o, why] of bad) assert.match(FAULTS[profileFault({ ...cold, ...o })]!, why);
  assert.equal(profileFault({ ...cold, notice: HOUR, mayLimit: false }), 0, "a battery that is never stopped needs no floor");
  const make = (kind: "custom" | "care", profile: Profile) => new PackAgent().init({ id: "C-1", keys: Array(5).fill(Buffer.alloc(32)), secret: Buffer.alloc(32), deviceSeed: Buffer.alloc(32, 9), now, creditUntil: now, grace: 0, kind, profile });
  const a = make("custom", cold);
  assert.deepEqual(a.profile(), { profile: cold, hash: profileHash(cold) }); assert.equal(a.status().report.toString("hex", 62), profileHash(cold)); assert.equal(a.passport().report.toString("hex", 66), profileHash(cold));
  a.dispose();
  assert.throws(() => make("care", cold), /already lives by other rules/);
});

test("the guardian signs nothing for a battery that swapped its safety profile", () => {
  const g = new Guardian("test-guardian-key-test-guardian-0"), book = newBook(), keys = [...(["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic("g", r)), g.publicKey("g")];
  const a = new PackAgent().init({ id: "C-2", keys, secret: Buffer.alloc(32), deviceSeed: Buffer.alloc(32, 9), now, creditUntil: now - 9 * DAY, grace: 0, kind: "custom", profile: { ...cold, rest: 120 } });
  g.enrol(book, "C-2", a.deviceKey(), cold, "rental");
  const t = vault.sealAsThief("g", "C-2", "SCHEDULE_PAUSE", daytime(now + 73 * HOUR, cold), { counter: 1, issued: now, expires: now + DAY });
  assert.deepEqual(g.cosign("g", book, t, a.status(), now).checks.filter((c) => !c.ok).map((c) => c.rule), ["It still runs the safety profile it was built with"]);
  a.dispose();
});

test("live self-test passes and does not leak slots", () => {
  for (let i = 0; i < 3; i++) {
    const r = selfTest(vault, 30);
    assert.equal(r.passed, true, JSON.stringify(r.rows));
    assert.equal(r.motion.cutAfterParkedSeconds, 120);
  }
});

test("driver sentences carry the right numbers", () => {
  assert.match(warning("hi", { name: "Ramesh", hours: 24, what: "pause", due: 70000, daily: 35000 }), /700 रुपये.*350 रुपये/);
  const f = { ...facts(3), on: false, limited: false, stopAt: now - 1, capAt: 0, emergencyUntil: 0, emergencyNext: 0, protectedUntil: 0, waits: 0 };
  assert.match(status("en", { facts: f, loan: loan(), now }), /off because rent is due.*350 rupees.*four free hours/);
});

test("the database folder is made, also when its parent is missing, as on a fresh clone with .env.example", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "mohar-")); t.after(() => rmSync(base, { recursive: true, force: true }));
  const db = await openStore("", join(base, "data", "pg"));
  assert.equal(db.kind, "embedded postgres (file)");
  await db.close();
});
