import assert from "node:assert/strict";
import { test } from "node:test";
import { chain, PackAgent, RESULTS, ZERO_HEAD } from "../src/agent.ts";
import { cancel, DAY, daytime, HOUR, isDecision, payment, restrict, warningsDue, type Decision, type Loan } from "../src/policy.ts";
import { selfTest } from "../src/selftest.ts";
import { AuditLog, verifyChain } from "../src/store.ts";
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
  const id = "DL-ER-0412", keys = (["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic("r", r)), secret = vault.packSecret("r", id);
  const p = new PackAgent().init({ id, keys, secret, deviceSeed: Buffer.alloc(32, 7), now, creditUntil: now, grace: 0 });
  const pay = payment({ pack: id, loan: loan(), amount: 35000 })[0] as Decision;
  assert.equal(RESULTS[p.receive(vault.seal("r", pay, { counter: 1, issued: now, expires: now + 60 }), now)], "accepted");
  assert.equal(p.view().creditUntil, now + DAY);
  for (let i = 1; i <= 20; i++) assert.equal(p.code(Number(vault.shortCode("r", id, i)), now), 0, `code ${i}`);
  assert.equal(RESULTS[p.receive(vault.seal("other-room", pay, { counter: 2, issued: now, expires: now + 60 }), now)], "bad seal");
  const v = p.view(), ev = p.eventsAfter(0, v.logSeq);
  assert.equal(ev.length, 22);
  assert.equal(chain(ZERO_HEAD, ev, secret), v.logHead);
  assert.notEqual(chain(ZERO_HEAD, ev.toSpliced(3, 1), secret), v.logHead);
  assert.notEqual(chain(ZERO_HEAD, ev.with(21, { ...ev[21]!, result: 0 }), secret), v.logHead);
  const flash = p.save(), q = new PackAgent().load(flash);
  assert.deepEqual(q.view(), v);
  p.dispose(); q.dispose();
});

test("audit log: an edit, a gap or a swap is found", () => {
  const log = new AuditLog();
  for (let i = 0; i < 10; i++) log.add(now + i, "k", "P", { i });
  assert.equal(log.verify().ok, true);
  assert.equal(verifyChain(log.rows.with(4, { ...log.rows[4]!, entry: log.rows[4]!.entry.replace('"i":4', '"i":5') })).brokenAt, 5);
  assert.equal(verifyChain(log.rows.toSpliced(4, 1)).ok, false);
  assert.equal(verifyChain(log.rows.with(3, log.rows[4]!)).ok, false);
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
  const f = { ...facts(3), on: false, limited: false, stopAt: now - 1, emergencyUntil: 0, emergencyNext: 0 };
  assert.match(status("en", { facts: f, loan: loan(), now }), /off because rent is due.*350 rupees.*four free hours/);
});
