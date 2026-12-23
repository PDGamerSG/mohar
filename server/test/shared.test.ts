import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

const DAY = 86400, HEAD = "loan,machine,driver,total,instalment,every,first due,paid", ID = "DL-ER-0602";
async function town(t: { after(f: () => unknown): void }) {
  const db = await openStore(process.env.TEST_DATABASE_URL ?? "", ""), s = createApp({ db, vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const send = async (path: string, headers: Record<string, string>, body?: string) => { const r = await s.app.request(path, { method: body === undefined ? "GET" : "POST", headers, ...(body !== undefined && { body }) }); return { status: r.status, json: (await r.json()) as any }; };
  const lender = async (name: string) => {
    const f = (await send("/api/rooms", {}, "{}")).json, call = (p: string, body?: unknown, key = f.consoleKey) => send(`/api/rooms/${f.room}${p}`, { "content-type": "application/json", "x-mohar-key": key }, body === undefined ? undefined : JSON.stringify(body)), room = () => s.rooms.get(f.room)!;
    return { name, f, call, room, book: (loan: string, machine: string, paid = 0) => send("/api/v1/loans", { "content-type": "text/csv", authorization: `Bearer ${f.apiKey}` }, `${HEAD}\n${loan},${machine},${name},72000,4500,month,${new Date((room().now + 10 * DAY) * 1000).toISOString().slice(0, 10)},${paid}`),
      v1: (p: string, body: unknown) => send(`/api/v1${p}`, { "content-type": "application/json", authorization: `Bearer ${f.apiKey}` }, JSON.stringify(body)),
      apply: (pack = ID) => call("/finance", { pack, driver: name, area: "Dwarka", rupees: 72000, rent: 350 }),
      /** proof, the driver's yes and the fitting. The second person comes later */
      ready: async (id: string) => { const field = (await call("/packs/DL-ER-0412/technician-link", {})).json.key, F = `/finance/${id}`; await call(`${F}/prove`, {}, field); const said = (await call(`${F}/driver-phone`, undefined, field)).json.text; await call(`${F}/agree`, { code: /tell the fitter (\d{4})/.exec(said)![1] }, field); assert.equal((await call(`${F}/fit`, {}, field)).status, 200); },
      decide: (id: string) => call(`/finance/${id}/decide`, { ok: true }, f.secondKey), shared: async () => (await call("/shared")).json, log: () => room().audit.rows.map((x) => x.entry).filter((e) => e.includes('"shared.')) };
  };
  const together = async (...l: Awaited<ReturnType<typeof lender>>[]) => { for (const x of l.slice(1)) assert.equal((await x.call("/shared/join", { code: (await l[0]!.call("/shared/invite", {})).json.code })).status, 200); };
  return { db, lender, together };
}

test("an invitation lets in one lender, once, and strangers see nothing", async (t) => {
  const { lender, db } = await town(t), a = await lender("Asha"), b = await lender("Bilal"), c = await lender("Chandan");
  assert.equal((await a.shared()).member, false); const { code } = (await a.call("/shared/invite", {})).json; assert.equal((await db.query("SELECT 1 FROM shared_invites WHERE code = $1", [code])).length, 0, "only the fingerprint is stored");
  assert.equal((await b.call("/shared/join", { code: "guess" })).status, 404); const both = await Promise.all([b.call("/shared/join", { code }), c.call("/shared/join", { code })]); assert.deepEqual(both.map((x) => x.status === 200).sort(), [false, true]);
  assert.equal((await a.shared()).lenders, 2); assert.equal((await a.call("/shared/join", { code: (await a.call("/shared/invite", {})).json.code })).status, 409); assert.equal((await a.call("/shared", undefined, a.f.secondKey)).status, 403);
  const late = (await a.call("/shared/invite", {})).json.code; await db.query("UPDATE shared_invites SET until = 1"); const out = both[0]!.status === 200 ? c : b; assert.equal((await out.call("/shared/join", { code: late })).status, 404, "too old");
  // Without a register, and in another register, nothing is asked and nothing is refused.
  await a.book("A-1", ID); assert.equal((await out.apply()).status, 200); assert.equal((await a.shared()).questions.length, 0); assert.equal((await a.log()).filter((x) => x.includes("question")).length, 0);
});

test("a loan on paper gets one question: yes refuses, no frees, and silence frees after two days", async (t) => {
  const { lender, together } = await town(t), a = await lender("Asha"), b = await lender("Bilal"), c = await lender("Chandan"); await together(a, b, c);
  for (const [n, m] of [["A-1", ID], ["A-2", "DL-ER-0603"], ["A-3", "DL-ER-0604"]] as const) assert.equal((await a.book(n, m)).json.added, 1);
  const first = await b.apply(); assert.equal(first.status, 409); assert.match(first.json.error, /We asked whether that loan is still open/); assert.doesNotMatch(JSON.stringify([first.json, await b.shared(), b.log()]), new RegExp(`Asha|A-1|${a.f.room}`), "the second lender does not learn who it is");
  await b.apply(); await c.apply(); let s = await a.shared(); assert.deepEqual(s.questions, [{ machine: ID, answer: null }], "three attempts, one question"); assert.doesNotMatch(JSON.stringify([s, a.log()]), new RegExp(`Bilal|Chandan|${b.f.room}|${c.f.room}`)); assert.equal(b.room().applications.length, 0);
  assert.equal((await b.call("/shared/answer", { machine: ID, open: false })).status, 404, "only the holder can answer"); assert.equal((await a.call("/shared/answer", { machine: ID, open: true })).status, 200);
  b.room().now += 5 * DAY; for (const x of [b, c]) assert.match((await x.apply()).json.error, /says that its loan on DL-ER-0602 is still open/);
  assert.equal((await a.call("/shared/answer", { machine: ID, open: false })).status, 200); assert.equal((await b.apply()).status, 200); assert.equal((await a.call("/shared/answer", { machine: ID, open: true })).status, 404, "a no cannot be taken back");
  // Silence.
  assert.equal((await b.apply("DL-ER-0603")).status, 409); b.room().now += 2 * DAY - 3600; assert.equal((await b.apply("DL-ER-0603")).status, 409); b.room().now += 3601; assert.equal((await b.apply("DL-ER-0603")).status, 200); assert.equal((await c.apply("DL-ER-0603")).status, 409, "another lender starts its own two days");
  // A loan that is paid stands in nobody's way.
  assert.equal((await b.apply("DL-ER-0604")).status, 409); await a.v1("/loans/A-3/payments", { amount: 72_000_00, reference: "UTR-1" }); assert.equal((await b.apply("DL-ER-0604")).status, 200); assert.equal((await a.shared()).questions.some((q: any) => q.machine === "DL-ER-0604"), false);
});

test("the battery proved itself to one lender: everybody else is refused until that loan is paid", async (t) => {
  const { lender, together, db } = await town(t), a = await lender("Asha"), b = await lender("Bilal"), c = await lender("Chandan"); await together(a, b);
  // Both write an application while the battery is free, and both approve at the same moment.
  const [x, y] = [(await a.apply()).json.id, (await b.apply()).json.id] as [string, string]; assert.equal((await a.decide(x)).status, 409, "nothing is proved yet"); assert.equal((await db.query("SELECT 1 FROM shared_held")).length, 0, "a refused approval holds nothing");
  await a.ready(x); await b.ready(y); const both = await Promise.all([a.decide(x), b.decide(y)]); assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const [won, lost] = both[0]!.status === 200 ? [a, b] : [b, a]; assert.ok(won.room().packs.has(ID)); assert.ok(!lost.room().packs.has(ID)); assert.match(both.find((r) => r.status === 409)!.json.error, /Another lender/);
  // Over the API and from the loan book as well. The book may hold the line, because that lender has paid already, and both see it.
  assert.equal((await lost.book("L-9", ID)).json.refused, 1, "the open application comes first"); await lost.call(`/finance/${lost === a ? x : y}/decide`, { ok: false }, lost.f.secondKey); assert.equal((await lost.book("L-9", ID)).json.added, 1);
  assert.match((await lost.v1("/loans/L-9/connect", { area: "Dwarka" })).json.error, /has financed DL-ER-0602 already/); assert.deepEqual((await lost.shared()).twice, [{ machine: ID, loan: "L-9", how: "connected" }]); assert.deepEqual((await won.shared()).twice, [{ machine: ID, loan: null, how: "book" }]);
  // Example batteries are the same for every visitor, so they never count.
  assert.equal((await lost.shared()).twice.length, 1);
  const p = won.room().get(ID); won.room().paid(ID, p.loan.principal, "app", "all"); assert.equal((await lost.shared()).twice.length, 0); assert.equal((await lost.v1("/loans/L-9/connect", { area: "Dwarka" })).status, 202);
  // Batteries financed before a lender joined come along.
  const z = (await c.apply("DL-ER-0603")).json.id; await c.ready(z); assert.equal((await c.decide(z)).status, 200); await together(a, c); assert.match((await b.apply("DL-ER-0603")).json.error, /has financed DL-ER-0603 already/);
});
