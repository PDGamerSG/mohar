// The rules engine. Plain code, no model, no I/O. Every "yes" it gives is a Decision object,
// and the vault refuses to seal anything that is not one.
import { PROFILES, type Profile } from "./agent.ts";
export const DAY = 86400, HOUR = 3600, NOTICE = 2 * DAY;
export const ACTION = { ADD_CREDIT: 1, SCHEDULE_PAUSE: 2, CANCEL_PAUSE: 3, RELEASE: 4, CLEAR_TAMPER: 5, LIMP: 6, ROTATE_KEY: 7, UPDATE: 8, PROTECT: 9, NO_CHARGE: 10 } as const;
/** These can take something away from the user, so the battery also wants the guardian's signature. */
export const TWO_KEYS: ReadonlySet<string> = new Set(["SCHEDULE_PAUSE", "LIMP", "NO_CHARGE", "ROTATE_KEY", "UPDATE"]);
export const FOREVER = 0xffff_ffff;
export type Action = keyof typeof ACTION;
/** Every command a battery can be sent, in plain words. The type makes a new command without a description a compile error. */
export const COMMANDS: Record<Action, { name: string; signers: string; does: string }> = {
  ADD_CREDIT: { name: "Add paid time", signers: "Payments key", does: "Extends the paid time and lifts unpaid limits. At most 31 days at once." },
  NO_CHARGE: { name: "Block charging", signers: "Lender and guardian together", does: "Refuses to charge from a date at least 48 hours ahead. It does not stop a ride." },
  LIMP: { name: "Speed cap", signers: "Lender and guardian together", does: "Reduces power from a date at least 48 hours ahead, starting at rest." },
  SCHEDULE_PAUSE: { name: "Pause", signers: "Lender and guardian together", does: "Switches off from a date at least 48 hours ahead, only once parked and in the daytime." },
  CANCEL_PAUSE: { name: "Lift limits", signers: "Lender or guardian", does: "Takes every planned or running limit back." },
  PROTECT: { name: "Protect the user", signers: "Guardian", does: "Blocks every limit until a date." },
  RELEASE: { name: "Release", signers: "Lender or guardian", does: "Ends the lender's control for good." },
  CLEAR_TAMPER: { name: "Clear the removal alarm", signers: "Service desk or guardian", does: "Ends the alarm after an inspection." },
  ROTATE_KEY: { name: "Replace a key", signers: "Root key and guardian together", does: "Replaces one of the public keys the battery trusts." },
  UPDATE: { name: "Offer firmware", signers: "Root key and guardian together", does: "Names one newer image by its hash. It is installed only at rest and undone if it fails." },
};
export type Role = "payments" | "lender" | "service" | "root" | "guardian";

export type Loan = {
  /** rental: the driver prepays day by day. loan: a financed battery, held to the gentler 30/60-day gates. */
  plan: "rental" | "loan";
  principal: number; paid: number; dailyRent: number; // paise
  consentAt: number | null; disputeOpen: boolean;
  /** The driver's own date for paying. No limit may be set while it runs. */
  promise: { amount: number; until: number; madeAt: number } | null;
  lastPromiseAt: number | null; promisesBroken: number;
  /** days that did not count, because the user could not work. The contract ends that much later */ excused?: number;
  /** paid, but less than a day's rent so far. It counts towards the next day */ carry?: number;
  /** the lender's own number for it, if it came from the loan book */ no?: string;
};
/** Fleet-wide brakes, so one stolen login or one bad script cannot stop a city. */
export type Fleet = { size: number; limitedToday: number; frozen: boolean };
/** NO_CHARGE: it keeps driving and will not charge. LIMP: slower. SCHEDULE_PAUSE: a stop, once parked. From mild to hard. */
export type Limit = "NO_CHARGE" | "LIMP" | "SCHEDULE_PAUSE";
export type PackFacts = { creditUntil: number; pauseAt: number; limpAt: number; released: boolean; tamperedAt: number };
export type Check = { rule: string; ok: boolean; detail: string };
export type Decision = Readonly<{ ok: true; pack: string; role: Role; action: Action; value: number; checks: Check[]; extra?: Uint8Array }>;
export type Refusal = Readonly<{ ok: false; pack: string; action: Action; checks: Check[] }>;

const made = new WeakSet<object>();
export const isDecision = (d: object) => made.has(d);

function decide(pack: string, role: Role, action: Action, value: number, checks: Check[], extra?: Uint8Array): Decision | Refusal {
  if (checks.some((c) => !c.ok)) return Object.freeze({ ok: false, pack, action, checks });
  const d: Decision = Object.freeze({ ok: true, pack, role, action, value, checks, ...(extra && { extra }) });
  made.add(d);
  return d;
}

