import assert from "node:assert/strict";
import { createHmac, createPublicKey, verify } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { Aedes } from "aedes";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { checkPassport } from "../../web/checks.js";
import { startDevice } from "../../scripts/device.ts";

process.env.RAZORPAY_WEBHOOK_SECRET = "hook"; delete process.env.RAZORPAY_KEY_ID; delete process.env.ANTHROPIC_API_KEY; delete process.env.SARVAM_API_KEY; delete process.env.GNANI_API_KEY;
const vault = new Vault("test-master-key-test-master-key-0"), broker = await Aedes.createBroker(), tcp = createServer(broker.handle);
let s: ReturnType<typeof createApp>, url = "", room = "", consoleKey = "";
const call = async (path: string, o: { key?: string; body?: unknown; method?: string } = {}) => {
  const res = await s.app.request(path, { method: o.method ?? (o.body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(o.key && { "x-mohar-key": o.key }) }, ...(o.body !== undefined && { body: JSON.stringify(o.body) }) });
  return { status: res.status, json: (await res.json()) as any };
};
const con = (p: string, body?: unknown) => call(`/api/rooms/${room}${p}`, { key: consoleKey, ...(body !== undefined && { body }) });
const driverKey = async (id: string) => (await con(`/packs/${id}/driver-link`, {})).json.key as string;

before(async () => {
  tcp.listen(0, "127.0.0.1"); await once(tcp, "listening");
  url = `mqtt://127.0.0.1:${(tcp.address() as { port: number }).port}`;
  s = createApp({ db: await openStore(process.env.TEST_DATABASE_URL ?? "", ""), vault, guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph(), mqttUrl: url });
  ({ room, consoleKey } = (await call("/api/rooms", { body: {} })).json);
});
after(async () => { await s.close(); broker.close(); tcp.close(); });

test("strangers get the radio and nothing else", async () => {
  assert.equal((await call(`/api/rooms/${room}/state`)).status, 403);
  assert.equal((await call(`/api/rooms/${room}/packs/DL-ER-0412/pause`, { body: {} })).status, 403);
  assert.equal((await call(`/api/rooms/${room}/driver/DL-ER-0412`, { key: consoleKey })).status, 403);
  assert.equal((await call(`/api/rooms/${room}/driver/DL-ER-0412`, { key: await driverKey("DL-ER-0415") })).status, 403);
  const pub = JSON.stringify((await call(`/api/rooms/${room}/public`)).json);
  assert.doesNotMatch(pub, /Ramesh|loan|key|token/);
  assert.equal((await call(`/api/rooms/${room}/radio/DL-ER-0412`, { body: { command: "switch_off" } })).json.accepted, false);
});

test("a sniffed token cannot be replayed", async () => {
  assert.equal((await con("/packs/DL-ER-0412/pause", {})).json.delivery, "accepted");
  const { token } = (await call(`/api/rooms/${room}/sniff/DL-ER-0412`)).json;
  const r = (await call(`/api/rooms/${room}/radio/DL-ER-0412`, { body: { token } })).json;
  assert.deepEqual([r.accepted, r.result], [false, "replayed"]);
});

test("payment: proof needed, one unlock per payment, bound to its battery", async () => {
  const id = "DL-ER-0412", key = await driverKey(id), D = `/api/rooms/${room}/driver/${id}`;
  const order = (await call(`${D}/order`, { key, body: { days: 2 } })).json;
  assert.equal(order.amount, 70000); assert.equal(order.provider, "simulated");
  assert.equal((await call(`${D}/confirm`, { key, body: { orderId: order.orderId, paymentId: "x", signature: "y" } })).status, 400);
  const proof = (await call(`${D}/simulate-upi`, { key, body: { orderId: order.orderId } })).json, body = { orderId: order.orderId, ...proof };
  const other = "DL-ER-0415";
  assert.equal((await call(`/api/rooms/${room}/driver/${other}/confirm`, { key: await driverKey(other), body })).status, 400);
  const twice = await Promise.all([call(`${D}/confirm`, { key, body }), call(`${D}/confirm`, { key, body })]);
  assert.deepEqual(twice.map((x) => x.json.days ?? "already").sort(), [2, "already"]);
  assert.equal((await con("/state")).json.packs[0].agent.pauseAt, 0);
});

