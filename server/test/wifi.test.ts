import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
// @ts-expect-error plain JavaScript shared with the browser
import { ECH, helloName, quicKeys, readCapture, siteOf, visible } from "../../web/capture.js";
// @ts-expect-error plain JavaScript that people run on their own computer
import { look } from "../../web/netcheck.mjs";
import { announce, dhcp, hello, ME, OTHER, packet, pcap, question, quic, ROUTER, sample, tcp, udp } from "../../scripts/sample-capture.ts";

const me = "192.168.4.23", far = "203.0.113.9", read = (b: Buffer) => readCapture(new Uint8Array(b)), out = (proto: number, b: Buffer) => packet(ME, ROUTER, me, far, proto, b), names = (r: any) => r.sites.flatMap((s: any) => s.names).sort();
const flow = (d: Buffer, port = 50001, size = 1200): Buffer[] => [out(6, tcp(port, 443, 4294967000, 2)), ...Array.from({ length: Math.ceil(d.length / size) }, (_, i) => out(6, tcp(port, 443, 4294967001 + i * size, 24, d.subarray(i * size, (i + 1) * size))))];
const at = (l: Buffer[]): [number, Buffer][] => l.map((b, i) => [1_798_000_000 + i / 10, b]);

test("the sample: every name is found the way it was sent, and the file in the repository is the one we ship", async () => {
  for (const b of [await sample(), readFileSync(new URL("../../web/sample.pcap", import.meta.url))]) {
    const r = await read(b), how = Object.fromEntries(r.sites.map((s: any) => [s.site, s.how.join()])); assert.equal(r.sites.length, 8); assert.equal(how["dekho.example"], "lookup,quic"); assert.equal(how["gangabank.example"], "lookup,hello"); assert.equal(how["mausam-app.example"], "lookup,open");
    assert.deepEqual(r.http.map((x: any) => [x.host, x.path, x.asks, x.cookies]), [["api.mausam-app.example", "/v1/today", ["lat", "lon", "phone_id"], ["session", "lang"]]]); assert.deepEqual(r.device.names, ["Asha-Vermas-phone"]); assert.equal(r.device.fixed, false); assert.equal(r.others, 1);
    assert.doesNotMatch(JSON.stringify(r), /Somebody-elses|made-up|26\.45/, "neither another device's name nor the values");
  }
});
test("a first message in many pieces, out of order, sent twice, and with the counter passing zero", async () => {
  const d = await hello("www.split.example"), [syn, ...rest] = flow(d, 50001, 90); assert.deepEqual(names(await read(pcap(at([syn!, ...rest.toReversed(), rest[1]!])))), ["www.split.example"]);
  const lost = await read(pcap(at([syn!, ...rest.slice(1)]))); assert.deepEqual(names(lost), [], "with a hole we say nothing instead of guessing");
});
test("HTTP/3: both versions, and the key from the example in RFC 9001", async () => {
  const k = await quicKeys(1, Uint8Array.from(Buffer.from("8394c8f03e515708", "hex"))); assert.equal(Buffer.from(k.key).toString("hex"), "1f369613dd76d5467730efcbe3b1a22d"); assert.equal(Buffer.from(k.hp).toString("hex"), "9f50449e04a0e810283a1e9933adedd2");
  for (const version of [1, 0x6b3343cf]) assert.deepEqual(names(await read(pcap(at((await quic("v.example.org", version)).map((d) => out(17, udp(50002, 443, d))))))), ["v.example.org"], `version ${version}`);
});
test("only the device that recorded is read", async () => {
  const theirs = packet(OTHER, ROUTER, "192.168.4.40", far, 17, udp(5000, 53, question("private.neighbour.example"))), r = await read(pcap(at([...flow(await hello("mine.example.org")), theirs, packet(OTHER, "ffffffffffff", "0.0.0.0", "255.255.255.255", 17, udp(68, 67, dhcp(OTHER, "Neighbours-phone", "x"))), packet(OTHER, "01005e0000fb", "192.168.4.40", "224.0.0.251", 17, udp(5353, 5353, announce("Neighbours-tv.local")))])));
  assert.deepEqual(names(r), ["mine.example.org"]); assert.equal(r.others, 3); assert.doesNotMatch(JSON.stringify(r), /neighbour/i); for (const link of [105, 127]) await assert.rejects(read(pcap(at([theirs]), link)), /listening to the air/);
});
test("an encrypted name is counted, and the outer name is not shown as a site", async () => { const r = await read(pcap(at(flow(await hello(ECH))))); assert.equal(r.hidden, 1); assert.deepEqual(r.sites, []); });
test("other kinds of recording: phone apps without Wi-Fi addresses, Linux, and pcapng", async () => {
  const list = flow(await hello("app.example.org")), raw = list.map((b) => b.subarray(14)); assert.deepEqual(names(await read(pcap(at(raw), 101))), ["app.example.org"]);
  assert.deepEqual(names(await read(pcap(at(raw.map((b) => Buffer.concat([Buffer.from([0, 4, 0, 1, 0, 6, 0x3e, 0x1f, 0x52, 0xa0, 0x7c, 0x11, 0, 0, 8, 0]), b]))), 113))), ["app.example.org"]);
  const block = (type: number, body: Buffer) => { const n = 12 + Math.ceil(body.length / 4) * 4, b = Buffer.alloc(n); b.writeUInt32LE(type, 0); b.writeUInt32LE(n, 4); body.copy(b, 8); b.writeUInt32LE(n, n - 4); return b; }, le = (...x: number[]) => { const b = Buffer.alloc(x.length * 4); x.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4)); return b; };
  const ng = Buffer.concat([block(0x0a0d0d0a, le(0x1a2b3c4d, 1, 0xffffffff, 0xffffffff)), block(1, le(1, 0)), ...list.map((b) => block(6, Buffer.concat([le(0, 0x66000, 5, b.length, b.length), b])))]); assert.deepEqual(names(await read(ng)), ["app.example.org"]);
});
test("broken and hostile files end quickly with a plain message or an empty result", async () => {
  const good = await sample(); await assert.rejects(read(Buffer.from("hello, this is not a recording at all")), /not a \.pcap/); await assert.rejects(read(Buffer.alloc(3)), /too short/);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, t = performance.now();
  for (let i = 0; i < 400; i++) { const b = Buffer.from(good); for (let k = 0; k < 40; k++) b[24 + Math.floor(rnd() * (b.length - 24))] = Math.floor(rnd() * 256); await read(b.subarray(0, 24 + Math.floor(rnd() * b.length))).catch((e: Error) => assert.ok(!(e instanceof TypeError || e instanceof RangeError), String(e.stack))); }
  assert.ok(performance.now() - t < 20_000); for (let n = 0; n < 200; n++) helloName(new Uint8Array(n).fill(1));
});
test("what each fix takes away", async () => {
  const r = await read(await sample()); assert.equal(visible(r, "near").sites.length, 8); const d = visible(r, "near", { dns: true }); assert.equal(d.sites.length, 8, "encrypted DNS alone hides no site here"); assert.ok(d.sites.every((s: any) => !s.how.includes("lookup")));
  const v = visible(r, "owner", { vpn: true }); assert.equal(v.sites.length + v.http.length, 0); assert.deepEqual(v.device.names, ["Asha-Vermas-phone"], "a VPN does not hide the name of the phone"); assert.deepEqual(visible(r, "provider").device.names, []); assert.equal(siteOf("m.shop.example.co.in"), "example.co.in");
});

