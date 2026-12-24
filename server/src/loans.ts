// The loan book: loans a lender has already, with their due dates. They come in one by one over the API or as a list.
// A loan in this book gives nobody power over a battery. That needs the battery's proof, the driver's yes and a second person.
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { DAY } from "./policy.ts";
import { RoomError, type Room } from "./room.ts";
import { sha256, type Store } from "./store.ts";

const EVERY = { day: 1, week: 7, month: 31 } as const, IST = 19800, MOST_LINES = 5000, MOST_LOANS = 10_000, MOST_DATES = 3660;
export type Every = keyof typeof EVERY;
/** Money in paise. total = everything the driver has to pay, interest included. firstDue = 2026-12-31. */
export type BookLoan = { id: string; machine: string; driver: string; total: number; instalment: number; every: Every; firstDue: string; paid: number };
type Reason = { field: string; why: string };

// ---- due dates --------------------------------------------------------------------------------------------------
/** Days since 1970 in India. */
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000, today = (now: number) => Math.floor((now + IST) / DAY), dateOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
/** Due date number i, from 0. A loan due on the 31st is due on the last day of a shorter month, and on the 31st again afterwards. */
export function dueDay(l: Pick<BookLoan, "firstDue" | "every">, i: number) {
  if (l.every !== "month") return dayOf(l.firstDue) + i * EVERY[l.every];
  const [y, m, d] = l.firstDue.split("-").map(Number) as [number, number, number], last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
  return Date.UTC(y, m - 1 + i, Math.min(d, last)) / 86_400_000;
}
/** What the dates say today. The due day itself is not late. Days on which the driver could not work move every date. */
export function standing(l: BookLoan, now: number, excused = 0) {
  const t = today(now) - excused, count = Math.ceil(l.total / l.instalment), covered = Math.min(count, Math.floor(l.paid / l.instalment)), upTo = (i: number) => Math.min(l.total, (i + 1) * l.instalment);
  let passed = Math.max(0, Math.floor((t - dayOf(l.firstDue)) / EVERY[l.every])); // never too many, because no month has more than 31 days
  while (passed < count && dueDay(l, passed) < t) passed++;
  passed = Math.min(passed, count);
  const open = l.paid < l.total, at = (i: number) => ({ date: dateOf(dueDay(l, i) + excused), amount: upTo(i) - Math.max(l.paid, i * l.instalment) });
  return { left: l.total - l.paid, nextDue: open ? at(covered) : null, overdue: Math.max(0, (passed ? upTo(passed - 1) : 0) - l.paid), daysLate: open ? Math.max(0, t - dueDay(l, covered)) : 0, dates: Array.from({ length: Math.min(12, count - covered) }, (_, i) => at(covered + i)) };
}
/** Lenders report late loans in these groups. Days are counted up to the end of yesterday, because today can still be paid. A group is a number for a report: it stops nothing. */
export const GROUPS = [["1-30", 1, 30], ["31-60", 31, 60], ["61-90", 61, 90], ["over-90", 91, Infinity]] as const;
export type Group = (typeof GROUPS)[number][0];
export const groupOf = (daysLate: number): Group | null => GROUPS.find(([, from, to]) => daysLate >= from && daysLate <= to)?.[0] ?? null;
/** What one day costs, so that an instalment always buys at least the time until the next date. A month counts as 31 days. */
export const perDay = (l: Pick<BookLoan, "instalment" | "every">) => Math.floor(l.instalment / EVERY[l.every]);
const rs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
export const terms = (l: BookLoan) => `loan ${l.id}, ${rs(l.instalment)} a ${l.every}, ${rs(l.paid)} paid already`;

