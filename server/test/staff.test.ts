import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { rightsFor, ROLES, type StaffRole } from "../src/staff.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { checkEvidence } from "../../web/checks.js";

const R = "DL-ER-0412", sha = (s: string) => createHash("sha256").update(s).digest("hex"), now = () => Math.floor(Date.now() / 1000);
function newKey() { const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }); return { key: publicKey.export({ format: "der", type: "spki" }).subarray(-65).toString("hex"), sign: (t: string) => sign("sha256", Buffer.from(t), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("hex") }; }
type Key = ReturnType<typeof newKey>; type Person = { id: string; k: Key };

type T = { after(f: () => unknown): void }; type Server = ReturnType<typeof createApp>;
const server = (db: Awaited<ReturnType<typeof openStore>>) => createApp({ db, vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() });
/** near: another lender on the same server. */
async function lender(t: T, near?: { db: Awaited<ReturnType<typeof openStore>>; s: Server }) {
  const db = near?.db ?? await openStore(process.env.TEST_DATABASE_URL ?? "", ""), s = near?.s ?? server(db); if (!near) t.after(() => s.close());
  const send = async (method: string, path: string, headers: Record<string, string> = {}, body?: string | ReadableStream, on: Server = s) => { const r = await on.app.request(path, { method, headers, ...(body !== undefined && { body, duplex: "half" }) } as RequestInit); return { status: r.status, json: (await r.json()) as any }; };
  const f = (await send("POST", "/api/rooms", {}, "{}")).json, B = `/api/rooms/${f.room}`, room = () => s.rooms.get(f.room)!;
  const shared = (method: string, path: string, body?: unknown, key = f.consoleKey) => send(method, B + path, { "x-mohar-key": key }, body === undefined ? undefined : JSON.stringify(body));
  const signature = (k: Key, method: string, path: string, text: string, at = now()) => `${at}.${k.sign(`MOHAR-CALL:${method}:${B}${path}:${at}:${sha(text)}`)}`;
  const as = (p: Person, method: string, path: string, body?: unknown, o: { at?: number; signature?: string; on?: Server; held?: ReadableStream } = {}) => { const text = body === undefined ? "" : JSON.stringify(body); return send(method, B + path, { "mohar-staff": p.id, "mohar-signature": o.signature ?? signature(p.k, method, path, text, o.at), ...(o.held && { "content-length": String(text.length) }) }, o.held ?? (body === undefined ? undefined : text), o.on); };
  const proof = (k: Key, id: string) => ({ key: k.key, proof: k.sign(`MOHAR-STAFF:${JSON.stringify([f.room, id, k.key])}`) });
  const start = async (name = "Meera Joshi"): Promise<Person> => { const k = newKey(), r = await shared("POST", "/staff/start", { name, ...proof(k, "first") }); assert.equal(r.status, 200, r.json.error); return { id: r.json.id, k }; };
  const join = (id: string, code: string, k = newKey()) => send("POST", `${B}/staff/${id}/join`, {}, JSON.stringify({ code, ...proof(k, id) })).then((r) => ({ ...r, k }));
  const add = async (boss: Person, name: string, role: StaffRole): Promise<Person> => { const r = await as(boss, "POST", "/staff", { name, role }); assert.equal(r.status, 200, r.json.error); const j = await join(r.json.id, r.json.code); assert.equal(j.status, 200, j.json.error); return { id: r.json.id, k: j.k }; };
  const log = () => room().audit.rows.map((x) => JSON.parse(x.entry));
  return { s, db, f, B, send, shared, as, signature, start, join, add, log, room };
}

test("without staff accounts nothing changes: the shared link works, and the log names nobody", async (t) => {
  const l = await lender(t); assert.equal((await l.shared("POST", `/packs/${R}/pause`, {})).json.ok, true);
  assert.equal((await l.shared("GET", "/staff")).json.on, false); assert.ok(l.log().every((x) => !("who" in x)));
});