test("driver rights: consent, own data, a dated promise, and a passport without personal data", async () => {
  const id = "DL-ER-0412", key = await driverKey(id), D = `/api/rooms/${room}/driver/${id}`;
  assert.equal((await call(`${D}/privacy`)).status, 403);
  const p = (await call(`${D}/consent`, { key, body: { item: "location", on: false } })).json;
  assert.equal(p.given.location, false); assert.equal(p.log.at(-1).hash, undefined); assert.match(p.log.at(-1).notice, /^[0-9a-f]{64}$/);
  const form = new FormData(); form.append("audio", new Blob(["x"], { type: "audio/wav" }));
  assert.equal((await s.app.request(`${D}/ask`, { method: "POST", headers: { "x-mohar-key": key }, body: form })).status, 403, "voice needs consent");
  const mine = (await call(`${D}/my-data`, { key })).json;
  assert.equal(mine.held.driver, "Ramesh"); assert.ok(mine.log.every((e: any) => e.pack === id));
  assert.equal((await call(`${D}/promise/read`, { key, body: { words: "I will pay tomorrow" } })).json.read, null, "no model, so the driver fills the form");
  assert.equal((await call(`${D}/promise`, { key, body: { amountRupees: 700, date: "not a date" } })).status, 400);
  const nonce = "ab".repeat(32), pass = await call(`/api/passport/${room}/${id}?nonce=${nonce}`);
  assert.doesNotMatch(JSON.stringify(pass.json), /Ramesh|Laxmi|loan|lat/);
  assert.equal((await checkPassport(pass.json, nonce)).genuine, true);
  assert.equal((await checkPassport(pass.json, "cd".repeat(32))).genuine, false, "an old answer does not count");
  assert.equal((await checkPassport((await call(`/api/passport/${room}/${id}?nonce=${nonce}&copy=1`)).json, nonce)).genuine, false);
  assert.equal((await call(`/api/passport/${room}/${id}?nonce=1`)).status, 400);
});

test("strangers cannot freeze, roll out or read exact places", async () => {
  assert.equal((await call(`/api/rooms/${room}/freeze`, { body: { on: true } })).status, 403);
  assert.equal((await call(`/api/rooms/${room}/rollout`, { body: { kind: "good" } })).status, 403);
  assert.doesNotMatch(JSON.stringify((await call(`/api/rooms/${room}/public`)).json), /"lat"/);
});

test("webhook: signature checked", async () => {
  const raw = JSON.stringify({ event: "payment.captured", payload: {} }), post = (sig: string) => s.app.request("/api/webhooks/razorpay", { method: "POST", body: raw, headers: { "x-razorpay-signature": sig } });
  assert.equal((await post("bad")).status, 401);
  assert.equal((await post(createHmac("sha256", "hook").update(raw).digest("hex"))).status, 200);
});

test("live Razorpay keys are refused", async () => {
  const { Payments } = await import("../src/payments.ts");
  assert.throws(() => new Payments(null as never, vault, { RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "x" }), /test keys/);
});

test("a Razorpay test payment becomes a sealed order, once, and a forged proof does not", async (t) => {
  const real = globalThis.fetch, sent: { url: string; auth: string }[] = []; t.after(() => { globalThis.fetch = real; delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET; });
  globalThis.fetch = (async (u: string, o: RequestInit) => { sent.push({ url: String(u), auth: new Headers(o.headers).get("authorization")! }); return Response.json({ id: "order_test_1" }); }) as typeof fetch;
  process.env.RAZORPAY_KEY_ID = "rzp_test_abc"; process.env.RAZORPAY_KEY_SECRET = "test-secret";
  const r = createApp({ db: await openStore("", ""), vault, guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => r.close());
  const go = async (path: string, key?: string, body?: unknown) => { const res = await r.app.request(path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(key && { "x-mohar-key": key }) }, ...(body !== undefined && { body: JSON.stringify(body) }) }); return { status: res.status, json: (await res.json()) as any }; };
  const x = (await go("/api/rooms", undefined, {})).json, R = `/api/rooms/${x.room}`, D = `${R}/driver/DL-ER-0412`, key = (await go(`${R}/packs/DL-ER-0412/driver-link`, x.consoleKey, {})).json.key;
  assert.equal((await go(D, key)).json.razorpayKey, "rzp_test_abc"); await go(`${R}/packs/DL-ER-0412/simulate`, x.consoleKey, { online: false });
  const o = (await go(`${D}/order`, key, { days: 1 })).json; assert.equal(o.provider, "razorpay-test"); assert.equal(o.orderId, "order_test_1");
  assert.equal(sent[0]!.url, "https://api.razorpay.com/v1/orders"); assert.equal(sent[0]!.auth, `Basic ${Buffer.from("rzp_test_abc:test-secret").toString("base64")}`);
  const pending = async () => (await go(`${R}/state`, x.consoleKey)).json.packs.find((p: any) => p.id === "DL-ER-0412").pending.length, was = await pending(), proof = (secret: string) => ({ orderId: "order_test_1", paymentId: "pay_1", signature: createHmac("sha256", secret).update("order_test_1|pay_1").digest("hex") });
  assert.equal((await go(`${D}/confirm`, key, proof("wrong"))).status, 400); assert.equal(await pending(), was, "a forged proof seals nothing");
  assert.equal((await go(`${D}/confirm`, key, proof("test-secret"))).status, 200); assert.equal(await pending(), was + 1, "the payment is now one sealed order for the phone to carry");
  assert.equal((await go(`${D}/confirm`, key, proof("test-secret"))).json.already, true); assert.equal(await pending(), was + 1, "the same payment counts once");
});

