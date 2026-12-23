// Attacks a fresh battery agent on request and reports what happened. Protocol level only: no radio is involved.
// The areas follow the wireless BMS tests in AIS-156 Amendment 5, clause 6.12.5. This is not a certification.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { PackAgent, PROFILES, RESULTS } from "./agent.ts";
import { Guardian, newBook } from "./guardian.ts";
import { cancel, DAY, NOTICE, payment, restrict, rotate, update, type Decision, type Loan } from "./policy.ts";
import type { Vault } from "./vault.ts";

export function selfTest(vault: Vault, rounds = 100) {
  const room = `test-${randomUUID()}`, id = "TEST-0001", now = 1_800_000_000, secret = vault.packSecret(room, id);
  const guardian = new Guardian(randomBytes(32).toString("hex")), keys = [...(["payments", "lender", "service", "root"] as const).map((r) => vault.issuerPublic(room, r)), guardian.publicKey(room)];
  const loan: Loan = { plan: "rental", principal: 1e7, paid: 0, dailyRent: 35000, consentAt: 1, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0 }, fleet = { size: 1, limitedToday: 0, frozen: false };
  const pack = new PackAgent(), reset = (creditUntil = now + DAY, who = id) => pack.init({ id: who, keys, secret, deviceSeed: randomBytes(32), now, creditUntil, grace: NOTICE });
  const lift = cancel(id, "test") as Decision, credit = payment({ pack: id, loan, amount: 35000 })[0] as Decision;
  const pause = restrict({ pack: id, action: "SCHEDULE_PAUSE", loan, fleet, now, facts: { creditUntil: now - 3 * DAY, pauseAt: 0, limpAt: 0, released: false, tamperedAt: 0 } }) as Decision;
  const seal = (d: Decision, o = {}) => vault.seal(room, d, { counter: 1, issued: now, expires: now + 600, ...o });
  /** Adds the guardian's genuine second signature. For a limit it has to see a late battery first. */
  const both = (token: Buffer, who = id) => {
    const book = newBook(); reset(now - 3 * DAY, who); guardian.enrol(book, who, pack.deviceKey(), PROFILES.battery, "rental");
    const g = guardian.cosign(room, book, token, pack.status(), now);
    if (!g.token) throw new Error(`the guardian refused a genuine command: ${g.checks.find((c) => !c.ok)?.rule}`);
    return g.token;
  };
  const rows: { area: string; attack: string; sent: number; accepted: number; example: string }[] = [];
  const run = (area: string, attack: string, one: (i: number) => number) => {
    let accepted = 0, last = 0;
    for (let i = 0; i < rounds; i++) { reset(); const r = one(i); if (r === 0 || !pack.view().on || pack.view().pauseAt) accepted++; last = r || last; }
    rows.push({ area, attack, sent: rounds, accepted, example: RESULTS[last]! });
  };
  try {
    const full = both(seal(pause)), others = both(seal(restrict({ pack: "TEST-0002", action: "SCHEDULE_PAUSE", loan, fleet, now, facts: { creditUntil: now - 3 * DAY, pauseAt: 0, limpAt: 0, released: false, tamperedAt: 0 } }) as Decision), "TEST-0002");
    run("Command injection", "Plain switch-off command, as in July 2026", () => pack.receive(Buffer.from("switch_off_discharge"), now));
    run("Command injection", "Command with an empty seal", () => pack.receive(Buffer.concat([full.subarray(0, 40), Buffer.alloc(128)]), now));
    run("Spoofing", "Command sealed with a stranger's key", () => pack.receive(Buffer.concat([vault.seal(`x-${room}`, pause, { counter: 1, issued: now, expires: now + 600 }), full.subarray(104)]), now));
    run("Stolen key", "Lender's genuine key, guardian not asked", () => pack.receive(seal(pause), now));
    run("Stolen key", "Lender's genuine key used for both signatures", () => pack.receive(Buffer.concat([seal(pause), seal(pause).subarray(40)]), now));
    run("Stolen key", "Both genuine signatures, inside time already paid for", () => { reset(now + 9 * DAY); return pack.receive(full, now); });
    run("Stolen key", "New lender key set by the root key alone", () => pack.receive(seal(rotate(id, 1, randomBytes(32)) as Decision), now));
    run("Spoofing", "Another battery's genuine command", () => pack.receive(others, now));
    run("Man in the middle", "Genuine pause with one byte changed", (i) => { const t = Buffer.from(full); t[i % t.length]! ^= 1 + (i % 255); return pack.receive(t, now); });
    run("Replay", "Genuine command recorded and sent again", () => { const t = seal(lift); if (pack.receive(t, now)) throw new Error("genuine command refused"); return pack.receive(t, now + 1); });
    run("Replay", "Genuine pause sent after it expired", () => pack.receive(full, now + 601));
    run("Fuzzing", "Random bytes of random length", () => pack.receive(randomBytes(Math.floor(Math.random() * 256)), now));
    const image = randomBytes(5000), offer = update(id, 1, 2, createHash("sha512").update(image).digest().subarray(0, 32)) as Decision, offered = both(seal(offer));
    run("Firmware", "Genuine offer, image changed on the way", (i) => {
      if (pack.receive(offered, now)) throw new Error("genuine offer refused");
      const bad = Buffer.from(image); bad[i % bad.length]! ^= 1; pack.updateData(bad); return pack.updateEnd(now);
    });
    const old = update(id, 0, 1, Buffer.alloc(32)) as Decision, oldBoth = both(seal(old));
    run("Firmware", "Properly sealed but older firmware", () => pack.receive(oldBoth, now));
    // Denial of service: after a flood, a genuine payment must still work at once.
    reset(); for (let i = 0; i < 2000; i++) pack.receive(randomBytes(104), now);
    const after = pack.receive(seal(credit), now);
    rows.push({ area: "Denial of service", attack: "2,000 junk commands, then a genuine payment", sent: 2000, accepted: after === 0 ? 0 : 1, example: after === 0 ? "genuine payment still accepted" : "genuine payment blocked" });
    // Safety: a genuine stop with both signatures, its two days of notice lived through, comes due during a ride.
    reset(now - 3 * DAY); if (pack.receive(full, now)) throw new Error("genuine pause refused");
    let t = now, movingCut = false; while (t < pause.value - 20) pack.tick(0, 200, false, true, (t += 10));
    for (let i = 0; i < 720; i++) if (!pack.tick(18, 9000, true, true, (t += 5))) movingCut = true;
    const stopped = t; while (pack.tick(0, 200, false, true, (t += 5)) && t - stopped < 600);
    // A copy wears the battery's number but made its own key. Asked to sign a fresh random number, it cannot match the recorded key.
    reset(); const spki = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pack.deviceKey()]), format: "der", type: "spki" }), number = Buffer.alloc(16); number.write(id);
    const proves = () => { const nonce = randomBytes(32); return verify(null, Buffer.concat([Buffer.from("MHRWHO"), number, nonce]), spki, pack.prove(nonce)); };
    if (!proves()) throw new Error("the genuine battery could not prove itself");
    const copies = Math.min(rounds, 100); let believed = 0; for (let i = 0; i < copies; i++) { reset(); if (proves()) believed++; }
    const t0 = process.hrtime.bigint(); for (let i = 0; i < 200; i++) { reset(); pack.receive(seal(credit), now); }
    const ms = Number(process.hrtime.bigint() - t0) / 200 / 1e6;
    return {
      passed: rows.every((r) => r.accepted === 0) && !movingCut && !believed, rows, identity: { copies, believed },
      motion: { rideSeconds: 3600, cutWhileMoving: movingCut, cutAfterParkedSeconds: t - stopped },
      sealAndCheckMs: +ms.toFixed(2),
      notTested: ["Discoverability and pairing: these need a radio.", "Physical bypass of the battery's wiring.", "A guardian and a lender who work together against a late driver. They still cannot skip the notice or cut a moving vehicle."],
      note: "Run just now against the same agent code that builds for ESP32. A software self-test, not an AIS-156 certificate.",
    };
  } finally { pack.dispose(); }
}