test("the first manager signs in, and from then on the shared links open nothing", async (t) => {
  const l = await lender(t), meera = await l.start();
  for (const [m, p] of [["GET", "/state"], ["GET", "/audit"], ["GET", "/finance"], ["GET", "/loans"], ["GET", "/shared"], ["GET", "/register"], ["GET", "/staff"], ["POST", `/packs/${R}/pause`], ["POST", `/packs/${R}/driver-link`]] as const) { const r = await l.shared(m, p, m === "POST" ? {} : undefined); assert.equal(r.status, 403, p); assert.match(r.json.error, /staff accounts/, p); }
  assert.equal((await l.shared("GET", "/finance", undefined, l.f.secondKey)).status, 403, "nor does the second person's link");
  assert.equal((await l.as(meera, "GET", "/state")).status, 200); assert.equal((await l.shared("GET", "/guardian", undefined, l.f.guardianKey)).status, 200, "the guardian is not the lender's staff");
  const again = newKey(); assert.equal((await l.shared("POST", "/staff/start", { name: "Somebody Else", key: again.key, proof: again.sign(`MOHAR-STAFF:${JSON.stringify([l.f.room, "first", again.key])}`) })).status, 403, "nobody can start it a second time");
});

test("the log names who did it, and it is locked in", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer");
  assert.equal((await l.as(asha, "POST", `/packs/${R}/pause`, {})).json.ok, true);
  const did = l.log().filter((x) => x.who === asha.id && x.pack === R).map((x) => x.kind); assert.ok(did.includes("decision.allowed"), did.join());
  assert.equal(l.log().find((x) => x.kind === "staff.invited").who, meera.id); assert.equal(l.log().find((x) => x.kind === "staff.joined" && x.data.id === asha.id).who, asha.id);
  const shown = (await l.as(meera, "GET", "/staff/log")).json.rows; assert.ok(shown.some((x: any) => x.name === "Asha Verma" && x.pack === R));
  assert.ok((await l.as(meera, "GET", `/staff/log?who=${meera.id}`)).json.rows.every((x: any) => x.who === meera.id));
  assert.equal(l.room().audit.verify().ok, true); const i = l.room().audit.rows.findIndex((x) => JSON.parse(x.entry).who === asha.id), row = l.room().audit.rows[i]!, was = row.entry; row.entry = was.replace(asha.id, meera.id); assert.equal(l.room().audit.verify().ok, false, "a changed name breaks the chain"); row.entry = was;
});

test("a driver's evidence shows a number, never the name of a member of staff", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"); await l.as(asha, "POST", `/packs/${R}/pause`, {});
  const e = (await l.as(asha, "GET", `/evidence/${R}`)).json, text = JSON.stringify(e); assert.ok(text.includes(asha.id)); const about = l.log().filter((x) => x.pack === R && x.seq > 12); assert.ok(about.some((x) => x.kind === "guardian.signed")); assert.ok(about.filter((x) => /^(guardian|pack)\./.test(x.kind)).every((x) => !x.who), "the guardian and the battery decide for themselves"); assert.doesNotMatch(text, /Asha|Verma|Meera|Joshi/); assert.ok((await checkEvidence(e)).checks.every((c: any) => c.ok !== false));
});

test("what the battery and the demo world do carries no name, also when a person skipped the clock", async (t) => {
  const l = await lender(t), meera = await l.start(); await l.as(meera, "POST", `/packs/${R}/pause`, {}); const from = l.log().length;
  await l.as(meera, "POST", "/clock", { skipMinutes: 4320 }); await l.as(meera, "POST", `/packs/${R}/simulate`, { mode: "park" }); await l.as(meera, "POST", `/packs/DL-ER-0424/tamper`, {}); await l.as(meera, "POST", "/clock", { skipMinutes: 60 });
  const later = l.log().slice(from); assert.ok(later.length > 3); assert.deepEqual(later.filter((x) => x.who).map((x) => x.kind), []);
});

test("two people at the same moment: each entry gets the right one", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"), kabir = await l.add(meera, "Kabir Shah", "officer"), ids = [...l.room().packs.values()].filter((p) => p.agent).map((p) => p.id).slice(0, 10);
  await Promise.all(ids.map((id, i) => l.as(i % 2 ? asha : kabir, "POST", `/packs/${id}/pause`, {})));
  for (const [i, id] of ids.entries()) assert.deepEqual([...new Set(l.log().filter((x) => x.pack === id && x.kind.startsWith("decision.") && x.who).map((x) => x.who))], [(i % 2 ? asha : kabir).id], id);
});

