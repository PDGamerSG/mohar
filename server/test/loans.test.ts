import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { dueDay, groupOf, perDay, readCsv, standing, type BookLoan } from "../src/loans.ts";
import { Room } from "../src/room.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { exampleList } from "../../web/loans-example.js";

const HEAD = "loan,machine,driver,total,instalment,every,first due,paid", DAY = 86400, at = (d: string) => Date.parse(`${d}T12:00:00+05:30`) / 1000, iso = (t: number) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);
const day = (n: number) => new Date(n * DAY * 1000).toISOString().slice(0, 10), loan = (o: Partial<BookLoan> = {}): BookLoan => ({ id: "L-1", machine: "UP-ER-1", driver: "Asha", total: 72_000_00, instalment: 4_500_00, every: "month", firstDue: "2026-01-31", paid: 0, ...o });

async function fleet(t: { after(f: () => unknown): void }) {
  const db = await openStore(process.env.TEST_DATABASE_URL ?? "", ""), trust = { vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }, s = createApp({ db, ...trust }); t.after(() => s.close());
  const send = async (path: string, headers: Record<string, string>, body?: string) => { const r = await s.app.request(path, { method: body === undefined ? "GET" : "POST", headers, ...(body !== undefined && { body }) }); return { status: r.status, json: (await r.json()) as any }; };
  const f = (await send("/api/rooms", {}, "{}")).json, json = { "content-type": "application/json" };
  return { db, trust, f, room: () => s.rooms.get(f.room)!, call: (p: string, key: string, body?: unknown) => send(`/api/rooms/${f.room}${p}`, { ...json, "x-mohar-key": key }, body === undefined ? undefined : JSON.stringify(body)),
    v1: (p: string, body?: unknown, key = f.apiKey) => send(`/api/v1${p}`, { ...json, authorization: `Bearer ${key}` }, body === undefined ? undefined : JSON.stringify(body)),
    list: (text: string, q = "", key = f.apiKey) => send(`/api/v1/loans${q}`, { "content-type": "text/csv; charset=utf-8", authorization: `Bearer ${key}` }, text) };
}

test("due dates: short months, the due day itself, and money paid in between", () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => day(dueDay(loan(), i))), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  assert.deepEqual([0, 1, 13].map((i) => day(dueDay(loan({ firstDue: "2027-12-29" }), i))), ["2027-12-29", "2028-01-29", "2029-01-29"]); assert.equal(day(dueDay(loan({ firstDue: "2027-12-31" }), 2)), "2028-02-29");
  const on = (d: string, o: Partial<BookLoan> = {}, excused = 0) => standing(loan(o), at(d), excused);
  assert.deepEqual([on("2026-01-31").daysLate, on("2026-01-31").overdue], [0, 0], "the due day is not late"); assert.deepEqual([on("2026-02-01").daysLate, on("2026-02-01").overdue], [1, 4_500_00]);
  assert.deepEqual(on("2026-03-05", { paid: 6_000_00 }).nextDue, { date: "2026-02-28", amount: 3_000_00 }); assert.equal(on("2026-03-05", { paid: 6_000_00 }).overdue, 3_000_00); assert.equal(on("2026-03-05", { paid: 6_000_00 }).daysLate, 5); assert.equal(on("2026-03-05", { paid: 6_000_00 }, 5).daysLate, 0, "five days that did not count");
  assert.deepEqual(on("2030-01-01", { total: 10_000_00 }).dates.map((x) => x.amount), [4_500_00, 4_500_00, 1_000_00], "the last instalment is what is left"); assert.equal(on("2030-01-01", { total: 10_000_00 }).overdue, 10_000_00); assert.equal(on("2030-01-01", { paid: 72_000_00 }).nextDue, null);
  // Slow and obvious against quick: the same answer on every day of four years.
  for (const every of ["day", "week", "month"] as const) for (let d = 0; d < 1460; d += 1) { const l = loan({ every, total: 9_00_000_00 }), now = at("2026-01-20") + d * DAY, today = Math.floor((now + 19800) / DAY); let n = 0; while (n * l.instalment < l.total && dueDay(l, n) < today) n++; assert.equal(standing(l, now).overdue, n * l.instalment, `${every} ${d}`); }
  for (const every of ["day", "week", "month"] as const) { const l = loan({ every }); for (let i = 0; i < 24; i++) assert.ok(Math.floor(l.instalment / perDay(l)) >= dueDay(l, i + 1) - dueDay(l, i), "an instalment lasts until the next date"); }
});