export const GRACE = { rental: 7 * DAY, loan: 90 * DAY };          // unpaid time after which the battery starts the milder limit by itself. It never stops by itself
export const GATES = { rental: { NO_CHARGE: 2, LIMP: 2, SCHEDULE_PAUSE: 2 }, loan: { NO_CHARGE: 30, LIMP: 30, SCHEDULE_PAUSE: 60 } }; // days past due
/** The numbers the simulator compares a draft rule with. */
export const liveRules = () => ({ daysLate: GATES.rental.SCHEDULE_PAUSE, noticeHours: PROFILES.battery.notice / HOUR });
export const daysOverdue = (creditUntil: number, now: number) => Math.max(0, Math.floor((now - creditUntil) / DAY));

const STEP_DOWN = 7 * DAY;
/** At most a tenth of the fleet per day, but never fewer than three. */
export const fleetCap = (size: number) => Math.max(3, Math.floor(size / 10));

/** First moment at or after t when help can be reached in India: 10:00 to 17:00, and for an electricity meter 10:00 to 14:00, never on a Sunday.
 *  The hours come from the battery's own profile, and the battery checks them again. */
export function daytime(t: number, { open, close, workdays }: Profile = PROFILES.battery) {
  const IST = 19800, s = (t + IST) % DAY;
  let at = s < open ? t + open - s : s < close ? t : t + DAY - s + open;
  if (workdays && (Math.floor((at + IST) / DAY) + 4) % 7 === 0) at += DAY - ((at + IST) % DAY) + open;
  return at;
}

export function restrict(o: { pack: string; action: Limit; facts: PackFacts; loan: Loan; fleet: Fleet; now: number; waiting?: boolean; offline?: boolean; profile?: Profile; /** false = nothing in it to charge */ charges?: boolean }) {
  const profile = o.profile ?? PROFILES.battery, { facts, loan, fleet, now } = o, overdue = facts.released ? 0 : daysOverdue(facts.creditUntil, now), gate = GATES[loan.plan][o.action];
  const at = daytime(now + profile.notice + HOUR, profile), capped = facts.limpAt > 0 && now - facts.limpAt >= STEP_DOWN, most = fleetCap(fleet.size);
  return decide(o.pack, "lender", o.action, at, [
    { rule: "A battery that may be limited", ok: profile.mayLimit, detail: !profile.mayLimit ? "Someone's health depends on it. No stop command exists for it." : "Yes." },
    ...(profile.onlySlower ? [{ rule: "Slower, never off", ok: o.action !== "SCHEDULE_PAUSE", detail: o.action !== "SCHEDULE_PAUSE" ? "The milder limit is allowed." : "This battery may be slowed but never stopped. Its user can keep working." }] : []),
    ...(o.action === "NO_CHARGE" ? [{ rule: "A battery that charges", ok: o.charges !== false, detail: o.charges === false ? "This battery has no battery to charge." : "It keeps running until the battery is empty." }] : []),
    { rule: "Consent on record", ok: loan.consentAt !== null, detail: loan.consentAt ? "Driver agreed to remote limits at sign-up." : "No signed consent for this battery." },
    { rule: "Contract still open", ok: !facts.released, detail: facts.released ? "Fully paid. Lender control has ended." : "Balance is still due." },
    { rule: `At least ${gate} days past due`, ok: overdue >= gate, detail: `${overdue} days past due on a ${loan.plan} plan.` },
    { rule: "No open dispute", ok: !loan.disputeOpen, detail: loan.disputeOpen ? "The user has appealed. The guardian must decide first." : "None." },
    { rule: "No payment on its way", ok: !o.waiting, detail: o.waiting ? "Paid already. The battery is offline and has not heard yet." : "None." },
    { rule: "No promise to pay running", ok: !loan.promise, detail: loan.promise ? "The driver gave a payment date that has not passed yet." : "None." },
    ...(loan.plan === "loan" && o.action === "SCHEDULE_PAUSE" ? [{ rule: "Speed cap tried first for 7 days", ok: capped, detail: capped ? "The milder step did not work." : "On a loan the milder step comes first. It lets the driver keep earning." }] : []),
    { rule: "The battery can answer now", ok: !o.offline, detail: o.offline ? "It is offline. The guardian signs only against a fresh report from the battery itself." : "Yes." },
    { rule: "Fleet brake", ok: !fleet.frozen && fleet.limitedToday < most, detail: fleet.frozen ? "All limits are frozen for this fleet." : `${fleet.limitedToday} of at most ${most} batteries limited in 24 hours.` },
    { rule: `${profile.notice / HOUR} hours' notice, daytime only`, ok: true, detail: "Starts only while it is not in use. The battery checks the notice and the hours again itself." },
  ]);
}

export const cancel = (pack: string, why: string) => decide(pack, "lender", "CANCEL_PAUSE", 0, [{ rule: "Lifting a limit is always allowed", ok: true, detail: why }]);