test("each role can do its own work and no more", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"), kabir = await l.add(meera, "Kabir Shah", "approver"), nila = await l.add(meera, "Nila Rao", "reader");
  for (const p of [asha, kabir, nila]) assert.equal((await l.as(p, "GET", "/state")).status, 200);
  for (const [p, path, ok] of [[asha, `/packs/${R}/lift`, true], [kabir, `/packs/${R}/lift`, false], [nila, `/packs/${R}/lift`, false], [asha, "/staff", false], [kabir, "/freeze", true], [nila, "/freeze", false], [asha, "/rotate-key", false], [meera, "/rotate-key", true], [nila, `/packs/${R}/driver-link`, false]] as const) {
    const r = await l.as(p, "POST", path, path === "/freeze" ? { on: true } : path === "/rotate-key" ? { role: "service" } : path === "/staff" ? { name: "X Y Z", role: "reader" } : {}); assert.equal(r.status === 403, !ok, `${path} ${r.status} ${r.json.error ?? ""}`);
  }
});

test("every lender route that changes something has a rule, so a new one is closed until somebody decides", async (t) => {
  const { s } = await lender(t), other = /\/(radio|technician|collector|guardian|driver|hired)(\/|$)|\/staff\/(start|:id\/(open|join))$|\/finance\/:id\/(prove|agree|fit)$/;
  const routes = [...new Set(s.app.routes.filter((r) => r.method === "POST" && r.path.startsWith("/api/rooms/:room/") && !other.test(r.path)).map((r) => r.path))]; assert.ok(routes.length > 15);
  for (const p of routes) for (const path of p.includes("/packs/:pack/:action") ? ["pause", "no-charge", "limp", "lift", "answer-appeal", "clear-tamper", "tamper", "scan", "technician-link", "collector-link", "papers-given", "theft-file", "theft-back", "driver-link", "hired-link", "new-phone", "simulate"].map((a) => `/packs/X/${a}`) : [p.replace("/api/rooms/:room", "").replace(/:\w+/g, "X")]) assert.ok(rightsFor("POST", path), `no rule for ${path}`);
  assert.equal(rightsFor("POST", "/something-new"), null); assert.deepEqual(rightsFor("GET", "/something-new")?.roles, ROLES);
});

test("nobody decides on a loan application that they wrote down", async (t) => {
  const l = await lender(t), meera = await l.start(), kabir = await l.add(meera, "Kabir Shah", "approver"), a = await l.as(meera, "POST", "/finance", { pack: (await l.as(meera, "GET", "/finance")).json.stock[0], driver: "Suresh", area: "Laxmi Nagar", rupees: 72000, rent: 350 }); assert.equal(a.status, 200, a.json.error);
  const peek = await l.as(meera, "GET", `/finance/${a.json.id}/driver-phone`); assert.equal(peek.status, 403, "the code on the driver's phone is not for the desk"); assert.ok(!JSON.stringify((await l.as(meera, "GET", "/finance")).json).includes('"code"'));
  const own = await l.as(meera, "POST", `/finance/${a.json.id}/decide`, { ok: false, why: "no" }); assert.equal(own.status, 403); assert.match(own.json.error, /wrote/);
  assert.equal((await l.as(kabir, "POST", `/finance/${a.json.id}/decide`, { ok: false, why: "no" })).status, 200); assert.equal(l.log().find((x) => x.kind === "finance.refused").who, kabir.id);
});