// ---- reading a list ---------------------------------------------------------------------------------------------
/** Splits a list from a spreadsheet, quotes and all. line = where the row starts in the file. */
export function readCsv(text: string) {
  const src = text.replace(/^\ufeff/, ""), first = src.slice(0, (src + "\n").indexOf("\n")), sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: { line: number; cells: string[] }[] = []; let cells: string[] = [], cell = "", quoted = false, line = 1, from = 1;
  const end = () => { cells.push(cell.trim()); cell = ""; if (cells.some((c) => c)) rows.push({ line: from, cells }); cells = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!; if (c === "\n") line++;
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { cells.push(cell.trim()); cell = ""; }
    else if (c === "\n") { end(); from = line; }
    else cell += c;
  }
  if (quoted) throw new RoomError(400, `A quotation mark that opens on line ${from} never closes.`);
  end(); return rows;
}
/** A cell that cannot be read. The message goes back to the person who sent the list. */
class Unreadable extends Error {}
const no = (why: string): never => { throw new Unreadable(why); };
function amount(v: unknown, raw: boolean) {
  if (raw) return Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : no("Send the amount in paise, as a whole number.");
  const t = String(v).replace(/^(₹|rs\.?|inr)\s*/i, "").replace(/\s/g, "");
  if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})(\.\d{1,2})?$/.test(t)) return no(`"${String(v).slice(0, 20)}" is not an amount in rupees.`);
  return Math.round(Number(t.replaceAll(",", "")) * 100);
}
const word = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
/** One entry per column: the names we know it by, and how to read it. raw = from software, so money is in paise. */
const COLUMNS: { [K in keyof BookLoan]: { names: string[]; read: (v: unknown, raw: boolean) => BookLoan[K] } } = {
  id: { names: ["loan", "loanno", "loannumber", "loanid"], read: (v) => { const t = word(v).toUpperCase(); return /^\d(\.\d+)?E\+\d+$/.test(t) ? no("The spreadsheet shortened this number. Format the column as text and export it again.") : /^[A-Z0-9][A-Z0-9/_-]{0,23}$/.test(t) ? t : no("Use up to 24 letters, digits, dashes and slashes."); } },
  machine: { names: ["machine", "machineno", "battery", "batterynumber", "serial", "serialnumber"], read: (v) => { const t = word(v).toUpperCase(); return /^[A-Z0-9-]{4,16}$/.test(t) ? t : no("A battery number has 4 to 16 letters, digits and dashes."); } },
  driver: { names: ["driver", "drivername", "name", "customer", "borrower"], read: (v) => { const t = word(v).normalize("NFC"); return /\p{N}/u.test(t) ? no("Only a name belongs here. We do not take phone or Aadhaar numbers.") : /^[\p{L}\p{M} .'’-]{2,40}$/u.test(t) ? t : no("Write a name of 2 to 40 letters."); } },
  total: { names: ["total", "totaltopay", "price"], read: (v, raw) => { const n = amount(v, raw); return n >= 1000_00 && n <= 1_00_00_000_00 ? n : no("The total must be between ₹1,000 and ₹1,00,00,000."); } },
  instalment: { names: ["instalment", "installment", "emi"], read: (v, raw) => { const n = amount(v, raw); return n >= 10_00 ? n : no("An instalment is at least ₹10."); } },
  every: { names: ["every", "frequency"], read: (v) => ({ day: "day", daily: "day", week: "week", weekly: "week", month: "month", monthly: "month" } as const)[word(v).toLowerCase()] ?? no("Write day, week or month.") },
  firstDue: { names: ["firstdue", "firstduedate"], read: (v) => {
    const t = word(v), m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), n = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t), [y, mo, d] = (m ? [m[1], m[2], m[3]] : n ? [n[3], n[2], n[1]] : no("Write the date as 2026-12-31 or 31/12/2026.")).map(Number) as [number, number, number], at = new Date(Date.UTC(y, mo - 1, d));
    return at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : no(`${t} is not a day in the calendar. The day comes first, then the month.`);
  } },
  paid: { names: ["paid", "paidsofar", "alreadypaid"], read: amount },
};
const KEYS = Object.keys(COLUMNS) as (keyof BookLoan)[], label = (k: keyof BookLoan) => (k === "id" ? "loan" : k === "firstDue" ? "first due" : k);
type Line = { line: number; loan: Partial<BookLoan>; reasons: Reason[]; row: string[] };

function readLine(line: number, get: (k: keyof BookLoan) => unknown, raw: boolean, row: string[], now: number): Line {
  const loan: Partial<BookLoan> = {}, reasons: Reason[] = [], bad = (k: keyof BookLoan, why: string) => reasons.push({ field: label(k), why });
  for (const k of KEYS) {
    const v = get(k);
    if (v === undefined || v === null || v === "") { bad(k, k === "paid" ? "Missing. Write 0 if nothing was paid, so nobody is called late by mistake." : "Missing."); continue; }
    try { (loan as Record<string, unknown>)[k] = COLUMNS[k].read(v, raw); } catch (e) { if (!(e instanceof Unreadable)) throw e; bad(k, e.message); }
  }
  const { total, instalment, paid, firstDue } = loan;
  if (total !== undefined && instalment !== undefined && instalment > total) bad("instalment", "One instalment is more than the whole loan.");
  if (total !== undefined && instalment !== undefined && total / instalment > MOST_DATES) bad("instalment", `That makes ${Math.ceil(total / instalment).toLocaleString("en-IN")} instalments. The most is ${MOST_DATES.toLocaleString("en-IN")}.`);
  if (total !== undefined && paid !== undefined && paid > total) bad("paid", "More was paid than the whole loan.");
  if (total !== undefined && paid === total) bad("paid", "This loan is fully paid. There is nothing left to follow.");
  if (firstDue && Math.abs(dayOf(firstDue) - today(now)) > (dayOf(firstDue) > today(now) ? 366 : 5480)) bad("firstDue", "The first date is more than a year ahead or 15 years back.");
  return { line, loan, reasons, row };
}
/** Reads a whole list. Columns may come in any order. A column we do not know is not read, not kept, and named in the answer. */
function readList(text: string, csv: boolean, now: number): { lines: Line[]; columns: string[]; notRead: string[] } {
  const many = (n: number) => { if (!n) throw new RoomError(400, "The list has no loans in it."); if (n > MOST_LINES) throw new RoomError(413, `Send at most ${MOST_LINES.toLocaleString("en-IN")} loans at once. This list has ${n.toLocaleString("en-IN")}.`); };
  if (!csv) {
    let list: unknown; try { list = JSON.parse(text)?.loans; } catch { /* the same answer as below */ }
    if (!Array.isArray(list)) throw new RoomError(400, 'Send {"loans":[…]}, or a list with Content-Type: text/csv.');
    many(list.length); const known = new Set<string>(["loan", ...KEYS.slice(1)]), extra = new Set<string>();
    const lines = list.map((x, i) => { const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>; for (const k of Object.keys(o)) if (!known.has(k)) extra.add(k.slice(0, 40)); return readLine(i + 1, (k) => o[k === "id" ? "loan" : k], true, [], now); });
    return { lines, columns: [], notRead: [...extra].slice(0, 20) };
  }
  const [head, ...rows] = readCsv(text), plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/(rs|inr|rupees)$/, "");
  if (!head) throw new RoomError(400, "The list is empty.");
  const at = new Map<keyof BookLoan, number>(), notRead: string[] = [];
  for (const [i, c] of head.cells.entries()) { const k = KEYS.find((x) => COLUMNS[x].names.includes(plain(c))); if (!k) { if (c) notRead.push(c.slice(0, 40)); } else if (at.has(k)) throw new RoomError(400, `Two columns are called "${label(k)}".`); else at.set(k, i); }
  const missing = KEYS.filter((k) => !at.has(k)).map(label);
  if (missing.length) throw new RoomError(400, `The first line must name the columns. Missing: ${missing.join(", ")}.`);
  many(rows.length);
  return { lines: rows.map((r) => readLine(r.line, (k) => r.cells[at.get(k)!], false, r.cells, now)), columns: head.cells, notRead };
}

