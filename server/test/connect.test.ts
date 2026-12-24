import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { looks, MAY } from "../src/connect.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { chargerNumber, checkAsk, checkPermit, MAY as PHONE_MAY } from "../../web/checks.js";

const EV = "DL-ER-0421", PAID = "DL-ER-0427", ABC = "abcdefghijkmnpqrstuvwxyz23456789";
const sha = (s: string) => createHash("sha256").update(s).digest("hex"), id8 = () => [...randomBytes(8)].map((b) => ABC[b % 32]).join(""), now = () => Math.floor(Date.now() / 1000);
function newKey() { const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }); return { key: publicKey.export({ format: "der", type: "spki" }).subarray(-65).toString("hex"), sign: (t: string) => signText(privateKey, t) }; }
const signText = (k: KeyObject, t: string) => sign("sha256", Buffer.from(t), { key: k, dsaEncoding: "ieee-p1363" }).toString("hex");
type Key = ReturnType<typeof newKey>;

async function town(t: { after(f: () => unknown): void }) {
  const db = await openStore(process.env.TEST_DATABASE_URL ?? "", ""), s = createApp({ db, vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const send = async (method: string, path: string, headers: Record<string, string> = {}, body?: string) => { const r = await s.app.request(path, { method, headers, ...(body !== undefined && { body }) }); return { status: r.status, json: (await r.json()) as any }; };
  const f = (await send("POST", "/api/rooms", {}, "{}")).json, C = `/api/v1/connect/${f.room}`, room = () => s.rooms.get(f.room)!;
  const call = (k: Key, method: string, path: string, body?: unknown, o: { at?: number; headers?: Record<string, string> } = {}) => { const text = body === undefined ? "" : JSON.stringify(body), at = o.at ?? now(); return send(method, C + path, { ...o.headers, "mohar-signature": `${at}.${k.sign(`MOHAR-CALL:${method}:${C}${path}:${at}:${sha(text)}`)}` }, body === undefined ? undefined : text); };
  const card = async (pack: string) => (await send("POST", `/api/rooms/${f.room}/packs/${pack}/driver-link`, { "x-mohar-key": f.consoleKey }, "{}")).json.key as string;
  const claim = (k: Key, pack: string, cardKey: string, sale?: string) => send("POST", `${C}/ev/${pack}/claim`, { "x-mohar-key": cardKey }, JSON.stringify({ key: k.key, proof: k.sign(`MOHAR-CLAIM:${JSON.stringify([f.room, pack, k.key])}`), ...(sale && { sale }) }));
  const owner = async (pack = EV) => { const k = newKey(); assert.equal((await claim(k, pack, await card(pack))).status, 200); return k; };
  const status = (id: string, to: string, key = f.registryKey) => send("POST", `${C}/companies/${id}/status`, { "x-mohar-key": key }, JSON.stringify({ status: to }));
  const join = (k: Key, name: string, kind: string) => send("POST", `${C}/companies`, {}, JSON.stringify({ name, kind, key: k.key, proof: k.sign(`MOHAR-JOIN:${JSON.stringify([f.room, name, kind, k.key])}`) }));
  const company = async (name: string, kind: string, check = true) => {
    const k = newKey(), { json } = await join(k, name, kind); assert.ok(json.id, json.error); if (check) await status(json.id, "checked");
    const as = (method: string, path: string, body?: unknown) => call(k, method, path, body, { headers: { "mohar-company": json.id } });
    const ask = async (o: object = {}) => { const a = { kind: "ask", room: f.room, id: id8(), company: json.id, needs: ["charge"], wants: ["live"], hours: 24, most: 50_000, why: "Charging at plug 2", at: Math.max(now(), room().now), ...o }, text = JSON.stringify(a), r = await as("POST", "/asks", { ask: text, signature: k.sign(`MOHAR-ASK:${text}`) }); return { a, r }; };
    return { k, id: json.id as string, name, as, ask };
  };
  type Co = Awaited<ReturnType<typeof company>>;
  const permitFor = (c: Co, a: any, o: object = {}) => ({ kind: "permit", room: f.room, pack: EV, id: a.id, company: c.id, name: c.name, companyKey: c.k.key, may: [...a.needs, ...a.wants], most: a.most, from: a.at, until: a.at + a.hours * 3600, ...o });
  const give = async (k: Key, c: Co, a: any, o: object = {}, by = k) => { const nonce = randomBytes(32).toString("hex"), pack = (o as any).pack ?? EV; await call(k, "POST", `/ev/${pack}/asks/${a.id}/open`, { nonce }); const permit = JSON.stringify(permitFor(c, a, o)); return call(k, "POST", `/ev/${pack}/permits`, { permit, signature: by.sign(`MOHAR-PERMIT:${permit}`) }); };
  return { db, f, C, send, call, room, card, claim, owner, join, status, company, give, state: async (k: Key, pack = EV) => (await call(k, "GET", `/ev/${pack}`)).json };
}

test("both sides prove themselves, the owner allows a charge, sees it and ends it", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), { a, r } = await c.ask(); assert.equal(r.status, 200, r.json.error);
  const x = (await w.send("GET", `${w.C}/asks/${a.id}`)).json, seen = await checkAsk(x, x.registryKey, x.now); assert.equal(seen.genuine, true, JSON.stringify(seen.checks));
  assert.equal((await c.as("GET", `/asks/${a.id}/answer`)).json.number, null, "no number before a phone opened it");
  const nonce = "ab".repeat(32); assert.equal((await w.call(k, "POST", `/ev/${EV}/asks/${a.id}/open`, { nonce })).status, 200);
  assert.equal((await c.as("GET", `/asks/${a.id}/answer`)).json.number, await chargerNumber(a.id, nonce));
  assert.equal((await w.give(k, c, a, { most: 30_000 })).status, 200);
  const ans = (await c.as("GET", `/asks/${a.id}/answer`)).json; assert.equal(ans.state, "allowed"); assert.equal((await checkPermit(ans.permit, w.f.room, ans.now)).genuine, true);
  assert.equal((await c.as("GET", `/permits/${a.id}/live`)).status, 200);
  assert.deepEqual((await c.as("POST", `/permits/${a.id}/charge`, { ref: "bill-1", amount: 20_000 })).json, { already: false, left: 10_000 });
  assert.deepEqual((await c.as("POST", `/permits/${a.id}/charge`, { ref: "bill-1", amount: 20_000 })).json, { already: true, left: 10_000 }, "the same bill counts once");
  const over = await c.as("POST", `/permits/${a.id}/charge`, { ref: "bill-2", amount: 10_001 }); assert.equal(over.status, 403); assert.match(over.json.error, /₹100 is left/);
  const s = await w.state(k); assert.equal(s.permits[0].spent, 20_000); assert.deepEqual(s.uses.map((u: any) => u.what).sort(), ["charge", "live"]);
  assert.equal((await w.call(k, "POST", `/ev/${EV}/permits/${a.id}/end`, {})).status, 200);
  assert.match((await c.as("GET", `/permits/${a.id}/live`)).json.error, /ended this permit/);
});
test("two bills at the same moment cannot spend the same money", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask(); await w.give(k, c, a);
  const l = await Promise.all(["b-01", "b-02", "b-03", "b-03"].map((ref) => c.as("POST", `/permits/${a.id}/charge`, { ref, amount: 20_000 })));
  assert.ok(l.every((x) => x.status === 200 || x.status === 403)); assert.equal((await w.state(k)).permits[0].spent, 40_000);
});
test("a company nobody checked shows red on the phone and gets no permit", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Fast EV Helpdesk", "charging", false), { a, r } = await c.ask(); assert.equal(r.status, 200);
  const x = (await w.send("GET", `${w.C}/asks/${a.id}`)).json, seen = await checkAsk(x, x.registryKey, x.now); assert.deepEqual(seen.checks.map((q: any) => q.ok), [false, true, true, true]);
  assert.equal((await w.give(k, c, a)).status, 403);
  assert.equal((await w.status(c.id, "checked", w.f.consoleKey)).status, 403, "a lender's key does not open the registry");
});
test("the phone finds a changed name, a changed ask, another registry and an old ask", async (t) => {
  const w = await town(t), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask(), x = (await w.send("GET", `${w.C}/asks/${a.id}`)).json, bad = async (y: any, reg = x.registryKey, at = x.now) => (await checkAsk(y, reg, at)).genuine;
  assert.equal(await bad(x), true); assert.equal(await bad({ ...x, company: { ...x.company, name: "Delhi Police" } }), false);
  assert.equal(await bad({ ...x, ask: x.ask.replace('"most":50000', '"most":90000') }), false);
  assert.equal(await bad({ ...x, registryKey: newKey().key }), false); assert.equal(await bad(x, newKey().key), false); assert.equal(await bad(x, x.registryKey, x.now + 601), false);
});
test("no company can ask for more than its type allows, and nobody for a place or a stop", async (t) => {
  const w = await town(t), c = await w.company("Okhla EV Garage", "service"); assert.deepEqual(PHONE_MAY, MAY, "phone and server keep the same list");
  assert.ok(!JSON.stringify(MAY).match(/place|location|stop|driver/));
  for (const [o, code] of [[{ needs: ["theft"], wants: [], most: 0 }, 403], [{ needs: ["place"], wants: [], most: 0 }, 400], [{ needs: ["stop"], wants: [], most: 0 }, 400], [{ needs: ["live"], wants: [], most: 0, hours: 169 }, 403], [{ needs: ["live"], wants: ["live"], most: 0 }, 400], [{ needs: ["live"], wants: [], most: 500 }, 400]] as const) assert.equal((await c.ask(o)).r.status, code, JSON.stringify(o));
});
test("the server refuses a permit that says more than the ask, or that another key signed", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), other = await w.company("Uttar Plug Points", "charging"), { a } = await c.ask({ wants: [] });
  for (const o of [{ may: ["charge", "live"] }, { most: 50_001 }, { until: a.at + 25 * 3600 }, { company: other.id }, { name: "Uttar Plug Points" }, { companyKey: other.k.key }, { may: ["live"], most: 0 }]) assert.equal((await w.give(k, c, a, o)).status, 400, JSON.stringify(o));
  assert.equal((await w.give(k, c, a, {}, newKey())).status, 400); assert.equal((await w.give(k, c, a)).status, 200); assert.equal((await w.give(k, c, a)).status, 409, "one ask, one permit");
});
test("a permit changed in the database opens nothing", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask({ wants: [] }); await w.give(k, c, a);
  assert.equal((await c.as("GET", `/permits/${a.id}/live`)).status, 403);
  await w.db.query(`UPDATE permits SET entry = replace(entry, '["charge"]', '["charge","live"]') WHERE room = $1`, [w.f.room]);
  assert.match((await c.as("GET", `/permits/${a.id}/live`)).json.error, /did not sign/);
});
test("optional things stay closed unless the owner opens them, and another company cannot use the permit", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Okhla EV Garage", "service"), other = await w.company("Rohini Garage", "service"), { a } = await c.ask({ needs: ["live"], wants: ["history"], most: 0 }); await w.give(k, c, a, { may: ["live"] });
  assert.equal((await c.as("GET", `/permits/${a.id}/live`)).status, 200); assert.match((await c.as("GET", `/permits/${a.id}/history`)).json.error, /did not allow/); assert.equal((await other.as("GET", `/permits/${a.id}/live`)).status, 404);
});
test("a permit ends by itself, also when only the demo clock moves", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Okhla EV Garage", "service"), { a } = await c.ask({ needs: ["history", "service"], wants: [], hours: 24, most: 0 }); await w.give(k, c, a);
  assert.equal((await c.as("POST", `/permits/${a.id}/service`, { ref: "job-7", words: "Terminals cleaned" })).status, 200); assert.equal((await c.as("GET", `/permits/${a.id}/history`)).json.service[0].words, "Terminals cleaned");
  w.room().advance(25 * 3600); assert.match((await c.as("GET", `/permits/${a.id}/history`)).json.error, /time of this permit is over/); assert.equal((await w.state(k)).permits[0].why, "Its time was over.");
});
test("a suspended company loses everything at once", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Suraksha Motor Cover", "insurance"), { a } = await c.ask({ needs: ["theft"], wants: [], most: 0 }); await w.give(k, c, a);
  assert.deepEqual((await c.as("GET", `/permits/${a.id}/theft`)).json.cases, []); await w.status(c.id, "suspended"); assert.equal((await c.as("GET", `/permits/${a.id}/theft`)).status, 403);
  assert.equal((await w.send("GET", w.C)).json.companies[0].seal, null);
});
test("one phone holds an EV. A new card ends the old phone and its permits", async (t) => {
  const w = await town(t), k = await w.owner(), old = await w.card(EV), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask(); await w.give(k, c, a);
  assert.equal((await w.claim(newKey(), EV, old)).status, 409); assert.equal((await w.claim(newKey(), EV, "wrong")).status, 403);
  const card = (await w.send("POST", `/api/rooms/${w.f.room}/packs/${EV}/new-phone`, { "x-mohar-key": w.f.consoleKey }, "{}")).json.key;
  assert.equal((await w.call(k, "GET", `/ev/${EV}`)).status, 401); assert.match((await c.as("GET", `/permits/${a.id}/live`)).json.error, /phone was replaced/); assert.equal((await w.claim(newKey(), EV, old)).status, 403);
  const next = newKey(); assert.equal((await w.claim(next, EV, card)).status, 200); assert.deepEqual((await w.state(next)).permits, [], "the new phone does not see the old owner's companies"); assert.equal((await c.as("GET", `/permits/${a.id}/live`)).status, 403);
});
test("an EV with a loan or a theft report cannot be handed over. A paid one can, once", async (t) => {
  const w = await town(t), k = await w.owner(); assert.equal((await w.call(k, "POST", `/ev/${EV}/sell`, {})).status, 409);
  const seller = await w.owner(PAID), agent = (await w.send("POST", `/api/rooms/${w.f.room}/packs/${PAID}/collector-link`, { "x-mohar-key": w.f.consoleKey }, "{}")).json.key; await w.send("POST", `/api/rooms/${w.f.room}/collector/cash`, { "x-mohar-key": agent }, JSON.stringify({ id: crypto.randomUUID(), pack: PAID, rupees: 350 }));
  const { json } = await w.call(seller, "POST", `/ev/${PAID}/sell`, {}); assert.ok(json.path, json.error); const sale = /sale=(.+)$/.exec(json.path)![1]!, buyer = newKey();
  assert.equal((await w.claim(newKey(), PAID, "", "x".repeat(20))).status, 403); assert.equal((await w.call(seller, "GET", `/ev/${PAID}`)).status, 200, "a wrong code changes nothing");
  w.room().reportStolen(PAID, "gone"); assert.equal((await w.claim(buyer, PAID, "", sale)).status, 409); w.room().theftBack(PAID);
  assert.equal((await w.claim(buyer, PAID, "", sale)).status, 200); assert.equal((await w.call(seller, "GET", `/ev/${PAID}`)).status, 401); assert.equal((await w.claim(newKey(), PAID, "", sale)).status, 403); assert.equal((await w.state(buyer, PAID)).pack, PAID);
});
test("a stolen EV gets no charge", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask(); await w.give(k, c, a); w.room().reportStolen(EV, "gone");
  assert.match((await c.as("POST", `/permits/${a.id}/charge`, { ref: "bill-1", amount: 5000 })).json.error, /reported stolen/);
});
test("a call that is old, changed or signed by somebody else is refused", async (t) => {
  const w = await town(t), k = await w.owner(); assert.equal((await w.call(k, "GET", `/ev/${EV}`, undefined, { at: now() - 121 })).status, 401); const wrong = await w.call(newKey(), "GET", `/ev/${EV}`); assert.equal(wrong.status, 401); assert.ok(wrong.json.now);
  const at = now(), sig = `${at}.${k.sign(`MOHAR-CALL:POST:${w.C}/ev/${EV}/end-all:${at}:${sha("{}")}`)}`; assert.equal((await w.send("POST", `${w.C}/ev/${EV}/end-all`, { "mohar-signature": sig }, '{"a":1}')).status, 401); assert.equal((await w.send("GET", `${w.C}/ev/${EV}`, { "mohar-signature": sig })).status, 401);
});
test("a second phone cannot answer an ask that another phone opened, and a no is final", async (t) => {
  const w = await town(t), k = await w.owner(), k2 = await w.owner("DL-ER-0424"), c = await w.company("Yamuna Charging", "charging"), { a } = await c.ask(); await w.call(k, "POST", `/ev/${EV}/asks/${a.id}/open`, { nonce: "cd".repeat(32) });
  assert.equal((await w.call(k2, "POST", `/ev/DL-ER-0424/asks/${a.id}/open`, { nonce: "ef".repeat(32) })).status, 409); assert.equal((await w.call(k, "POST", `/ev/${EV}/asks/${a.id}/no`, {})).status, 200); assert.equal((await c.as("GET", `/asks/${a.id}/answer`)).json.state, "declined"); assert.equal((await w.give(k, c, a)).status, 409);
});
test("a name that looks like another company's is refused", async (t) => {
  const w = await town(t); await w.company("Yamuna Charging", "charging");
  for (const n of ["yamuna charging", "Yamuna-Chargin g", "Yamuna Charg1ng", "Yamuna Charglng"]) assert.equal((await w.join(newKey(), n, "service")).status, 409, n);
  assert.equal((await w.join(newKey(), "Yаmuna Charging", "service")).status, 400, "a Cyrillic letter"); assert.equal(looks("Barn"), looks("Bam"));
});
test("the lender's log never names a company that an owner uses", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Suraksha Motor Cover", "insurance"), { a } = await c.ask({ needs: ["history"], wants: [], most: 0 }); await w.give(k, c, a);
  const mine = w.room().audit.entries(EV).map((e) => JSON.stringify(e)); assert.ok(mine.some((e) => e.includes("company.permit"))); assert.ok(!mine.some((e) => e.includes("Suraksha") || e.includes(c.id)));
});
test("a new permit replaces the old one of the same company", async (t) => {
  const w = await town(t), k = await w.owner(), c = await w.company("Yamuna Charging", "charging"), one = (await c.ask()).a, two = (await c.ask()).a; await w.give(k, c, one); assert.equal((await w.give(k, c, two)).status, 200);
  assert.equal((await c.as("GET", `/permits/${one.id}/live`)).status, 403); assert.equal((await c.as("GET", `/permits/${two.id}/live`)).status, 200); assert.equal((await w.state(k)).permits.filter((p: any) => p.ended === null).length, 1);
});