test("driver questions, advisor and self-test work without any paid key", async () => {
  const key = await driverKey("DL-ER-0415"), a = (await call(`/api/rooms/${room}/driver/DL-ER-0415/ask`, { key, body: {} })).json;
  assert.match(a.text, /बैटरी/); assert.equal(a.speech, null);
  assert.match((await con("/ask", { question: "Who is late?" })).json.by, /fixed summary/);
  assert.equal((await call("/api/selftest")).json.passed, true);
  assert.equal((await con("/audit")).json.ok, true);
});

test("a separate device joins over an untrusted broker, takes sealed commands and rejects injected ones", async () => {
  const d = (await con("/devices", {})).json, dev = await startDevice({ ...d, broker: url }, { quiet: true });
  const until = async (f: (p: any) => boolean) => { for (let i = 0; i < 80; i++) { const p = (await con("/state")).json.packs.find((x: any) => x.id === d.id); if (f(p)) return p; await new Promise((r) => setTimeout(r, 100)); } throw new Error("device did not reach the expected state"); };
  try {
    const first = await until((p) => p.online && p.agent);
    dev.client.publish(`mohar-v1/${room}/${d.id}/cmd`, Buffer.from("switch_off").toString("base64"));
    dev.client.publish(`mohar-v1/${room}/${d.id}/up`, '{"v":[0],"h":"","e":[],"s":0}|00000000000000000000000000000000');
    dev.client.publish(`mohar-v1/${room}/${d.id}/time`, `4000000000|${"0".repeat(32)}`);
    const key = await driverKey(d.id), D = `/api/rooms/${room}/driver/${d.id}`, o = (await call(`${D}/order`, { key, body: { days: 1 } })).json;
    const proof = (await call(`${D}/simulate-upi`, { key, body: { orderId: o.orderId } })).json;
    assert.equal((await call(`${D}/confirm`, { key, body: { orderId: o.orderId, ...proof } })).json.results[0].delivery, "sent over MQTT");
    const p = await until((x) => x.agent.creditUntil > first.agent.creditUntil);
    assert.equal(p.on, true); assert.equal(p.logOk, true); assert.equal(p.agent.logSeq, 2);
    // No network: the driver buys a code, types it on the board, and the fleet hears about it from the board's own log.
    const c = (await call(`${D}/order`, { key, body: { days: 1, channel: "code" } })).json, paid = (await call(`${D}/simulate-upi`, { key, body: { orderId: c.orderId } })).json;
    const [code] = (await call(`${D}/confirm`, { key, body: { orderId: c.orderId, ...paid } })).json.codes; assert.match(code, /^\d{9}$/);
    assert.equal(dev.code(code), "accepted"); assert.notEqual(dev.code(code), "accepted");
    const used = await until((x) => x.agent.codeIndex === 1); assert.ok(used.agent.creditUntil > p.agent.creditUntil); assert.equal(used.logOk, true);
    // Pulled out of the vehicle: the lender is warned once, however often the board reports it.
    dev.pullOut(); assert.equal((await until((x) => x.agent.tamperedAt)).removed, true); dev.toggle(); dev.toggle(); await new Promise((r) => setTimeout(r, 200));
    assert.equal((await con("/state")).json.alerts.filter((a: any) => a.kind === "tamper" && a.packs.includes(d.id)).length, 1);
  } finally { await dev.stop(); }
});