test("a list from a spreadsheet: quotes, other separators, line numbers", () => {
  assert.deepEqual(readCsv('\ufeffa;b\r\n"x;""1""";2\r\n\r\n"two\nlines";3').map((r) => [r.line, r.cells]), [[1, ["a", "b"]], [2, ['x;"1"', "2"]], [4, ["two\nlines", "3"]]]);
  assert.throws(() => readCsv('a,b\n"x,2\n3,4'), /line 2 never closes/); assert.deepEqual(readCsv("a\tb\n1\t2")[1]!.cells, ["1", "2"]);
});

test("a list of 1,000 loans loads, with a reason for each bad line", async (t) => {
  const { list, v1, room, f, db } = await fleet(t), text = exampleList(room().now) as string;
  const look = (await list(text, "?check=1")).json; assert.equal(look.stored, false); assert.equal((await v1("/loans")).json.totals.loans, 0, "a check stores nothing");
  const r = await list(text); assert.equal(r.status, 200); assert.deepEqual([r.json.stored, r.json.lines, r.json.added, r.json.refused], [true, 1000, 988, 12]);
  const why = Object.fromEntries(r.json.problems.map((p: any) => [p.line, p.reasons.map((x: any) => `${x.field}: ${x.why}`).join(" ")]));
  for (const [line, want] of [[59, /total: "much" is not an amount/], [120, /first due: 31\/02\/2026 is not a day/], [205, /paid: Missing\. Write 0/], [266, /DL-ER-0412 is financed already/], [333, /spreadsheet shortened/], [404, /We do not take phone or Aadhaar/], [470, /Write day, week or month/], [535, /More was paid than/], [592, /more than the whole loan/], [657, /machine: Missing/], [802, /same machine is on line 803/], [803, /same machine is on line 802/]] as const) assert.match(why[line] ?? "no reason", want);
  const again = (await list(text)).json; assert.deepEqual([again.added, again.updated, again.same, again.refused], [0, 0, 988, 12], "the same list twice changes nothing");
  // Page by page, every loan once.
  const got: string[] = []; for (let next: string | null = ""; next !== null;) { const p: any = (await v1(`/loans?limit=300&after=${encodeURIComponent(next)}`)).json; got.push(...p.loans.map((l: any) => l.loan)); next = p.next; } assert.equal(got.length, 988); assert.equal(new Set(got).size, 988);
  const late = (await v1("/loans?late=1&limit=500")).json; assert.ok(late.totals.late > 100 && late.totals.late < 200); assert.equal(late.loans.length, late.totals.late); assert.ok(late.loans.every((l: any, i: number) => l.daysLate > 0 && l.overdue > 0 && (!i || late.loans[i - 1].daysLate >= l.daysLate))); assert.equal(late.totals.overdue, late.loans.reduce((n: number, l: any) => n + l.overdue, 0));
  assert.equal(room().packs.size, 27, "a loan in the book connects no machine"); assert.equal((await db.query("SELECT count(*)::int AS n FROM loans WHERE room = $1", [f.room]))[0]!.n, 988);
  const log = room().audit.rows.map((x) => x.entry).filter((e) => e.includes("loans.imported")); assert.equal(log.length, 1); assert.doesNotMatch(log[0]!, /Asha/);
});