// ---- the book ---------------------------------------------------------------------------------------------------
const FIELDS = `id, machine, driver, total, instalment, every, first_due AS "firstDue", paid`;
export class Loans {
  readonly #db: Store; #busy = new Map<string, Promise<unknown>>();
  constructor(db: Store) { this.#db = db; }
  /** One change to a book at a time, so a payment cannot slip in between reading a loan and writing it. */
  async alone<T>(room: string, f: () => Promise<T>): Promise<T> {
    const mine = (this.#busy.get(room) ?? Promise.resolve()).catch(() => {}).then(f); this.#busy.set(room, mine);
    // Another server may still have written first. The database refuses the second one, and nothing is half done.
    try { return await mine; } catch (e) { throw /^235(05|14)$/.test((e as { code?: string }).code ?? "") ? new RoomError(409, "The book changed at the same moment. Please try again.") : e; } finally { if (this.#busy.get(room) === mine) this.#busy.delete(room); }
  }
  async all(room: string) { return (await this.#db.query(`SELECT ${FIELDS} FROM loans WHERE room = $1 ORDER BY id COLLATE "C"`, [room])) as BookLoan[]; }
  async find(room: string, id: string) { const l = (await this.#db.query(`SELECT ${FIELDS} FROM loans WHERE room = $1 AND id = $2`, [room, id.toUpperCase()]))[0] as BookLoan | undefined; if (!l) throw new RoomError(404, "No such loan."); return l; }
  /** The open loan on this battery, if there is one. */
  async on(room: string, machine: string) { return ((await this.#db.query(`SELECT id FROM loans WHERE room = $1 AND machine = $2 AND paid < total`, [room, machine]))[0]?.id as string | undefined) ?? null; }

  /** Once the battery is connected, its own account counts: it knows payments, days that did not count, and money given back. */
  live(r: Room, l: BookLoan) { const p = r.packs.get(l.machine), mine = p?.loan.no === l.id ? p : null; return { mine, loan: mine ? { ...l, total: mine.loan.principal, paid: mine.loan.paid } : l }; }
  json(r: Room, row: BookLoan, names = true) {
    const { mine, loan } = this.live(r, row), { id, driver, ...l } = loan, excused = mine?.loan.excused ?? 0, { dates, ...s } = standing(loan, r.now, excused), v = mine && r.view(mine);
    return { loan: id, ...(names && { driver }), ...l, ...s, group: groupOf(s.daysLate), /** days that did not count, for example during a repair. The lender's own sheet may not know them */ excused, state: loan.paid >= loan.total ? "paid" : mine ? "connected" : r.applications.some((a) => a.loan === id && !a.decided) ? "waiting" : "not_connected", /** the battery's own clock. It decides, not this book */ paidUntil: v ? v.creditUntil : null };
  }

  /** Good lines go in, and every other line comes back with all its reasons. Sending the same list twice changes nothing. */
  async import(r: Room, text: string, o: { csv: boolean; check: boolean }) {
    const { lines, columns, notRead } = readList(text, o.csv, r.now), book = await this.all(r.id), byId = new Map(book.map((l) => [l.id, l])), byMachine = new Map(book.filter((l) => l.paid < l.total).map((l) => [l.machine, l.id]));
    // If two lines claim the same loan or the same battery, nobody here can know which one is right.
    const seen = (k: "id" | "machine") => { const m = new Map<string, number[]>(); for (const x of lines) if (x.loan[k]) m.set(x.loan[k], [...(m.get(x.loan[k]) ?? []), x.line]); return m; }, ids = seen("id"), machines = seen("machine");
    const put: BookLoan[] = []; let added = 0, updated = 0, same = 0;
    for (const x of lines) {
      const n = x.loan, bad = (field: string, why: string) => x.reasons.push({ field, why }), twin = (m: Map<string, number[]>, v = "") => (m.get(v) ?? []).filter((i) => i !== x.line), a = twin(ids, n.id), b = twin(machines, n.machine), old = n.id ? byId.get(n.id) : undefined;
      if (a.length) bad("loan", `The same loan number is on line ${a.slice(0, 3).join(", ")}.`);
      else if (b.length) bad("machine", `The same battery is on line ${b.slice(0, 3).join(", ")}. One battery cannot carry two loans.`);
      if (!old && n.machine) {
        const other = byMachine.get(n.machine);
        if (other) bad("machine", `${n.machine} already carries loan ${other}.`); else if (r.packs.has(n.machine)) bad("machine", `${n.machine} is financed already. One battery cannot carry two loans.`); else if (r.applications.some((y) => y.pack === n.machine && !y.decided)) bad("machine", `${n.machine} has an open application.`);
      }
      if (x.reasons.length) continue;
      const l = n as BookLoan;
      if (!old) { put.push(l); added++; continue; }
      const { mine, loan: now } = this.live(r, old);
      if (l.machine !== old.machine) bad("machine", `This loan is on ${old.machine}. A loan cannot move to another battery.`);
      if (l.driver !== old.driver) bad("driver", `This loan is ${old.driver}'s. Another person needs a new loan and has to agree to it.`);
      if (l.every !== old.every) bad("every", `Agreed was one instalment a ${old.every}.`);
      if (l.instalment > old.instalment) bad("instalment", `Agreed was ${rs(old.instalment)}. It cannot go up here.`);
      if (l.firstDue < old.firstDue) bad("first due", `Agreed was ${old.firstDue}. It cannot move to an earlier day.`);
      if (l.total > old.total) bad("total", `Agreed was ${rs(old.total)}. It cannot go up here.`);
      if (l.paid < old.paid) bad("paid", `${rs(old.paid)} is recorded as paid. A payment cannot disappear.`);
      if (mine && l.paid > now.paid) bad("paid", `The battery knows of ${rs(now.paid)}. Report the payment itself, so that the driver gets the days for it.`);
      if (x.reasons.length) continue;
      const change = l.total !== old.total || l.instalment !== old.instalment || l.firstDue !== old.firstDue || (!mine && l.paid !== old.paid);
      if (change && mine) { bad("loan", "The battery is connected, and the driver agreed to these terms. They stay as they are."); continue; }
      if (change) { put.push(l); updated++; } else same++;
    }
    if (book.length + added > MOST_LOANS) throw new RoomError(409, `This test book holds ${MOST_LOANS.toLocaleString("en-IN")} loans.`);
    const problems = lines.filter((x) => x.reasons.length).map((x) => ({ line: x.line, loan: x.loan.id ?? null, reasons: x.reasons, ...(o.csv && { row: x.row }) })), answer = { stored: !o.check, lines: lines.length, added, updated, same, refused: problems.length, notRead, ...(o.csv && { columns }), problems };
    if (o.check || !put.length) return { ...answer, stored: !o.check };
    const col = <K extends keyof BookLoan>(k: K) => put.map((l) => l[k]);
    await this.#db.query(
      `INSERT INTO loans (room, id, machine, driver, total, instalment, every, first_due, paid) SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::int[], $7::text[], $8::text[], $9::int[])
       ON CONFLICT (room, id) DO UPDATE SET total = LEAST(loans.total, excluded.total), instalment = excluded.instalment, first_due = excluded.first_due, paid = GREATEST(loans.paid, excluded.paid)`,
      [r.id, col("id"), col("machine"), col("driver"), col("total"), col("instalment"), col("every"), col("firstDue"), col("paid")]);
    // The log keeps the fingerprint of the list, not the names in it.
    r.audit.add(r.now, "loans.imported", null, { added, updated, same, refused: problems.length, list: sha256(text) }); r.dirty = true;
    return answer;
  }

  /** The lender got money outside this system. The same reference counts once, however often it is sent. */
  async pay(r: Room, id: string, amount: number, reference: string) {
    const row = await this.find(r.id, id), { mine, loan } = this.live(r, row), ref = `lender:${reference}`, left = loan.total - loan.paid;
    const old = (await this.#db.query(`SELECT loan, amount FROM loan_payments WHERE room = $1 AND ref = $2`, [r.id, reference]))[0];
    if (old && (old.loan !== row.id || old.amount !== amount)) throw new RoomError(409, `Reference ${reference} was used for ${rs(old.amount)} on loan ${old.loan}.`);
    if (old || (mine && r.hasPayment(ref))) return { again: true, days: 0 };
    if (amount > left) throw new RoomError(409, `Only ${rs(left)} is left to pay.`);
    if (mine) {
      // The fleet is saved first. If the server stops in between, the reference is still free and the payment can be sent again.
      const x = r.paid(mine.id, amount, "app", ref); await r.save(this.#db);
      await this.#db.query(`INSERT INTO loan_payments (room, ref, loan, amount, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [r.id, reference, row.id, amount, r.now]);
      return { again: false, days: x.days };
    }
    const done = await this.#db.query(`WITH n AS (INSERT INTO loan_payments (room, ref, loan, amount, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING amount) UPDATE loans SET paid = paid + n.amount FROM n WHERE room = $1 AND id = $3 RETURNING paid`, [r.id, reference, row.id, amount, r.now]);
    if (!done[0]) return { again: true, days: 0 };
    r.audit.add(r.now, "loan.paid", null, { loan: row.id, amount, reference, packs: [row.machine] }); r.dirty = true;
    return { again: false, days: 0 };
  }
}

/** The same routes behind two doors: the lender's page with its link, and the public API with a key. names = this key may see who the drivers are. */
export function loanRoutes(o: { loans: Loans; /** throws if another lender's loan stands in the way */ before: (r: Room, machine: string) => Promise<void>; db: Store; door: (c: Context) => Promise<{ room: Room; names: boolean }>; limit: (key: string, max: number, ms: number) => void }) {
  const { loans } = o, api = new Hono(), read = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => { const b = s.safeParse(await c.req.json().catch(() => ({}))); if (!b.success) throw new HTTPException(400, { message: b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }); return b.data; };
  // In number order, so that software can read the book page by page. ?late=1 gives the late ones, the longest first, and ?late=31-60 only that group.
  api.get("/", async (c) => {
    const { room, names } = await o.door(c), all = (await loans.all(room.id)).map((l) => loans.json(room, l, names)), open = all.filter((l) => l.state !== "paid"), late = open.filter((l) => l.daysLate > 0), sum = (l: typeof all, k: "left" | "overdue") => l.reduce((n, x) => n + x[k], 0);
    const after = (c.req.query("after") ?? "").toUpperCase(), most = Math.min(500, Math.max(1, Math.floor(Number(c.req.query("limit") ?? 100)) || 100)), want = c.req.query("late") ?? "", one = GROUPS.some(([g]) => g === want);
    if (want && want !== "1" && !one) throw new RoomError(400, `late is 1 for all late loans, or one of ${GROUPS.map(([g]) => g).join(", ")}.`);
    // In the late list a place is "days:loan", because the order is by days first.
    const place = /^(\d+):(.+)$/.exec(after), [days, id] = place ? [Number(place[1]), place[2]!] : [Infinity, ""];
    if (want && after && !place) throw new RoomError(400, "Send the value of next from the page before.");
    const list = want ? late.filter((l) => (!one || l.group === want) && (l.daysLate < days || (l.daysLate === days && l.loan > id))).sort((a, b) => b.daysLate - a.daysLate || (a.loan < b.loan ? -1 : 1)) : all.filter((l) => l.loan > after), page = list.slice(0, most), end = page.at(-1);
    const groups = GROUPS.map(([group]) => { const l = late.filter((x) => x.group === group); return { group, loans: l.length, overdue: sum(l, "overdue"), left: sum(l, "left") }; });
    return c.json({ now: room.now, totals: { loans: all.length, open: open.length, connected: open.filter((l) => l.state === "connected").length, left: sum(open, "left"), late: late.length, overdue: sum(late, "overdue"), groups }, loans: page, next: end && list.length > most ? (want ? `${end.daysLate}:${end.loan}` : end.loan) : null });
  });
  api.get("/:id", async (c) => { const { room, names } = await o.door(c), l = await loans.find(room.id, c.req.param("id")), { mine, loan } = loans.live(room, l); return c.json({ now: room.now, ...loans.json(room, l, names), dates: standing(loan, room.now, mine?.loan.excused).dates }); });
  api.post("/", async (c) => {
    const { room } = await o.door(c); o.limit(`loans:${room.id}`, 30, 60_000);
    const csv = !!c.req.header("content-type")?.includes("csv"), text = await c.req.text(), x = await loans.alone(room.id, () => loans.import(room, text, { csv, check: c.req.query("check") === "1" })); await room.save(o.db);
    return c.json(x, x.added + x.updated + x.same ? 200 : 422);
  });
  api.post("/:id/payments", async (c) => {
    const { room } = await o.door(c), b = await read(c, z.object({ amount: z.number().int().min(1), reference: z.string().trim().regex(/^[\w./-]{1,64}$/, "up to 64 letters, digits, dots, dashes and slashes") })), id = c.req.param("id");
    const x = await loans.alone(room.id, () => loans.pay(room, id, b.amount, b.reference)); await room.save(o.db);
    return c.json({ ...x, loan: loans.json(room, await loans.find(room.id, id)) });
  });
  // This only opens an application. The battery has to prove itself, the driver has to agree, and a second person decides.
  api.post("/:id/connect", async (c) => {
    const { room } = await o.door(c), b = await read(c, z.object({ area: z.string().max(40) })), l = await loans.find(room.id, c.req.param("id")), { mine } = loans.live(room, l);
    if (mine) throw new RoomError(409, `${l.machine} is connected already.`);
    if (l.paid >= l.total) throw new RoomError(409, "This loan is fully paid. No battery needs to be connected.");
    await o.before(room, l.machine);
    const { code, ...a } = room.apply({ pack: l.machine, driver: l.driver, area: b.area, principal: l.total, dailyRent: perDay(l), loan: l.id, terms: terms(l) }); await room.save(o.db);
    return c.json({ application: a.id, machine: a.pack, missing: ["the battery's proof", "the driver's agreement", "the fitting", "a second person's yes"] }, 202);
  });
  return api;
}