test("a call counts only with the right key, for the right thing, now, and once", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"), path = `/packs/${R}/lift`;
  assert.equal((await l.as({ id: meera.id, k: asha.k }, "GET", "/state")).status, 401, "another person's key"); assert.equal((await l.as({ id: "S-00000000", k: asha.k }, "GET", "/state")).status, 401);
  assert.equal((await l.as(asha, "GET", "/state", undefined, { at: now() - 600 })).status, 401, "an old call"); assert.equal(typeof (await l.as(asha, "GET", "/state", undefined, { at: now() - 600 })).json.now, "number", "the answer helps a device with a wrong clock");
  assert.equal((await l.as(asha, "POST", path, { a: 1 }, { signature: l.signature(asha.k, "POST", path, "{}") })).status, 401, "a changed body"); assert.equal((await l.as(asha, "POST", path, {}, { signature: l.signature(asha.k, "POST", `/packs/${R}/pause`, "{}") })).status, 401, "another address");
  const once = l.signature(asha.k, "POST", path, "{}"); assert.equal((await l.as(asha, "POST", path, {}, { signature: once })).status, 200); assert.equal((await l.as(asha, "POST", path, {}, { signature: once })).status, 401, "a recorded call");
  assert.equal((await l.send("GET", `${l.B}/state`, { "mohar-staff": asha.id })).status, 401); assert.equal((await l.send("GET", `${l.B}/state`, { "mohar-staff": asha.id, "x-mohar-key": l.f.consoleKey })).status, 401);
});

test("an invitation works once, for one person, for one day", async (t) => {
  const l = await lender(t), meera = await l.start(), { json: i } = await l.as(meera, "POST", "/staff", { name: "Asha Verma", role: "officer" });
  assert.equal((await l.join(i.id, "wrong-code")).status, 403); const seen = await l.send("POST", `${l.B}/staff/${i.id}/open`, {}, JSON.stringify({ code: i.code })); assert.deepEqual([seen.json.name, seen.json.role], ["Asha Verma", "officer"]);
  assert.equal((await l.join(i.id, i.code)).status, 200); assert.equal((await l.join(i.id, i.code)).status, 403, "used");
  const late = (await l.as(meera, "POST", "/staff", { name: "Kabir Shah", role: "reader" })).json; await l.db.query(`UPDATE staff SET code_until = $3 WHERE room = $1 AND id = $2`, [l.f.room, late.id, now() - 1]); assert.equal((await l.join(late.id, late.code)).status, 403, "too old");
  assert.equal((await l.as(meera, "POST", "/staff", { name: "asha  verma", role: "reader" })).status, 409, "two people with the same name would make the log useless");
  assert.ok(!JSON.stringify((await l.as(meera, "GET", "/staff")).json).includes(late.code)); assert.ok(!JSON.stringify(l.log()).includes(late.code));
});

test("somebody who leaves is out at once, and stays in the log", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"); await l.as(asha, "POST", `/packs/${R}/pause`, {});
  assert.equal((await l.as(meera, "POST", `/staff/${asha.id}/end`, {})).status, 200); assert.equal((await l.as(asha, "GET", "/state")).status, 401);
  assert.ok((await l.as(meera, "GET", `/staff/log?who=${asha.id}`)).json.rows.some((x: any) => x.name === "Asha Verma"));
  const kabir = await l.add(meera, "Kabir Shah", "officer"), n = (await l.as(meera, "POST", `/staff/${kabir.id}/device`, {})).json; assert.equal((await l.as(kabir, "GET", "/state")).status, 401, "a lost device stops before the new one starts"); const j = await l.join(kabir.id, n.code); assert.equal((await l.as({ id: kabir.id, k: j.k }, "GET", "/state")).status, 200);
  await l.as(meera, "POST", `/staff/${kabir.id}/role`, { role: "reader" }); assert.equal((await l.as({ id: kabir.id, k: j.k }, "POST", `/packs/${R}/lift`, {})).status, 403, "a new role counts at once");
});

test("one manager with a device always stays, also when two leave at the same moment", async (t) => {
  const l = await lender(t), meera = await l.start(); for (const [p, b] of [["end", {}], ["device", {}], ["role", { role: "reader" }]] as const) assert.equal((await l.as(meera, "POST", `/staff/${meera.id}/${p}`, b)).status, 409, p);
  const waiting = (await l.as(meera, "POST", "/staff", { name: "Nila Rao", role: "manager" })).json; assert.equal((await l.as(meera, "POST", `/staff/${meera.id}/end`, {})).status, 409, "an invited manager does not count yet"); const nila: Person = { id: waiting.id, k: (await l.join(waiting.id, waiting.code)).k };
  const r = await Promise.all([l.as(meera, "POST", `/staff/${meera.id}/end`, {}), l.as(nila, "POST", `/staff/${nila.id}/end`, {})]); assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
});