test("late loans by days: the same groups and totals as the lender's own sheet", async (t) => {
  // The Reserve Bank's own example: due on 31 March and not paid. The group changes at the end of 30 April, 30 May and 29 June, so it reads differently from the next morning on.
  const due = loan({ firstDue: "2026-03-31" }), on = (d: string) => groupOf(standing(due, at(d)).daysLate);
  assert.deepEqual(["2026-03-31", "2026-04-01", "2026-04-30", "2026-05-01", "2026-05-30", "2026-05-31", "2026-06-29", "2026-06-30"].map(on), [null, "1-30", "1-30", "31-60", "31-60", "61-90", "61-90", "over-90"]);
  const { list, v1, room, f } = await fleet(t), text = exampleList(room().now) as string, bad = new Set((await list(text)).json.problems.map((p: any) => p.line));
  // The sheet: walks from date to date in the list itself and never calls the code under test.
  const today = iso(room().now), sheet = new Map<string, { loans: number; overdue: number; left: number }>(), where = new Map<string, string>();
  for (const [i, row] of text.split("\n").entries()) {
    if (!i || bad.has(i + 1)) continue;
    const [id, , , total, instalment, every, first, paid] = row.split(",") as [string, string, string, string, string, string, string, string], [y, m, d] = first.split("-").map(Number) as [number, number, number]; let asked = 0, oldest = "";
    for (let k = 0; asked < Number(total); k++) {
      const x = every === "month" ? new Date(Date.UTC(y, m - 1 + k, 1)) : new Date(Date.UTC(y, m - 1, d + k * (every === "week" ? 7 : 1))); if (every === "month") { const month = x.getUTCMonth(); x.setUTCDate(d); while (x.getUTCMonth() !== month) x.setUTCDate(0); }
      const date = x.toISOString().slice(0, 10); if (date >= today) break; asked = Math.min(Number(total), asked + Number(instalment)); if (asked > Number(paid) && !oldest) oldest = date;
    }
    const days = oldest ? (Date.parse(today) - Date.parse(oldest)) / 86_400_000 : 0, group = days > 90 ? "over-90" : days > 60 ? "61-90" : days > 30 ? "31-60" : days > 0 ? "1-30" : "none", g = sheet.get(group) ?? { loans: 0, overdue: 0, left: 0 };
    sheet.set(group, { loans: g.loans + 1, overdue: g.overdue + (days ? asked - Number(paid) : 0) * 100, left: g.left + (Number(total) - Number(paid)) * 100 }); where.set(id, group);
  }
  const { totals } = (await v1("/loans")).json; assert.deepEqual(totals.groups.map((g: any) => g.group), ["1-30", "31-60", "61-90", "over-90"]);
  for (const { group, ...g } of totals.groups) { assert.ok(g.loans > 0, `the example has a loan in ${group}`); assert.deepEqual(g, sheet.get(group), group); }
  assert.equal(sheet.get("none")!.loans + totals.late, totals.open); assert.equal(totals.groups.reduce((n: number, g: any) => n + g.left, sheet.get("none")!.left), totals.left);
  // Page by page, every late loan once and in its group, also with a small page.
  for (const want of ["1", "1-30", "31-60", "61-90", "over-90"]) {
    const got: any[] = []; for (let next: string | null = ""; next !== null;) { const p: any = (await v1(`/loans?late=${want}&limit=7&after=${encodeURIComponent(next)}`)).json; got.push(...p.loans); next = p.next; }
    assert.deepEqual(got.map((l) => l.loan).sort(), [...where].filter(([, g]) => (want === "1" ? g !== "none" : g === want)).map(([id]) => id).sort(), want); assert.ok(got.every((l, i) => l.group === where.get(l.loan) && (!i || got[i - 1].daysLate >= l.daysLate)));
  }
  assert.match((await v1("/loans?late=60")).json.error, /1-30, 31-60, 61-90, over-90/); assert.equal((await v1("/loans?late=1&after=L-10001")).status, 400);
  const read = (await v1("/loans", undefined, f.eventsKey)).json; assert.deepEqual(read.totals.groups, totals.groups, "an auditor's key sees the totals"); assert.equal(room().packs.size, 27);
});

