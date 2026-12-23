// The second key. A lender can only ask for a limit; this decides whether to add the signature the machine wants to see.
// It believes the machine's own signed report, not the lender, and keeps its own count. Alone it can help a user, never limit one.
// In this demo it runs in the same process as the lender's server, with its own master key and its own book. In real use
// somebody else must run it: for example a dispute-resolution body for the rules and appeals, and a trustee that holds the key.
import { createHmac, createPublicKey, hkdfSync, randomUUID, sign, timingSafeEqual, verify } from "node:crypto";
import { KINDS, profileHash, type Profile } from "./agent.ts";
import { ACTION, DAY, daytime, daysOverdue, FOREVER, fleetCap, GATES, HOUR, type Action, type Check, type Limit, type Loan } from "./policy.ts";
import { bodyOf, privateKey, publicKey } from "./vault.ts";

export type Signed = { report: Uint8Array; signature: Uint8Array };
export type Shield = "dispute" | "promise" | "consent" | "medical" | "ruling" | "area" | "payment" | "company gone";
/** Why a user objects. Fixed choices, so a phone in any language can offer them. */
export const REASONS = ["paid", "amount", "agreed", "broken", "other", "fault", "seized", "ill", "family", "stolen"] as const;
/** "I cannot work": these ask for days that do not count, not for a judgement on who is right. */
export const CANNOT_WORK: ReadonlySet<string> = new Set(["fault", "seized", "ill", "family", "stolen"]);
export type Appeal = {
  id: string; pack: string; at: number; reason: (typeof REASONS)[number]; words: string; /** how many days the user asks for */ days?: number | null;
  /** false = the user lost an appeal in the last 30 days, so this one is heard but does not stop the lender meanwhile */ protects: boolean;
  answer: { at: number; words: string } | null; ruling: { at: number; favour: "user" | "lender"; why: string; days?: number } | null;
};
/** A limit that passed every check and now waits for a person at the guardian's desk. */
export type Ask = { id: string; pack: string; action: Limit; at: number };
const AGAIN = 30 * DAY;
export const RULING = 14 * DAY; // time for the lender to put its records right after the user was right
/** What the guardian remembers about one fleet. machines.sent = the protection date the machine was last told. */
export type Book = {
  machines: Record<string, { key: string; profile: Profile; plan: Loan["plan"]; counter: number; sent: number }>;
  signed: { pack: string; at: number }[]; shields: Record<string, Partial<Record<Shield, number>>>; images: Record<string, string>;
  /** true = a person has to agree to every limit, on top of the checks */ desk: boolean; asks: Ask[]; agreed: Record<string, string>; appeals: Appeal[];
};
export const newBook = (): Book => ({ machines: {}, signed: [], shields: {}, images: {}, desk: false, asks: [], agreed: {}, appeals: [] });
const SPKI = Buffer.from("302a300506032b6570032100", "hex");
const STEP_DOWN = 7 * DAY;

