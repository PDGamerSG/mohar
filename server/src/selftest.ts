// Attacks a fresh battery agent on request and reports what happened. Protocol level only: no radio is involved.
// The areas follow the press description of the wireless BMS test in AIS-156 Amendment 5. This is not a certification.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PackAgent, RESULTS } from "./agent.ts";
import { cancel, DAY, NOTICE, payment, restrict, update, type Decision, type Loan } from "./policy.ts";
import type { Vault } from "./vault.ts";

export function selfTest(vault: Vault, rounds = 100) {
  const room = `test-${randomUUID()}`, id = "TEST-0001", now = 1_800_000_000, secret = vault.packSecret(room, id);
  const keys = (["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic(room, r));
  const loan: Loan = { plan: "rental", principal: 1e7, paid: 0, dailyRent: 35000, consentAt: 1, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0 }, fleet = { size: 1, limitedToday: 0, frozen: false };
  const pack = new PackAgent(), reset = (creditUntil = now + DAY) => pack.init({ id, keys, secret, deviceSeed: randomBytes(32), now, creditUntil, grace: NOTICE });
  const lift = cancel(id, "test") as Decision, credit = payment({ pack: id, loan, amount: 35000 })[0] as Decision;
  const pause = restrict({ pack: id, action: "SCHEDULE_PAUSE", loan, fleet, now, facts: { creditUntil: now - 3 * DAY, pauseAt: 0, limpAt: 0, released: false, tamperedAt: 0 } }) as Decision;
  const seal = (d: Decision, o = {}) => vault.seal(room, d, { counter: 1, issued: now, expires: now + 600, ...o });
  const rows: { area: string; attack: string; sent: number; accepted: number; example: string }[] = [];
  const run = (area: string, attack: string, one: (i: number) => number) => {
    let accepted = 0, last = 0;
    for (let i = 0; i < rounds; i++) { reset(); const r = one(i); if (r === 0 || !pack.view().on || pack.view().pauseAt) accepted++; last = r || last; }
    rows.push({ area, attack, sent: rounds, accepted, example: RESULTS[last]! });
  };
  try {
    run("Command injection", "Plain switch-off command, as in July 2026", () => pack.receive(Buffer.from("switch_off_discharge"), now));
    run("Command injection", "Command with an empty seal", () => pack.receive(Buffer.concat([seal(pause).subarray(0, 40), Buffer.alloc(64)]), now));
    run("Spoofing", "Command sealed with a stranger's key", () => pack.receive(vault.seal(`x-${room}`, pause, { counter: 1, issued: now, expires: now + 600 }), now));
    run("Spoofing", "Another battery's genuine command", () => pack.receive(seal(restrict({ pack: "TEST-0002", action: "SCHEDULE_PAUSE", loan, fleet, now, facts: { creditUntil: now - 3 * DAY, pauseAt: 0, limpAt: 0, released: false, tamperedAt: 0 } }) as Decision), now));
    run("Man in the middle", "Genuine pause with one byte changed", (i) => { const t = seal(pause); t[i % t.length]! ^= 1 + (i % 255); return pack.receive(t, now); });
    run("Replay", "Genuine command recorded and sent again", () => { const t = seal(lift); if (pack.receive(t, now)) throw new Error("genuine command refused"); return pack.receive(t, now + 1); });
    run("Replay", "Genuine pause sent after it expired", () => pack.receive(seal(pause), now + 601));
    run("Fuzzing", "Random bytes of random length", () => pack.receive(randomBytes(Math.floor(Math.random() * 256)), now));
    const image = randomBytes(5000), offer = update(id, 1, 2, createHash("sha512").update(image).digest().subarray(0, 32)) as Decision;
    run("Firmware", "Genuine offer, image changed on the way", (i) => {
      if (pack.receive(seal(offer), now)) throw new Error("genuine offer refused");
      const bad = Buffer.from(image); bad[i % bad.length]! ^= 1; pack.updateData(bad); return pack.updateEnd(now);
    });
    const old = update(id, 0, 1, Buffer.alloc(32)) as Decision;
    run("Firmware", "Properly sealed but older firmware", () => pack.receive(seal(old), now));
    // Denial of service: after a flood, a genuine payment must still work at once.
    reset(); for (let i = 0; i < 2000; i++) pack.receive(randomBytes(104), now);
    const after = pack.receive(seal(credit), now);
    rows.push({ area: "Denial of service", attack: "2,000 junk commands, then a genuine payment", sent: 2000, accepted: after === 0 ? 0 : 1, example: after === 0 ? "genuine payment still accepted" : "genuine payment blocked" });
    // Safety: a due stop during a ride.
    reset(now - 3 * DAY); let t = now, movingCut = false;
    for (let i = 0; i < 720; i++) if (!pack.tick(18, 9000, true, (t += 5))) movingCut = true;
    const stopped = t; while (pack.tick(0, 200, true, (t += 5)) && t - stopped < 600);
    const t0 = process.hrtime.bigint(); for (let i = 0; i < 200; i++) { reset(); pack.receive(seal(credit), now); }
    const ms = Number(process.hrtime.bigint() - t0) / 200 / 1e6;
    return {
      passed: rows.every((r) => r.accepted === 0) && !movingCut, rows,
      motion: { rideSeconds: 3600, cutWhileMoving: movingCut, cutAfterParkedSeconds: t - stopped },
      sealAndCheckMs: +ms.toFixed(2),
      notTested: ["Discoverability and pairing: these need a radio.", "Physical bypass of the battery's wiring."],
      note: "Run just now against the same agent code that builds for ESP32. A software self-test, not an AIS-156 certificate.",
    };
  } finally { pack.dispose(); }
}