test("a maker declares a battery over the API; a harsh profile is refused with the reason", async () => {
  const profile = { busyActivity: 10, busyMa: 2000, rest: 900, restInUse: 0, open: 39600, close: 57600, notice: 259200, workdays: true, mayLimit: true };
  assert.deepEqual((await call("/api/profiles/check", { body: { ...profile, rest: 5 } })).json, { ok: false, why: "It must rest at least 2 minutes, and at most a day, before a limit starts." });
  const bad = await con("/machines", { title: "Cargo loader", busyWord: "carrying goods", profile: { ...profile, open: 0 } }); assert.equal(bad.status, 422); assert.match(bad.json.error, /10:00 and 17:00/);
  const { json } = await con("/machines", { title: "Cargo loader", busyWord: "carrying goods", profile }); assert.match(json.id, /^NEW-/);
  const nonce = "ab".repeat(32), p = await checkPassport((await call(`/api/passport/${room}/${json.id}?nonce=${nonce}`)).json, nonce); assert.equal(p.genuine, true); assert.equal(p.record.kind, "custom"); assert.match(p.record.profileHash, /^[0-9a-f]{64}$/);
});

test("the guardian's desk has its own key, and the lender cannot decide an appeal", async () => {
  const made = (await call("/api/rooms", { body: {} })).json, id = "DL-ER-0412", base = `/api/rooms/${made.room}`, desk = (p: string, b?: unknown, key = made.guardianKey) => call(`${base}/guardian${p}`, { key, ...(b !== undefined && { body: b }) });
  const k = (await call(`${base}/packs/${id}/driver-link`, { key: made.consoleKey, body: {} })).json.key;
  assert.equal((await desk("", undefined, made.consoleKey)).status, 403); assert.equal((await call(`${base}/state`, { key: made.guardianKey })).status, 403);
  assert.deepEqual((await call(`${base}/driver/${id}/dispute`, { key: k, body: { reason: "paid", words: "I paid on Monday" } })).json, { ok: true, protects: true });
  assert.equal((await call(`${base}/packs/${id}/close-dispute`, { key: made.consoleKey, body: {} })).status, 404, "this used to let the lender close it");
  const a = (await desk("")).json.appeals[0]; assert.equal(a.words, "I paid on Monday"); assert.equal(a.machine.user, "Ramesh");
  assert.equal((await desk(`/appeals/${a.id}`, { favour: "user", why: "ok" })).status, 400); assert.equal((await desk(`/appeals/${a.id}`, { favour: "user", why: "Receipt seen" }, made.consoleKey)).status, 403);
  assert.equal((await desk(`/appeals/${a.id}`, { favour: "user", why: "Receipt seen" })).status, 200); assert.equal((await desk("/evidence/" + id)).json.pack, id);
});

