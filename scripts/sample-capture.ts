// Builds web/sample.pcap: a few minutes on a café's Wi-Fi, made up, for people who have no recording of their own.
// The person, the phone and the sites (.example) are invented. The first messages of the encrypted connections are real ones, made by
// Node's own TLS code, and the HTTP/3 packet is encrypted by the rules of RFC 9001. Nothing here was recorded from anybody.
import { createCipheriv, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { connect } from "node:tls";
// @ts-expect-error plain JavaScript shared with the browser
import { quicKeys, quicMask } from "../web/capture.js";

type Mac = string; const u16 = (n: number) => Buffer.from([n >> 8, n & 255]), u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
export const ME = "3e1f52a07c11", ROUTER = "0a5b6c7d8e9f", OTHER = "26aa31c0de42", ALL = "ffffffffffff";
const ip4 = (s: string) => Buffer.from(s.split(".").map(Number));
export const packet = (from: Mac, to: Mac, src: string, dst: string, proto: number, body: Buffer) => Buffer.concat([Buffer.from(to + from, "hex"), Buffer.from([8, 0, 0x45, 0]), u16(20 + body.length), Buffer.from([0, 0, 0x40, 0, 64, proto, 0, 0]), ip4(src), ip4(dst), body]);
export const udp = (sport: number, dport: number, d: Buffer) => Buffer.concat([u16(sport), u16(dport), u16(8 + d.length), u16(0), d]);
export const tcp = (sport: number, dport: number, seq: number, flags: number, d: Buffer = Buffer.alloc(0)) => Buffer.concat([u16(sport), u16(dport), u32(seq), u32(flags & 16 ? 1 : 0), Buffer.from([0x50, flags]), u16(65535), u32(0), d]);
export const dnsName = (n: string) => Buffer.concat([...n.split(".").map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)])), Buffer.from([0])]);
export const question = (n: string) => Buffer.concat([randomBytes(2), Buffer.from([1, 0, 0, 1, 0, 0, 0, 0, 0, 0]), dnsName(n), Buffer.from([0, 1, 0, 1])]);
export const announce = (n: string) => Buffer.concat([Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0]), dnsName(n), Buffer.from([0, 1, 0x80, 1, 0, 0, 0, 120, 0, 4, 192, 168, 4, 23])]);
export const dhcp = (mac: Mac, name: string, kind: string) => { const h = Buffer.alloc(240); h.set([1, 1, 6]); h.set(Buffer.from(mac, "hex"), 28); h.set([99, 130, 83, 99], 236); return Buffer.concat([h, Buffer.from([53, 1, 3, 12, name.length]), Buffer.from(name), Buffer.from([60, kind.length]), Buffer.from(kind), Buffer.from([255])]); };
/** The real first message a TLS client sends for this name, as it stands on the wire. */
export const hello = (name: string, alpn = ["h2", "http/1.1"]) => new Promise<Buffer>((yes, no) => {
  const got: Buffer[] = [], s = createServer((c) => c.on("data", (d: Buffer) => { got.push(d); const all = Buffer.concat(got); if (all.length >= 5 + all.readUInt16BE(3)) { yes(all); c.destroy(); s.close(); } }).on("error", () => {}));
  s.on("error", no).listen(0, "127.0.0.1", () => connect({ host: "127.0.0.1", port: (s.address() as AddressInfo).port, servername: name, ALPNProtocols: alpn, rejectUnauthorized: false }).on("error", () => {}));
});
const v = (n: number) => (n < 64 ? Buffer.from([n]) : u16(0x4000 | n));
/** First packets of an HTTP/3 connection. The message is cut into pieces and sent out of order, as Chrome does. */
export async function quic(name: string, version = 1) {
  const h = (await hello(name, ["h3"])).subarray(5), dcid = randomBytes(8), k = await quicKeys(version, dcid), cut = Math.ceil(h.length / 2), out: Buffer[] = [], piece = (a: number, b: number) => Buffer.concat([Buffer.from([6]), v(a), v(b - a), h.subarray(a, b)]);
  for (const [n, frames] of [Buffer.concat([piece(cut, h.length), Buffer.from([1])]), Buffer.concat([Buffer.alloc(3), piece(0, cut)])].entries()) {
    const text = Buffer.concat([frames, Buffer.alloc(Math.max(0, 1150 - frames.length))]), ver = u32(version), head = Buffer.concat([Buffer.from([version === 1 ? 0xc1 : 0xd1]), ver, Buffer.from([8]), dcid, Buffer.from([0, 0]), v(2 + text.length + 16), u16(n)]), iv = Buffer.from(k.iv); iv[11]! ^= n;
    const c = createCipheriv("aes-128-gcm", k.key, iv); c.setAAD(head); const body = Buffer.concat([c.update(text), c.final(), c.getAuthTag()]), mask = await quicMask(k.hp, body.subarray(2, 18)); head[0]! ^= mask[0] & 15; for (let i = 0; i < 2; i++) head[head.length - 2 + i]! ^= mask[1 + i]; out.push(Buffer.concat([head, body]));
  } return out;
}
export const pcap = (list: [number, Buffer][], link = 1) => Buffer.concat([Buffer.from("d4c3b2a1020004000000000000000000ffff0000", "hex"), Buffer.from([link, 0, 0, 0]), ...list.map(([t, b]) => { const h = Buffer.alloc(16); h.writeUInt32LE(Math.floor(t), 0); h.writeUInt32LE(Math.round((t % 1) * 1e6), 4); h.writeUInt32LE(b.length, 8); h.writeUInt32LE(b.length, 12); return Buffer.concat([h, b]); })]);