test("what a list may not do: change terms for the worse, lose a payment, move a loan, or carry extra data", async (t) => {
  const { list, v1, room, f, db } = await fleet(t), soon = iso(room().now + 10 * DAY), line = (o: Partial<Record<string, string | number>> = {}) => { const l: Record<string, string | number> = { loan: "HP/2026/7", machine: "UP-ER-501", driver: "Asha Kumar", total: 72000, instalment: 4500, every: "monthly", first: soon, paid: 9000, ...o }; return `${HEAD},aadhaar\n${Object.values(l).map((v) => `"${v}"`).join(",")},123412341234`; };
  const one = async (o = {}) => (await list(line(o))).json, first = await one({ total: "₹72,000" }); assert.equal(first.added, 1); assert.deepEqual(first.notRead, ["aadhaar"]); assert.doesNotMatch(JSON.stringify([await db.query("SELECT * FROM loans WHERE room = $1", [f.room]), room().audit.rows]), /123412341234/);
  for (const [o, want] of [[{ total: 80000 }, /cannot go up/], [{ instalment: 5000 }, /cannot go up/], [{ first: iso(room().now) }, /earlier day/], [{ paid: 4500 }, /payment cannot disappear/], [{ driver: "Bilal" }, /has to agree/], [{ machine: "UP-ER-502" }, /cannot move/], [{ every: "week" }, /Agreed was one instalment a month/], [{ loan: "OTHER-1" }, /already carries loan HP\/2026\/7/], [{ total: "7,2" }, /not an amount/], [{ first: "03-04-26" }, /Write the date as/]] as const) { const r = await one(o); assert.equal(r.refused, 1); assert.match(r.problems[0].reasons.map((x: any) => x.why).join(" "), want); }
  assert.equal((await list(line({ total: 80000 }))).status, 422); const better = await one({ total: 70000, instalment: 4000, first: iso(room().now + 12 * DAY), paid: 13500 }); assert.equal(better.updated, 1);
  const l = (await v1(`/loans/${encodeURIComponent("HP/2026/7")}`)).json; assert.deepEqual([l.total, l.instalment, l.paid, l.left], [70_000_00, 4_000_00, 13_500_00, 56_500_00]); assert.equal(l.dates.length, 12);
  assert.match((await list("loan,machine\nA,B")).json.error, /Missing: driver, total, instalment, every, first due, paid/); assert.match((await list(`${HEAD},emi\n1`)).json.error, /Two columns/); assert.equal((await list("")).status, 400); assert.equal((await v1("/loans", { rows: [] })).status, 400); assert.equal((await list(`${HEAD}\n${"x\n".repeat(5001)}`)).status, 413);
  const j = (await v1("/loans", { loans: [{ loan: "J-1", machine: "UP-ER-601", driver: "Devi", total: 720.5, instalment: 1000, every: "day", firstDue: soon, paid: 0, phone: "x" }, null] })).json; assert.equal(j.refused, 2); assert.deepEqual(j.notRead, ["phone"]); assert.match(j.problems[0].reasons[0].why, /in paise/); assert.equal(j.problems[1].reasons.length, 8);
  // A key that can only read sees no names and changes nothing.
  const read = await v1("/loans", undefined, f.eventsKey); assert.equal(read.json.loans.length, 1); assert.doesNotMatch(JSON.stringify(read.json), /Asha/); assert.equal((await list(line(), "", f.eventsKey)).status, 403);
});

test("a payment counts once, and never more than is left", async (t) => {
  const { list, v1, room } = await fleet(t); await list(`${HEAD}\nP-1,UP-ER-701,Asha,5000,1000,week,${iso(room().now - 9 * DAY)},0`);
  const pay = (amount: number, reference: string) => v1("/loans/P-1/payments", { amount, reference }); assert.equal((await v1("/loans/P-1")).json.daysLate, 9);
  const all = await Promise.all(Array.from({ length: 5 }, () => pay(2_000_00, "UTR-1"))); assert.equal(all.filter((x) => x.json.again === false).length, 1); assert.deepEqual([all[4]!.json.loan.paid, all[4]!.json.loan.daysLate], [2_000_00, 0]);
  assert.match((await pay(1_000_00, "UTR-1")).json.error, /was used for ₹2,000/); assert.match((await pay(4_000_00, "UTR-2")).json.error, /Only ₹3,000 is left/); assert.equal((await pay(3_000_00, "UTR-2")).json.loan.state, "paid"); assert.equal((await v1("/loans")).json.totals.open, 0);
  assert.equal((await list(`${HEAD}\nP-2,UP-ER-701,Bilal,5000,1000,week,${iso(room().now)},0`)).json.added, 1, "a paid loan frees its machine"); assert.equal((await v1("/loans/NONE/payments", { amount: 1, reference: "x" })).status, 404);
});

