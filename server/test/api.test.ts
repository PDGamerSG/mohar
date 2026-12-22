import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { Aedes } from "aedes";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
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
  s = createApp({ db: await openStore("", ""), vault, graph: new MemoryGraph(), mqttUrl: url });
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

test("webhook: signature checked", async () => {
  const raw = JSON.stringify({ event: "payment.captured", payload: {} }), post = (sig: string) => s.app.request("/api/webhooks/razorpay", { method: "POST", body: raw, headers: { "x-razorpay-signature": sig } });
  assert.equal((await post("bad")).status, 401);
  assert.equal((await post(createHmac("sha256", "hook").update(raw).digest("hex"))).status, 200);
});

test("live Razorpay keys are refused", async () => {
  const { Payments } = await import("../src/payments.ts");
  assert.throws(() => new Payments(null as never, vault, { RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "x" }), /test keys/);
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
  } finally { await dev.stop(); }
});