export async function sample() {
  const list: [number, Buffer][] = [], me = "192.168.4.23", gate = "192.168.4.1"; let t = 1_798_000_200, port = 50_000, n = 10; const up = (p: Buffer) => list.push([(t += 0.03), p]);
  const send = (dst: string, proto: number, b: Buffer) => up(packet(ME, ROUTER, me, dst, proto, b)), ask = (name: string) => send(gate, 17, udp(++port, 53, question(name)));
  const stream = (dst: string, dport: number, d: Buffer) => { const p = ++port, seq = randomBytes(4).readUInt32BE(0); send(dst, 6, tcp(p, dport, seq, 2)); up(packet(ROUTER, ME, dst, me, 6, tcp(dport, p, 1, 18))); for (let o = 0; o < d.length; o += 1400) send(dst, 6, tcp(p, dport, seq + 1 + o, 24, d.subarray(o, o + 1400))); };
  const visit = async (name: string, wait: number) => { t += wait; const dst = `203.0.113.${++n}`; ask(name); stream(dst, 443, await hello(name)); };
  up(packet(ME, ALL, "0.0.0.0", "255.255.255.255", 17, udp(68, 67, dhcp(ME, "Asha-Vermas-phone", "android-dhcp-16")))); up(packet(ME, "01005e0000fb", me, "224.0.0.251", 17, udp(5353, 5353, announce("Asha-Vermas-phone.local"))));
  up(packet(OTHER, ALL, "192.168.4.40", "192.168.4.255", 17, udp(5353, 5353, announce("Somebody-elses-laptop.local"))));
  await visit("connectivity-check.example", 1); await visit("mail.postbox.example", 3); await visit("netbanking.gangabank.example", 41); await visit("www.citydiabetesclinic.example", 63); await visit("img.citydiabetesclinic.example", 0.2);
  t += 38; ask("video.dekho.example"); for (const d of await quic("video.dekho.example")) send("203.0.113.80", 17, udp(51_900, 443, d));
  await visit("jobs.naya-kaam.example", 55); t += 12; ask("api.mausam-app.example"); stream("203.0.113.90", 80, Buffer.from("GET /v1/today?lat=26.45&lon=80.33&phone_id=7f31 HTTP/1.1\r\nHost: api.mausam-app.example\r\nUser-Agent: MausamApp/3.1 (Android 14)\r\nCookie: session=made-up; lang=hi\r\nAccept: */*\r\n\r\n"));
  await visit("www.shaadi-milan.example", 27); return pcap(list);
}
if (import.meta.main) { const b = await sample(); writeFileSync(new URL("../web/sample.pcap", import.meta.url), b); console.log(`web/sample.pcap: ${b.length} bytes`); }