test("from the book to the machine: proof, the driver's yes, a second person, and then a clean clock", async (t) => {
  const { list, v1, call, room, f, db, trust } = await fleet(t), id = "DL-ER-0602", text = `${HEAD}\nC-1,${id},Asha Kumar,"72,000","4,500",month,${iso(room().now - 70 * DAY)},4500`; await list(text);
  const before = (await v1("/loans/C-1")).json; assert.ok(before.daysLate > 30); assert.equal((await v1(`/machines/${id}/limit`, { type: "stop" })).status, 404, "a loan alone stops nothing");
  assert.match((await call("/finance", f.consoleKey, { pack: id, driver: "Suresh", area: "Dwarka", rupees: 72000, rent: 350 })).json.error, /already carries loan C-1/);
  const a = await v1("/loans/C-1/connect", { area: "Dwarka" }); assert.equal(a.status, 202); assert.equal((await v1("/loans/C-1")).json.state, "waiting"); assert.equal((await v1("/loans/C-1/connect", { area: "Dwarka" })).status, 409);
  const field = (await call("/packs/DL-ER-0412/technician-link", f.consoleKey, {})).json.key, F = `/finance/${a.json.application}`; await call(`${F}/prove`, field, {}); const said = (await call(`${F}/driver-phone`, field)).json.text; assert.match(said, /loan C-1, ₹4,500 a month, ₹4,500 paid already/);
  await call(`${F}/agree`, field, { code: /tell the fitter (\d{4})/.exec(said)![1] }); await call(`${F}/fit`, field, {});
  // Money that comes in while the papers are on the way is not lost.
  await v1("/loans/C-1/payments", { amount: 4_500_00, reference: "UTR-7" }); assert.equal((await call(`${F}/decide`, f.secondKey, { ok: true })).json.decided.ok, true);
  const p = room().get(id); assert.deepEqual([p.loan.plan, p.loan.principal, p.loan.paid, p.loan.no], ["loan", 72_000_00, 9_000_00, "C-1"]); const on = (await v1("/loans/C-1")).json; assert.equal(on.state, "connected"); assert.ok(on.paidUntil > room().now, "days that were late before do not count here"); assert.equal((await v1(`/machines/${id}/limit`, { type: "stop" })).status, 422);
  const x = (await v1("/loans/C-1/payments", { amount: 4_500_00, reference: "UTR-8" })).json; assert.deepEqual([x.again, x.days, x.loan.paid], [false, 31, 13_500_00]); assert.equal(x.loan.paidUntil, on.paidUntil + 31 * DAY); assert.equal((await v1("/loans/C-1/payments", { amount: 4_500_00, reference: "UTR-8" })).json.again, true); assert.equal((await v1("/loans/C-1/payments", { amount: 4_500_00, reference: "UTR-7" })).json.again, true); assert.equal(room().get(id).loan.paid, 13_500_00);
  const later = (paid: number) => text.replace(/,4500$/, `,${paid}`); assert.equal((await list(later(9000))).json.same, 1, "the lender's whole list can be sent again"); assert.match((await list(later(18000))).json.problems[0].reasons[0].why, /Report the payment itself/);
  // Days that did not count move the dates, and the answer says how many there were, so that the lender's own sheet can be compared.
  const was = (await v1("/loans/C-1")).json; room().get(id).loan.excused = 5; const moved = (await v1("/loans/C-1")).json; assert.deepEqual([was.excused, moved.excused], [0, 5]); assert.equal(Date.parse(moved.nextDue.date) - Date.parse(was.nextDue.date), 5 * DAY * 1000); assert.equal(moved.daysLate, Math.max(0, was.daysLate - 5));
  // The fleet is read again from the database: the loan is still the same one.
  await room().save(db); const back = (await Room.load(db, f.room, trust))!; assert.equal(back.get(id).loan.no, "C-1"); assert.equal(back.get(id).loan.paid, 13_500_00); back.dispose();
});