/** A captured payment buys whole days. The last instalment also ends lender control. */
export function payment(o: { pack: string; loan: Loan; amount: number }): (Decision | Refusal)[] {
  const carry = o.loan.carry ?? 0, days = Math.min(31, Math.floor((o.amount + carry) / o.loan.dailyRent));
  const done = o.loan.paid >= o.loan.principal, out: (Decision | Refusal)[] = [];
  // A last instalment smaller than a day's rent buys no day, and needs none: it ends the contract.
  if (days || !done) out.push(decide(o.pack, "payments", "ADD_CREDIT", days * DAY, [
    { rule: "Pays for at least one day", ok: days >= 1, detail: `₹${o.amount / 100}${carry ? ` and ₹${carry / 100} from before` : ""} at ₹${o.loan.dailyRent / 100} a day is ${days} day(s).` },
  ]));
  if (done) out.push(release(o.pack, o.loan));
  return out;
}
/** Days that do not count: the battery was broken or seized, the user was ill, the area was flooded. Nothing is forgiven and
 *  nothing is added. The paid time moves on by these days, and the contract ends that much later. */
export const EXCUSE_MAX = 31;
export const excuse = (pack: string, days: number, why: string) =>
  decide(pack, "payments", "ADD_CREDIT", days * DAY, [{ rule: `Between 1 and ${EXCUSE_MAX} days`, ok: Number.isInteger(days) && days >= 1 && days <= EXCUSE_MAX, detail: `${days} day(s).` }, { rule: "Decided by the guardian", ok: true, detail: why }]);
export const release = (pack: string, loan: Loan) =>
  decide(pack, "lender", "RELEASE", 0, [{ rule: "Fully paid", ok: loan.paid >= loan.principal, detail: "It now belongs to the user." }]);

/** The pack accepts codes up to five ahead, so never leave more than four unused. */
export function backupCode(o: { issued: number; used: number }): Check[] {
  const open = o.issued - o.used;
  return [{ rule: "At most 4 unused codes", ok: open < 4, detail: `${open} unused.` }];
}

export const clearTamper = (pack: string, inspected: boolean) =>
  decide(pack, "service", "CLEAR_TAMPER", 0, [{ rule: "Inspected by a person", ok: inspected, detail: inspected ? "Service desk confirmed the battery." : "Inspection not confirmed." }]);

export const PROMISE_DAYS = { rental: 3, loan: 10 } as const;
/** The driver names a date. If the rules accept it, any limit is lifted until then. */
export function promise(o: { loan: Loan; amount: number; until: number; released: boolean; now: number }): Check[] {
  const { loan, now } = o, max = PROMISE_DAYS[loan.plan], last = loan.lastPromiseAt;
  return [
    { rule: "Contract still open", ok: !o.released, detail: o.released ? "Nothing is owed." : "Balance is still due." },
    { rule: "One promise at a time", ok: !loan.promise, detail: loan.promise ? "An earlier date is still running." : "None running." },
    { rule: "One extension in 30 days", ok: last === null || now - last >= 30 * DAY, detail: last === null ? "First one." : `Last one ${Math.floor((now - last) / DAY)} days ago.` },
    { rule: `Date within ${max} days`, ok: o.until > now && o.until <= now + max * DAY + 12 * HOUR, detail: `Asked for ${Math.max(0, Math.ceil((o.until - now) / DAY))} day(s).` },
    { rule: "At least one day's rent", ok: o.amount >= loan.dailyRent, detail: `₹${o.amount / 100} promised, ₹${loan.dailyRent / 100} is one day.` },
  ];
}

export const COMPENSATION = 250_00; // paise per hour, the figure RBI set for financed phones; used here by choice
/** Owed when power is late to return after a payment, or when a limit turns out to be wrong. Started hours count. */
export function compensation(o: { loan: Loan; seconds: number; wrongful: boolean }) {
  const late = o.wrongful ? o.seconds : o.seconds - HOUR;
  return late <= 0 ? 0 : Math.min(o.loan.principal, Math.ceil(late / HOUR) * COMPENSATION);
}

export const update = (pack: string, running: number, version: number, hash: Uint8Array) =>
  decide(pack, "root", "UPDATE", version, [{ rule: "Newer than the firmware running", ok: version > running, detail: `Version ${version} over ${running}.` }, { rule: "Image hash present", ok: hash.length === 32, detail: "First half of SHA-512." }], hash);

export const rotate = (pack: string, slot: number, newKey: Uint8Array) =>
  decide(pack, "root", "ROTATE_KEY", slot, [{ rule: "Only an issuer key slot", ok: slot >= 0 && slot < 3 && newKey.length === 32, detail: `Slot ${slot}.` }], newKey);

export const WARN_AT = [48, 24, 2] as const;
/** Which warnings are due for a limit at `at`, given the ones already sent for that same limit. */
export const warningsDue = (at: number, now: number, sent: readonly number[]) =>
  at > now ? WARN_AT.filter((h) => at - now <= h * HOUR && !sent.includes(h)) : [];
