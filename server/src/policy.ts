// The rules engine. Plain code, no model, no I/O. Every "yes" it gives is a Decision object,
// and the vault refuses to seal anything that is not one.
export const DAY = 86400, HOUR = 3600, NOTICE = 2 * DAY;
export const ACTION = { ADD_CREDIT: 1, SCHEDULE_PAUSE: 2, CANCEL_PAUSE: 3, RELEASE: 4, CLEAR_TAMPER: 5, LIMP: 6, ROTATE_KEY: 7 } as const;
export type Action = keyof typeof ACTION;
export type Role = "payments" | "lender" | "service" | "root";

export type Loan = {
  /** rental: the driver prepays day by day. loan: a financed battery, held to the gentler 30/60-day gates. */
  plan: "rental" | "loan";
  principal: number; paid: number; dailyRent: number; // paise
  consentAt: number | null; disputeOpen: boolean;
};
export type PackFacts = { creditUntil: number; pauseAt: number; limpAt: number; released: boolean; tamperedAt: number };
export type Check = { rule: string; ok: boolean; detail: string };
export type Decision = Readonly<{ ok: true; pack: string; role: Role; action: Action; value: number; checks: Check[]; newKey?: Uint8Array }>;
export type Refusal = Readonly<{ ok: false; pack: string; action: Action; checks: Check[] }>;

const made = new WeakSet<object>();
export const isDecision = (d: object) => made.has(d);

function decide(pack: string, role: Role, action: Action, value: number, checks: Check[], newKey?: Uint8Array): Decision | Refusal {
  if (checks.some((c) => !c.ok)) return Object.freeze({ ok: false, pack, action, checks });
  const d: Decision = Object.freeze({ ok: true, pack, role, action, value, checks, ...(newKey && { newKey }) });
  made.add(d);
  return d;
}

export const GRACE = { rental: 7 * DAY, loan: 90 * DAY };          // offline backstop inside the pack
const GATES = { rental: { LIMP: 2, SCHEDULE_PAUSE: 2 }, loan: { LIMP: 30, SCHEDULE_PAUSE: 60 } }; // days past due
export const daysOverdue = (creditUntil: number, now: number) => Math.max(0, Math.floor((now - creditUntil) / DAY));

/** First moment at or after t that falls between 10:00 and 17:00 in India, when a driver can still get help. */
export function daytime(t: number) {
  const IST = 19800, s = (t + IST) % DAY, open = 10 * HOUR, close = 17 * HOUR;
  if (s < open) return t + open - s;
  return s <= close ? t : t + DAY - s + open;
}

export function restrict(o: { pack: string; action: "LIMP" | "SCHEDULE_PAUSE"; facts: PackFacts; loan: Loan; now: number }) {
  const { facts, loan, now } = o, overdue = facts.released ? 0 : daysOverdue(facts.creditUntil, now), gate = GATES[loan.plan][o.action];
  const at = daytime(now + NOTICE + HOUR);
  return decide(o.pack, "lender", o.action, at, [
    { rule: "Consent on record", ok: loan.consentAt !== null, detail: loan.consentAt ? "Driver agreed to remote limits at sign-up." : "No signed consent for this battery." },
    { rule: "Contract still open", ok: !facts.released, detail: facts.released ? "Fully paid. Lender control has ended." : "Balance is still due." },
    { rule: `At least ${gate} days past due`, ok: overdue >= gate, detail: `${overdue} days past due on a ${loan.plan} plan.` },
    { rule: "No open dispute", ok: !loan.disputeOpen, detail: loan.disputeOpen ? "The driver has disputed this. A person must close the dispute first." : "None." },
    { rule: "48 hours' notice, daytime only", ok: true, detail: "Takes effect only while parked. The battery checks the notice again itself." },
  ]);
}

export const cancel = (pack: string, why: string) => decide(pack, "lender", "CANCEL_PAUSE", 0, [{ rule: "Lifting a limit is always allowed", ok: true, detail: why }]);

/** A captured payment buys whole days. The last instalment also ends lender control. */
export function payment(o: { pack: string; loan: Loan; amount: number }): (Decision | Refusal)[] {
  const days = Math.min(31, Math.floor(o.amount / o.loan.dailyRent));
  const out = [decide(o.pack, "payments", "ADD_CREDIT", days * DAY, [
    { rule: "Pays for at least one day", ok: days >= 1, detail: `₹${o.amount / 100} at ₹${o.loan.dailyRent / 100} a day is ${days} day(s).` },
  ])];
  if (o.loan.paid >= o.loan.principal) out.push(decide(o.pack, "lender", "RELEASE", 0, [{ rule: "Fully paid", ok: true, detail: "The battery now belongs to the driver." }]));
  return out;
}

/** The pack accepts codes up to five ahead, so never leave more than four unused. */
export function backupCode(o: { issued: number; used: number }): Check[] {
  const open = o.issued - o.used;
  return [{ rule: "At most 4 unused codes", ok: open < 4, detail: `${open} unused.` }];
}

export const clearTamper = (pack: string, inspected: boolean) =>
  decide(pack, "service", "CLEAR_TAMPER", 0, [{ rule: "Inspected by a person", ok: inspected, detail: inspected ? "Service desk confirmed the battery." : "Inspection not confirmed." }]);

export const rotate = (pack: string, slot: number, newKey: Uint8Array) =>
  decide(pack, "root", "ROTATE_KEY", slot, [{ rule: "Only an issuer key slot", ok: slot >= 0 && slot < 3 && newKey.length === 32, detail: `Slot ${slot}.` }], newKey);

export const WARN_AT = [48, 24, 2] as const;
/** Which warnings are due for a limit at `at`, given the ones already sent for that same limit. */
export const warningsDue = (at: number, now: number, sent: readonly number[]) =>
  at > now ? WARN_AT.filter((h) => at - now <= h * HOUR && !sent.includes(h)) : [];