test("a lender's own software is named too", async (t) => {
  const l = await lender(t); await l.send("POST", `/api/v1/machines/${R}/limit`, { authorization: `Bearer ${l.f.apiKey}` }, JSON.stringify({ type: "stop" })); assert.equal(l.log().findLast((x) => x.kind.startsWith("decision."))!.who, "API");
});

// ---- what an independent review found on 24 December 2026 ----
/** A request whose body arrives only when we say so. It needs a Content-Length, or the size limit waits for the whole body first. */
const slow = (text: string) => { let go!: () => void; const gate = new Promise<void>((y) => (go = y)); return { go, body: new ReadableStream({ async pull(c) { await gate; c.enqueue(new TextEncoder().encode(text)); c.close(); } }) }; };
const soon = () => new Promise((y) => setTimeout(y, 150));

test("a call that was held back counts by the moment it arrives in full", async (t) => {
  const l = await lender(t), meera = await l.start(), nila = await l.add(meera, "Nila Rao", "manager"), b = { name: "Ghost Person", role: "manager" }, held = slow(JSON.stringify(b)), late = l.as(nila, "POST", "/staff", b, { held: held.body }); await soon();
  assert.equal((await l.as(meera, "POST", `/staff/${nila.id}/end`, {})).status, 200); held.go(); assert.equal((await late).status, 401);
  const k = await lender(t), text = JSON.stringify({ on: true, why: "x" }), old = slow(text), call = k.send("POST", `${k.B}/freeze`, { "x-mohar-key": k.f.consoleKey, "content-length": String(text.length) }, old.body); await soon(); await k.start(); old.go(); assert.equal((await call).status, 403, "the shared link closed in the meantime"); assert.ok(!k.log().some((x) => x.kind === "fleet.frozen"));
});

test("a manager who was ended while waiting in line changes nobody", async (t) => {
  const l = await lender(t), meera = await l.start(), nila = await l.add(meera, "Nila Rao", "manager"), [a, b] = await Promise.all([l.as(meera, "POST", `/staff/${nila.id}/end`, {}), l.as(nila, "POST", "/staff", { name: "Ghost Person", role: "manager" })]);
  const people = (await l.as(meera, "GET", "/staff")).json.people; assert.equal(a.status, 200); if (b.status === 200) assert.ok(l.log().findIndex((x) => x.data?.name === "Ghost Person") < l.log().findIndex((x) => x.kind === "staff.ended"), "only if it came first"); else assert.ok(!people.some((p: any) => p.name === "Ghost Person"));
});

test("if the answer to the first sign-in gets lost, the same browser can ask again, and nobody else", async (t) => {
  const l = await lender(t), k = newKey(), b = (x: Key) => ({ name: "Meera Joshi", key: x.key, proof: x.sign(`MOHAR-STAFF:${JSON.stringify([l.f.room, "first", x.key])}`) }), one = await l.shared("POST", "/staff/start", b(k)), two = await l.shared("POST", "/staff/start", b(k));
  assert.equal(two.status, 200, two.json.error); assert.equal(two.json.id, one.json.id); assert.equal((await l.shared("POST", "/staff/start", b(newKey()))).status, 403); assert.equal(l.log().filter((x) => x.kind === "staff.started").length, 1);
  const nila = await l.add({ id: one.json.id, k }, "Nila Rao", "manager"); await l.as(nila, "POST", `/staff/${one.json.id}/end`, {}); assert.equal((await l.shared("POST", "/staff/start", b(k))).status, 403, "an ended account does not come back this way");
});