test("the technician's phone: finds work, carries sealed commands, counts a visit once, and cannot limit anything", async () => {
  const made = (await call("/api/rooms", { body: {} })).json, base = `/api/rooms/${made.room}`, id = "DL-ER-0412", lender = (p: string, b: unknown = {}) => call(`${base}/packs/${id}/${p}`, { key: made.consoleKey, body: b });
  const key = (await lender("technician-link")).json.key, tech = (p = "", b?: unknown) => call(`${base}/technician${p}`, { key, ...(b !== undefined && { body: b }) });
  assert.deepEqual((await tech()).json.jobs, []); assert.equal((await call(`${base}/packs/${id}/pause`, { key, body: {} })).status, 403); assert.equal((await call(`${base}/technician`, { key: made.guardianKey })).status, 403);
  await lender("simulate", { online: false }); await call(`${base}/driver/${id}/dispute`, { key: (await lender("driver-link")).json.key, body: { reason: "paid" } });
  const job = (await tech()).json.jobs[0]; assert.equal(job.what, "carry"); assert.doesNotMatch(JSON.stringify(job), /loan|lat|due/);
  assert.equal((await call(`${base}/radio/${id}`, { body: { token: job.tokens[0], device: "technician's phone" } })).json.accepted, true); assert.deepEqual((await tech()).json.jobs, []);
  await lender("tamper"); assert.equal((await tech()).json.jobs[0].what, "removed");
  const visit = { id: "4f0f7a52-6d2b-4d43-9d2e-0d8a6a1b2c3d", pack: id, inspected: true, note: "Loose bolt", at: 1 };
  await lender("simulate", { online: true }); assert.deepEqual((await tech("/visits", visit)).json, { ok: true, again: false, cleared: true }); assert.equal((await tech("/visits", visit)).json.again, true);
  const qr = await s.app.request("/api/qr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: `/app#room=${made.room}&pack=${id}&key=${key}` }) }); assert.match(await qr.text(), /<svg/);
});

test("public API: the same rules as the console, reasons with every answer, and a signed feed", async () => {
  const made = (await call("/api/rooms", { body: {} })).json, v1 = (p: string, method = "GET", body?: unknown, key = made.apiKey) => s.app.request(`/api/v1${p}`, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  assert.equal((await v1("/machines", "GET", undefined, "x")).status, 401); assert.equal((await v1("/machines", "GET", undefined, `mohar_test_${room}_${made.apiKey.split("_").at(-1)}`)).status, 401, "a key opens its own fleet only");
  assert.equal((await v1("/events", "GET", undefined, made.eventsKey)).status, 200); assert.equal((await v1("/cases", "GET", undefined, made.eventsKey)).status, 200); for (const [m, b] of [["POST", { type: "stop" }], ["DELETE", undefined]] as const) assert.equal((await v1("/machines/DL-ER-0412/limit", m, b, made.eventsKey)).status, 403, "a reading key never asks for a stop");
  const all = await (await v1("/machines")).json() as any; assert.equal(all.machines.length, 25); assert.doesNotMatch(JSON.stringify(all), /Ramesh|lat|token|logHead/);
  assert.equal((await v1("/machines/DL-ER-0412/limit", "POST", {})).status, 400);
  const yes = await v1("/machines/DL-ER-0412/limit", "POST", { type: "stop" }); assert.equal(yes.status, 200); assert.ok(((await yes.json()) as any).machine.stopAt > all.now);
  const no = await v1("/machines/DL-AM-0301/limit", "POST", { type: "stop" }); assert.equal(no.status, 422); assert.equal(((await no.json()) as any).status, "refused");
  assert.equal(((await (await v1("/machines/DL-ER-0412/limit", "DELETE")).json()) as any).machine.stopAt, null);
  const feed = await v1("/events?after=0"), text = await feed.text(), page = JSON.parse(text), from = (h: string) => Buffer.from(feed.headers.get(h)!, "hex");
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), from("mohar-public-key")]), format: "der", type: "spki" }); assert.equal(verify(null, Buffer.from(text), key, from("mohar-signature")), true);
  assert.ok(page.events.some((e: any) => e.type === "request.refused" && e.machine === "DL-AM-0301" && e.data.failed.length)); assert.doesNotMatch(text, /"token"/);
  await call(`/api/rooms/${made.room}/guardian/desk`, { key: made.guardianKey, body: { on: true } }); assert.equal((await v1("/machines/DL-ER-0412/limit", "POST", { type: "stop" })).status, 202);
});

test("battery makers: every command is described, and a copy cannot prove it is the battery", async () => {
  const list = (await call("/api/commands")).json; assert.equal(list.length, 10); assert.ok(list.every((c: any) => c.name && c.signers && c.does));
  const t = (await call("/api/selftest")).json; assert.equal(t.passed, true); assert.deepEqual(t.identity, { copies: 100, believed: 0 });
});

test("the agent's phone and a receipt anybody can check; a changed one is caught", async () => {
  const made = (await call("/api/rooms", { body: {} })).json, base = `/api/rooms/${made.room}`, id = "DL-ER-0412", key = (await call(`${base}/packs/${id}/collector-link`, { key: made.consoleKey, body: {} })).json.key, agent = (p = "", b?: unknown) => call(`${base}/collector${p}`, { key, ...(b !== undefined && { body: b }) });
  assert.equal((await call(`${base}/collector`, { key: made.consoleKey })).status, 403); assert.equal((await call(`${base}/packs/${id}/pause`, { key, body: {} })).status, 403);
  const r = (await agent("/cash", { id: "4f0f7a52-6d2b-4d43-9d2e-0d8a6a1b2c3d", pack: id, rupees: 700 })).json; assert.equal(r.days, 2);
  const [, d, sig] = /#d=([\w-]+)&s=([\w-]+)/.exec(r.paper)!, text = Buffer.from(d!, "base64url").toString(), reg = (await call(`${base}/public`)).json.registryKey, k = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(reg, "hex")]), format: "der", type: "spki" });
  const good = (t: string) => verify(null, Buffer.from(`MOHAR-PAPER:${t}`), k, Buffer.from(sig!, "base64url")); assert.equal(good(text), true); assert.equal(good(text.replace("70000", "10000")), false); assert.equal(JSON.parse(text).amount, 70000);
  assert.equal((await agent()).json.held, 70000); assert.equal((await call(`${base}/cash-settled`, { key: made.consoleKey, body: { agent: "A-7" } })).json.amount, 70000);
});

