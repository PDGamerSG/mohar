// Runs a charter with the machine's own C code (firmware/src/mohar_charter.c, as WebAssembly), in a browser or in Node.
// A charter is a list of orders in charters/*.json. Nothing here decides anything: this file only writes orders, signs them and asks.
const enc = new TextEncoder(), sub = globalThis.crypto.subtle, DAY = 86400, IST = 19800;
export const KINDS = ["safe", "plain", "risky", "takes", "never"], WHO = ["user", "owner", "helper", "guardian"], LIFT = 255;
/** Why, as one signed number. The C code wants one for every order that takes something away. */
export const REASONS = ["", "it is not paid", "it is not safe", "it needs a repair", "the grid needs help", "the contract has ended", "its user asked"];
export const FAULTS = ["", "Between 1 and 16 orders.", "Every order needs its own number from 1 to 254.", "Unknown kind of order.", "The lowest value is above the highest.", "Say who may ask.", "A safe order works at once, always, and for the user too.",
  "An order that takes the machine away needs the owner, a guardian, at least 48 hours' notice and a machine at rest.", "There has to be at least one safe order."];
const ANSWERS = { 1: "not an order", 2: "the signature is wrong", 3: "meant for another machine", 4: "too old, or valid for too long", 5: "sent before", 6: "not allowed for this person", 7: "too little notice", 9: "a strange number", 18: "the guardian has not signed", 20: "nobody may do this, with any signature", 23: "nobody there has said yes", 24: "it is in use", 25: "outside the limits", 26: "no such order", 27: "too soon after the last time", 28: "software may never do this", 29: "no reason was given" };
export const answerOf = (code) => ANSWERS[code] ?? `refused, code ${code}`;

/** Eight numbers for each order, the way the C code wants them. */
export function rulesOf(c) {
  const out = new Int32Array(c.orders.length * 8);
  c.orders.forEach((o, i) => out.set([o.n, KINDS.indexOf(o.kind), (o.ask ?? []).reduce((m, w) => m | (1 << WHO.indexOf(w)), 0), o.idle ? 1 : 0, o.low ?? 0, o.high ?? 0, o.gap ?? 0, (o.noticeHours ?? 0) * 3600], i * 8));
  return new Uint8Array(out.buffer);
}
const pair = async () => { const k = await sub.generateKey("Ed25519", true, ["sign", "verify"]); return { sign: async (m) => new Uint8Array(await sub.sign("Ed25519", k.privateKey, m)), pub: new Uint8Array(await sub.exportKey("raw", k.publicKey)) }; };

export async function charters(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes), x = instance.exports; x._initialize();
  const io = (at, data) => new Uint8Array(x.memory.buffer, x.io() + at, data.length).set(data);
  let free = 0;
  return {
    /** 0 when the C code accepts the charter, otherwise the number of the rule it breaks (see FAULTS). */
    fault(c) { if (c.orders.length > 16) return 1; io(0, rulesOf(c)); return x.charter_fault(c.orders.length); },
    /** A fresh machine with fresh keys. Slot 0 is yours to keep. The others are taken in turn and used again after 255 machines. */
    async machine(c, now, slot = 1 + (free++ % (x.charters() - 1))) {
      const keys = { stranger: await pair() }, counter = [0, 0, 0, 0], id = new Uint8Array(16); id.set(enc.encode(c.id ?? c.name).slice(0, 16));
      for (const w of WHO) keys[w] = await pair();
      io(0, id); WHO.forEach((w, i) => io(16 + 32 * i, keys[w].pub)); io(144, crypto.getRandomValues(new Uint8Array(32))); io(176, rulesOf(c));
      const bad = x.charter_init(slot, c.orders.length, now); if (bad) throw new Error(FAULTS[bad]);
      const body = (who, n, value, at, why) => { const b = new Uint8Array(40), v = new DataView(b.buffer), w = Math.max(0, WHO.indexOf(who)); b.set(enc.encode("MHC1")); b.set(id, 4); b[20] = w; b[21] = n; b[22] = why; v.setUint32(24, ++counter[w], true); v.setUint32(28, at, true); v.setUint32(32, at + 100, true); v.setInt32(36, value | 0, true); return b; };
      return {
        /** who signs and who agrees. A stranger claims to be the owner and signs with a key of their own. Returns 0 or the reason. */
        async order({ who, second = null, n, value = 0, why = 0, now: at }) {
          const b = body(who === "stranger" ? "owner" : who, n, value, at, why), one = await keys[who].sign(b), two = second ? await keys[second].sign(b) : new Uint8Array(0), t = new Uint8Array(104 + two.length);
          t.set(b); t.set(one, 40); t.set(two, 104); io(0, t);
          const r = x.order(slot, t.length, at); if (who === "stranger") counter[1]--; // a stranger's order does not use up the owner's numbers
          return r;
        },
        /** Returns the number of a planned order that starts now, or 0. */
        tick(busy, now, ok = true) { return x.charter_tick(slot, busy ? 1 : 0, ok ? 1 : 0, now); },
        /** Lets time pass, five seconds at a time, until a planned order starts or the time is over. */
        live(busy, from, to) { for (let t = from; t <= to; t += 5) { const n = x.charter_tick(slot, busy ? 1 : 0, 1, t); if (n) return { n, at: t }; } return null; },
      };
    },
  };
}
/** First moment at or after t at which help can be reached in India, the same hours as in the C code. */
export const daytime = (t) => { const s = (t + IST) % DAY; return s < 36000 ? t + 36000 - s : s < 61200 ? t : t + DAY - s + 36000; };

/** What each asker can do, found out by asking the machine and not by reading the charter.
 *  yes, confirm (a person there agrees), guardian (and two days' notice), or no with the reason. */
export async function whoCan(engine, c, now) {
  const rows = [];
  for (const o of c.orders) {
    const row = { n: o.n, can: {} };
    for (const who of ["user", "owner", "helper", "stranger"]) {
      const ask = async (second, busy = false) => { const m = await engine.machine(c, now); m.tick(busy, now); return m.order({ who, second, n: o.n, why: o.kind === "takes" ? 1 : 0, value: o.kind === "takes" ? now + (o.noticeHours + 1) * 3600 : o.try ?? o.low ?? 0, now }); };
      const alone = await ask(null);
      row.can[who] = !alone ? { how: "yes", busy: !(await ask(null, true)) } : who !== "user" && !(await ask("user")) ? { how: "confirm", busy: !(await ask("user", true)) } : !(await ask("guardian")) ? { how: "guardian", busy: true } : { how: "no", why: answerOf(alone) };
    }
    rows.push(row);
  }
  return rows;
}