export class Guardian {
  readonly #master: Buffer;
  constructor(master: string) {
    if (Buffer.byteLength(master) < 32) throw new Error("MOHAR_GUARDIAN_KEY needs at least 32 characters");
    this.#master = Buffer.from(master);
  }
  #key(room: string) { return privateKey(Buffer.from(hkdfSync("sha256", this.#master, "mohar-guardian-v1", room, 32))); }
  publicKey(room: string) { return publicKey(this.#key(room)); }

  /** Learns a machine's own public key and its safety profile once, when it is built. A second key for the same number is refused. */
  enrol(b: Book, pack: string, key: Buffer, profile: Profile, plan: Loan["plan"]) {
    const known = b.machines[pack], hex = key.toString("hex");
    if (known) return known.key === hex;
    b.machines[pack] = { key: hex, profile, plan, counter: 0, sent: 0 };
    return true;
  }

  /** token = the bytes the lender signed, followed by the lender's signature. */
  cosign(room: string, b: Book, token: Uint8Array, status: Signed | null, now: number): { ok: boolean; checks: Check[]; token: Buffer | null } {
    const t = Buffer.from(token), body = t.subarray(0, -64), action = t[21]!, value = t.readUInt32LE(36), pack = t.toString("utf8", 4, 20).replace(/\0+$/, ""), m = b.machines[pack];
    const checks: Check[] = [], check = (rule: string, ok: boolean, detail: string) => { checks.push({ rule, ok, detail }); return ok; };
    if (!check("The guardian knows this machine", !!m, m ? "Its key was recorded when it was built." : "Never seen.") || !m) return { ok: false, checks, token: null };
    if (action === ACTION.ROTATE_KEY) check("Not the guardian's own key, and not root", value < 3, `Key slot ${value}.`);
    else if (action === ACTION.UPDATE) {
      // Everyone gets the same image, so nobody can be sent a special one.
      const hash = body.subarray(40, 72).toString("hex"), known = (b.images[value] ??= hash);
      check("The same firmware image for everyone", known === hash, `Version ${value}, ${hash.slice(0, 12)}…`);
    } else if (action === ACTION.SCHEDULE_PAUSE || action === ACTION.LIMP || action === ACTION.NO_CHARGE) {
      const s = status && this.#read(m.key, pack, status), late = s ? daysOverdue(s.creditUntil, now) : 0, what: Limit = action === ACTION.LIMP ? "LIMP" : action === ACTION.NO_CHARGE ? "NO_CHARGE" : "SCHEDULE_PAUSE", gate = GATES[m.plan][what];
      check("A fresh report, signed by the machine itself", !!s && s.at <= now + 60 && now - s.at < HOUR, s ? `From ${Math.round((now - s.at) / 60)} minutes ago.` : "None.");
      check("It still runs the safety profile it was built with", !!s && s.profile === profileHash(m.profile), !s ? "Unknown." : s.profile === profileHash(m.profile) ? "The machine signed the same one." : "It signed another one.");
      check(`The machine itself says ${gate} days unpaid`, !!s && !s.released && late >= gate, !s ? "Unknown." : s.released ? "It is fully paid." : `It says ${late}.`);
      if (m.plan === "loan" && what === "SCHEDULE_PAUSE") check("The milder limit ran for a week first", !!s && s.limpAt > 0 && now - s.limpAt >= STEP_DOWN, "On a loan it comes first.");
      if (m.profile.onlySlower) check("Slower, never off", what !== "SCHEDULE_PAUSE", what !== "SCHEDULE_PAUSE" ? "The milder limit." : "This machine may never be stopped.");
      const until = this.shieldUntil(b, pack);
      check("Nobody asked the guardian for protection", until <= now, until > now ? `Yes: ${Object.keys(b.shields[pack] ?? {}).join(", ")}.` : "No request.");
      b.signed = b.signed.filter((x) => now - x.at < DAY);
      const others = new Set(b.signed.map((x) => x.pack).filter((x) => x !== pack)).size, most = fleetCap(Object.keys(b.machines).length);
      check("The guardian's own count for today", others < most, `${others} of at most ${most} signed in 24 hours.`);
      check(`${m.profile.notice / HOUR} hours, and at an hour when help is near`, value >= now + m.profile.notice && daytime(value, m.profile) === value && m.profile.mayLimit, m.profile.mayLimit ? "Checked against the machine's own profile." : "Never, for this machine.");
      if (b.desk && checks.every((c) => c.ok)) {
        const yes = b.agreed[pack] === what;
        if (yes) delete b.agreed[pack];
        else if (!b.asks.some((a) => a.pack === pack && a.action === what)) b.asks.push({ id: randomUUID(), pack, action: what, at: now });
        check("A person at the guardian's desk agreed", yes, yes ? "Yes." : "Not yet. The request is on their desk.");
      }
      if (checks.every((c) => c.ok)) b.signed.push({ pack, at: now });
    } else check("Something the guardian signs", false, "Not a limit, a key change or an update.");
    const ok = checks.every((c) => c.ok);
    return { ok, checks, token: ok ? Buffer.concat([t, sign(null, body, this.#key(room))]) : null };
  }
  #read(key: string, pack: string, s: Signed) {
    const r = Buffer.from(s.report), pub = createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(key, "hex")]), format: "der", type: "spki" });
    if (r.length !== 94 || r.toString("utf8", 0, 6) !== "MHRSTA" || r.toString("utf8", 6, 22).replace(/\0+$/, "") !== pack || !verify(null, r, pub, s.signature)) return null;
    const n = (i: number) => r.readUInt32LE(22 + 4 * i);
    return { at: n(0), creditUntil: n(1), limpAt: n(3), released: n(5) === 1, kind: KINDS[n(7)], profile: r.toString("hex", 62) };
  }

  /** The link key of the guardian's desk. It comes from the guardian's own secret, so the lender's server cannot make one. */
  deskKey(room: string) { return createHmac("sha256", Buffer.from(hkdfSync("sha256", this.#master, "mohar-guardian-v1", "desk", 32))).update(room).digest("base64url").slice(0, 24); }
  checkDesk(room: string, given: string | undefined) { const a = Buffer.from(this.deskKey(room)), b = Buffer.from(given ?? ""); return a.length === b.length && timingSafeEqual(a, b); }
  /** Takes a request off the desk. If the answer is yes, the lender's next identical request is signed, once. */
  decide(b: Book, id: string, yes: boolean) {
    const a = b.asks.find((x) => x.id === id);
    if (!a) return null;
    b.asks = b.asks.filter((x) => x !== a);
    if (yes) b.agreed[a.pack] = a.action;
    return a;
  }
  /** One open appeal for each machine. Asking again returns the same one. */
  appeal(b: Book, pack: string, reason: Appeal["reason"], words: string, now: number, days: number | null = null) {
    const open = b.appeals.find((a) => a.pack === pack && !a.ruling);
    if (open) return { appeal: open, fresh: false };
    const lost = b.appeals.some((a) => a.pack === pack && a.ruling?.favour === "lender" && now - a.ruling.at < AGAIN);
    const appeal: Appeal = { id: randomUUID(), pack, at: now, reason, words, days, protects: !lost, answer: null, ruling: null };
    b.appeals.push(appeal); b.asks = b.asks.filter((a) => a.pack !== pack); delete b.agreed[pack];
    return { appeal, fresh: true };
  }

  /** Things the guardian may do on its own. All of them are in the user's favour. */
  help(room: string, b: Book, pack: string, action: "CANCEL_PAUSE" | "RELEASE" | "CLEAR_TAMPER" | "PROTECT", value: number, now: number) {
    const m = b.machines[pack];
    if (!m) throw new Error("the guardian does not know this machine");
    const body = bodyOf(pack, "guardian", action satisfies Action, value, { counter: ++m.counter, issued: now, expires: FOREVER });
    return Buffer.concat([body, sign(null, body, this.#key(room))]);
  }
  shieldUntil(b: Book, pack: string) { return Math.max(0, ...Object.values(b.shields[pack] ?? {})); }
  /** Notes a reason to protect somebody, or takes it back (until = 0). Returns the new end if the machine has to be told. */
  shield(b: Book, pack: string, why: Shield, until: number): number | null {
    const s = (b.shields[pack] ??= {}), m = b.machines[pack];
    if (until) s[why] = until; else delete s[why];
    const end = this.shieldUntil(b, pack);
    if (!m || m.sent === end) return null;
    m.sent = end;
    return end;
  }
}