test("financing day: no battery, no second loan, no approval alone", async () => {
  const f = (await call("/api/rooms", { body: {} })).json, F = `/api/rooms/${f.room}/finance`, field = (await call(`/api/rooms/${f.room}/packs/DL-ER-0412/technician-link`, { key: f.consoleKey, body: {} })).json.key, go = (p: string, key: string, body?: unknown) => call(F + p, { key, ...(body !== undefined && { body }) }), row = (pack: string, o = {}) => ({ pack, driver: "Suresh", area: "Dwarka", rupees: 72000, rent: 350, ...o });
  assert.equal((await go("", f.consoleKey, row("DL-ER-0412"))).status, 409); const ghost = (await go("", f.consoleKey, row("DL-ER-9999"))).json; assert.equal(ghost.code, undefined, "the desk never sees the driver's code"); assert.match((await go(`/${ghost.id}/prove`, field, {})).json.error, /nothing to finance/);
  const a = (await go("", f.consoleKey, row("DL-ER-0601"))).json; assert.equal((await go("", f.consoleKey, row("DL-ER-0601"))).status, 409); assert.equal((await go(`/${a.id}/prove`, f.consoleKey, {})).status, 403); assert.equal((await go(`/${a.id}/decide`, f.consoleKey, { ok: true })).status, 403); assert.match((await go(`/${a.id}/decide`, f.secondKey, { ok: true })).json.error, /battery's proof, the driver's agreement, the fitting/);
  assert.equal((await go(`/${a.id}/fit`, field, {})).status, 409); assert.ok((await go(`/${a.id}/prove`, field, {})).json.proved); assert.equal((await go(`/${a.id}/agree`, field, { code: "0" })).status, 409); const code = /tell the fitter (\d{4})/.exec((await go(`/${a.id}/driver-phone`, field)).json.text)![1]; assert.equal((await go(`/${a.id}/driver-phone`, f.consoleKey)).status, 403);
  assert.ok((await go(`/${a.id}/agree`, field, { code })).json.agreed); await go(`/${a.id}/fit`, field, { note: "ok" }); assert.equal((await go(`/${a.id}/decide`, f.secondKey, { ok: true })).json.decided.ok, true);
  const st = (await call(`/api/rooms/${f.room}/state`, { key: f.consoleKey })).json.packs.find((p: any) => p.id === "DL-ER-0601"); assert.equal(st.on, true); assert.equal(st.driver, "Suresh"); const nonce = "cd".repeat(32); assert.equal((await checkPassport((await call(`/api/passport/${f.room}/DL-ER-0601?nonce=${nonce}`)).json, nonce)).genuine, true);
  const l = (await go("/list", f.consoleKey, { rows: [row("DL-ER-0602"), row("DL-ER-0412"), row("DL-ER-0603", { rent: null })] })).json.rows; assert.deepEqual(l.map((x: any) => x.ok), [true, false, false]); assert.match(l[1].why, /cannot carry two loans/);
});

test("a QR code holds a full address, also when PUBLIC_URL is empty, as in a copied .env.example", async () => {
  const before = process.env.PUBLIC_URL, svg = async () => (await s.app.request("http://localhost:8787/api/qr?path=/my")).text(), { default: QRCode } = await import("qrcode");
  const want = (origin: string) => QRCode.toString(`${origin}/my`, { type: "svg", margin: 1 });
  try {
    process.env.PUBLIC_URL = ""; assert.equal(await svg(), await want("http://localhost:8787"));
    process.env.PUBLIC_URL = "https://mohar.example"; assert.equal(await svg(), await want("https://mohar.example"));
  } finally { if (before === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = before; }
});