test("another lender's log never shows who asked", async (t) => {
  const a = await lender(t), b = await lender(t, a), meera = await a.start(), kabir = await b.start("Kabir Shah"), { code } = (await a.as(meera, "POST", "/shared/invite", {})).json; assert.equal((await b.as(kabir, "POST", "/shared/join", { code })).status, 200);
  const pack = (await b.as(kabir, "GET", "/finance")).json.stock[0], first = new Date(Date.now() + 864e6).toISOString().slice(0, 10); assert.equal((await a.as(meera, "POST", "/loans", { loans: [{ loan: "L-1", machine: pack, driver: "Suresh Kumar", total: 7200000, instalment: 450000, every: "month", firstDue: first, paid: 0 }] })).status, 200);
  assert.equal((await b.as(kabir, "POST", "/finance", { pack, driver: "Suresh", area: "Laxmi Nagar", rupees: 72000, rent: 350 })).status, 409);
  const asked = a.log().find((x) => x.kind === "shared.question"); assert.ok(asked); assert.equal(asked.who, undefined); assert.equal(b.log().find((x) => x.kind === "shared.asked").who, kabir.id);
});

test("a recorded call does not work again with the other half of its signature either", async (t) => {
  const l = await lender(t), meera = await l.start(), path = `/packs/${R}/lift`, once = l.signature(meera.k, "POST", path, "{}"), [at, sig] = once.split(".") as [string, string], N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
  assert.equal((await l.as(meera, "POST", path, {}, { signature: once })).status, 200); assert.equal((await l.as(meera, "POST", path, {}, { signature: `${at}.${sig.slice(0, 64)}${(N - BigInt(`0x${sig.slice(64)}`)).toString(16).padStart(64, "0")}` })).status, 401);
});

test("two servers: one manager stays, and what changed is in the log", async (t) => {
  const l = await lender(t), other = server({ ...l.db, close: async () => {} }); t.after(() => other.close()); const meera = await l.start(), nila = await l.add(meera, "Nila Rao", "manager"); await l.room().save(l.db); assert.equal((await l.as(nila, "GET", "/state", undefined, { on: other })).status, 200);
  const r = await Promise.all([l.as(meera, "POST", `/staff/${meera.id}/end`, {}), l.as(nila, "POST", `/staff/${nila.id}/end`, {}, { on: other })]); assert.deepEqual(r.map((x) => x.status).sort(), [200, 409], JSON.stringify(r.map((x) => x.json)));
  assert.equal((await l.db.query(`SELECT count(*)::int AS n FROM staff WHERE room = $1 AND status = 'active' AND role = 'manager'`, [l.f.room]))[0]!.n, 1);
  assert.equal((await l.db.query(`SELECT entry FROM audit WHERE room = $1`, [l.f.room])).filter((x) => x.entry.includes('"kind":"staff.ended"')).length, 1);
});

test("who hands out a link is in the log, and the crew's links stop when that person leaves", async (t) => {
  const l = await lender(t), meera = await l.start(), asha = await l.add(meera, "Asha Verma", "officer"), take = async (who: Person, what: string) => (await l.as(who, "POST", `/packs/${R}/${what}-link`, {})).json.key as string;
  const tech = await take(asha, "technician"), cash = await take(asha, "collector"), driver = await take(asha, "driver"), open = (path: string, key: string) => l.send("GET", l.B + path, { "x-mohar-key": key }).then((r) => r.status);
  assert.deepEqual(l.log().filter((x) => x.kind === "link.given").map((x) => [x.who, x.data.to]), [[asha.id, "technician"], [asha.id, "collector"], [asha.id, "driver"]]); assert.ok(!JSON.stringify(l.log()).includes(tech));
  assert.deepEqual([await open("/technician", tech), await open("/collector", cash)], [200, 200]); await l.as(meera, "POST", `/staff/${asha.id}/end`, {});
  assert.deepEqual([await open("/technician", tech), await open("/collector", cash)], [403, 403]); assert.equal(await open(`/driver/${R}`, driver), 200, "the driver keeps the own phone"); assert.equal(await open("/technician", await take(meera, "technician")), 200);
  const kabir = await l.add(meera, "Kabir Shah", "reader"), now2 = await take(meera, "technician"); await l.as(meera, "POST", `/staff/${kabir.id}/end`, {}); assert.equal(await open("/technician", now2), 200, "somebody who never had the link changes nothing");
});