const calm = { os: "darwin", run: async (c: string) => (c.includes("route") ? "  interface: en0\n" : c.includes("ipconfig") ? "  InterfaceType : WiFi\n  Security : WPA3_SAE\n" : "cbrowser\nn10.0.0.2:5000->203.0.113.7:443\n"), lookup: async (n: string) => { if (n.startsWith("nc-")) throw new Error("ENOTFOUND"); return ["203.0.113.1"]; }, http: async (u: string) => (u.includes("captive") ? { status: 200, to: "", body: "<HTML><BODY>Success</BODY></HTML>" } : u.includes("204") ? { status: 204, to: "", body: "" } : { status: 301, to: u.replace("http:", "https:"), body: "" }), tls: async () => ({ ok: true, why: "", issuer: "A public authority" }) };
const states = async (x: object) => Object.fromEntries((await look({ ...calm, ...x })).results.map((r: any) => [r.id, r.state]));
test("network check: quiet on a calm network, and each trick is seen", async () => {
  assert.deepEqual(new Set(Object.values(await states({}))), new Set(["not seen"]));
  assert.equal((await states({ lookup: async () => ["203.0.113.66"] })).names, "seen"); assert.equal((await states({ http: async () => ({ status: 200, to: "", body: "<h1>Welcome, please log in</h1>" }) })).portal, "seen"); assert.equal((await states({ http: async () => ({ status: 200, to: "", body: "x" }) })).downgrade, "seen"); assert.equal((await states({ tls: async () => ({ ok: false, why: "SELF_SIGNED_CERT_IN_CHAIN", issuer: "Free Wi-Fi" }) })).certificates, "seen");
  for (const [s, want] of [["None", "seen"], ["WPA2_PSK", "seen"], ["WEP", "seen"], ["OWE", "not seen"], ["WPA2 Enterprise", "not seen"]]) assert.equal((await states({ run: async (c: string) => (c.includes("ipconfig") ? `InterfaceType : WiFi\n  Security : ${s}\n` : calm.run(c)) })).wifi, want, s);
  const socks = await states({ run: async (c: string) => (c.includes("lsof") ? "cweather\nn10.0.0.2:5000->203.0.113.7:80\nn*:7000\n" : calm.run(c)) }); assert.equal(socks.open, "seen"); assert.equal(socks.doors, "seen");
});
test("network check: with no answers it says so, and it never says safe", async () => {
  const no = async () => { throw new Error("offline"); }, r = await look({ os: "linux", run: async () => "", lookup: no, http: no, tls: no }); assert.ok(r.results.every((x: any) => x.state === "cannot tell"), JSON.stringify(r)); for (const x of [r, await look(calm)]) assert.doesNotMatch(JSON.stringify(x.results), /\bsafe\b|secure/i);
});
