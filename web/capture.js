// Reads a recording of your own network traffic (.pcap or .pcapng) and lists what somebody between you and the internet could read.
// Everything happens in this browser. Only the device that made the recording is read: packets of other devices are counted and
// left alone, and recordings made by listening to the air are refused, because they hold strangers' traffic.
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(""), un = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)), ascii = (b) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength), HOST = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)+\.?$/i;
const LINKS = { 0: "null", 108: "null", 1: "ethernet", 12: "raw", 14: "raw", 101: "raw", 228: "raw", 229: "raw", 113: "sll", 276: "sll2" }, AIR = new Set([105, 119, 127, 163, 192]);
export const ECH = "cloudflare-ech.com"; // the outer name Cloudflare shows when the real one is encrypted

function* packets(b) {
  if (b.length < 24) throw new Error("This file is too short to be a recording."); const v = view(b), magic = v.getUint32(0);
  if (magic === 0x0a0d0d0a) {
    let le = true, faces = []; for (let o = 0; o + 12 <= b.length; ) {
      const type = v.getUint32(o, le); if (type === 0x0a0d0d0a) { le = v.getUint32(o + 8, true) === 0x1a2b3c4d; faces = []; } const len = v.getUint32(o + 4, le); if (len < 12 || len % 4 || o + len > b.length) return;
      if (type === 1 && len >= 20) { let unit = 1e-6; for (let p = o + 16; p + 4 <= o + len - 4; ) { const k = v.getUint16(p, le), n = v.getUint16(p + 2, le); if (!k) break; if (k === 9 && n) { const r = b[p + 4]; unit = r & 128 ? 2 ** -(r & 127) : 10 ** -r; } p += 4 + n + ((4 - (n % 4)) % 4); } faces.push({ link: v.getUint16(o + 8, le), unit }); }
      else if (type === 6 && len >= 32) { const f = faces[v.getUint32(o + 8, le)], n = v.getUint32(o + 20, le); if (f && n <= len - 32) yield { link: f.link, t: (v.getUint32(o + 12, le) * 2 ** 32 + v.getUint32(o + 16, le)) * f.unit, b: b.subarray(o + 28, o + 28 + n) }; }
      else if (type === 3 && len >= 16 && faces[0]) yield { link: faces[0].link, t: 0, b: b.subarray(o + 12, o + 12 + Math.min(v.getUint32(o + 8, le), len - 16)) };
      o += len;
    } return;
  }
  const le = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1; if (!le && magic !== 0xa1b2c3d4 && magic !== 0xa1b23c4d) throw new Error("This is not a .pcap or .pcapng recording.");
  const fine = magic === 0xa1b23c4d || magic === 0x4d3cb2a1, link = v.getUint32(20, le) & 0xfffffff;
  for (let o = 24; o + 16 <= b.length; ) { const n = v.getUint32(o + 8, le); if (o + 16 + n > b.length) return; yield { link, t: v.getUint32(o, le) + v.getUint32(o + 4, le) * (fine ? 1e-9 : 1e-6), b: b.subarray(o + 16, o + 16 + n) }; o += 16 + n; }
}

/** One packet down to its UDP or TCP content, or null. Addresses are kept as text. */
function open({ link, t, b }) {
  const kind = LINKS[link], p = { t, size: b.length, smac: "", dmac: "", out: false }; let o = 0; if (!kind) return null;
  if (kind === "ethernet") { if (b.length < 14) return null; p.dmac = hex(b.subarray(0, 6)); p.smac = hex(b.subarray(6, 12)); o = 12; let type = (b[o] << 8) | b[o + 1]; o += 2; while ((type === 0x8100 || type === 0x88a8) && o + 4 <= b.length) { type = (b[o + 2] << 8) | b[o + 3]; o += 4; } if (type !== 0x0800 && type !== 0x86dd) return p; }
  if (kind === "null") o = 4; if (kind === "sll") { if (b.length < 16) return null; p.out = b[1] === 4; p.smac = hex(b.subarray(6, 12)); o = 16; } if (kind === "sll2") { if (b.length < 20) return null; p.out = b[10] === 4; p.smac = hex(b.subarray(12, 18)); o = 20; }
  const ver = b[o] >> 4; let proto, end;
  if (ver === 4) { const ihl = (b[o] & 15) * 4; if (b.length < o + 20 || ihl < 20) return p; if ((((b[o + 6] & 31) << 8) | b[o + 7]) !== 0) return p; p.src = [...b.subarray(o + 12, o + 16)].join("."); p.dst = [...b.subarray(o + 16, o + 20)].join("."); proto = b[o + 9]; const total = (b[o + 2] << 8) | b[o + 3]; end = total >= ihl ? Math.min(b.length, o + total) : b.length; o += ihl; }
  else if (ver === 6) { if (b.length < o + 40) return p; p.src = hex(b.subarray(o + 8, o + 24)); p.dst = hex(b.subarray(o + 24, o + 40)); proto = b[o + 6]; end = Math.min(b.length, o + 40 + ((b[o + 4] << 8) | b[o + 5])); o += 40; while ((proto === 0 || proto === 43 || proto === 60) && o + 8 <= end) { proto = b[o]; o += (b[o + 1] + 1) * 8; } } else return p;
  if (proto === 17 && o + 8 <= end) { p.udp = true; p.sport = (b[o] << 8) | b[o + 1]; p.dport = (b[o + 2] << 8) | b[o + 3]; p.data = b.subarray(o + 8, end); }
  if (proto === 6 && o + 20 <= end) { p.tcp = true; p.sport = (b[o] << 8) | b[o + 1]; p.dport = (b[o + 2] << 8) | b[o + 3]; p.seq = view(b).getUint32(o + 4); p.syn = !!(b[o + 13] & 2); p.ack = !!(b[o + 13] & 16); p.data = b.subarray(Math.min(end, o + (b[o + 12] >> 4) * 4), end); }
  return p;
}
const many = (a) => /^(22[4-9]|23\d|255)\./.test(a ?? "") || /^ff/.test(a ?? "") && !(a ?? "").includes(".") || (a ?? "").endsWith(".255");

/** Which device made the recording: the one that starts the conversations. */
function whose(all) {
  const score = new Map(), add = (k, n) => k && score.set(k, (score.get(k) ?? 0) + n), top = (f) => [...score].filter(([k]) => f(k)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const anyMac = all.some((p) => p.dmac); for (const p of all) { const n = p.out ? 3 : p.tcp && p.syn && !p.ack ? 3 : p.udp && !many(p.dst) && [53, 443, 853].includes(p.dport) ? 1 : 0; if (n) { add(`ip ${p.src}`, n); if (anyMac) add(`mac ${p.smac}`, n); } }
  if (anyMac) { const m = top((k) => k.startsWith("mac "))?.slice(4); if (m) return (p) => p.smac === m; } if (all.some((p) => p.out)) return (p) => p.out;
  const v4 = top((k) => k.includes("."))?.slice(3), v6 = top((k) => !k.includes(".") && k.startsWith("ip "))?.slice(3, 19); return (p) => !!p.src && (p.src === v4 || (!!v6 && !p.src.includes(".") && p.src.startsWith(v6)));
}

function dnsName(b, o) { let s = "", end = -1, hops = 0; for (;;) { const n = b[o]; if (n === undefined || s.length > 255) return null; if (!n) { o++; break; } if (n >= 192) { if (end < 0) end = o + 2; if (++hops > 20) return null; o = ((n & 63) << 8) | b[o + 1]; continue; } if (n > 63 || o + 1 + n > b.length) return null; s += (s ? "." : "") + new TextDecoder().decode(b.subarray(o + 1, o + 1 + n)); o += 1 + n; } return { name: s, end: end < 0 ? o : end }; }
/** Questions and answers of one DNS message: names and record types only. */
export function readDns(b) {
  if (b.length < 12) return null; const n = (i) => (b[i] << 8) | b[i + 1], r = { reply: !!(b[2] & 128), asks: [], answers: [] }; let o = 12; if (n(4) > 20) return null;
  for (let i = 0; i < n(4); i++) { const x = dnsName(b, o); if (!x || x.end + 4 > b.length) return null; r.asks.push({ name: x.name, type: n(x.end) }); o = x.end + 4; }
  if (r.reply) for (let i = 0; i < Math.min(200, n(6) + n(8) + n(10)); i++) { const x = dnsName(b, o); if (!x || x.end + 10 > b.length) break; r.answers.push({ name: x.name, type: n(x.end) }); o = x.end + 10 + n(x.end + 8); } return r;
}

/** The site name in the first message of an encrypted connection. It is sent before the encryption starts. */
export function helloName(h) {
  if (h[0] !== 1 || h.length < 40) return null; let o = 38; o += 1 + h[o]; o += 2 + ((h[o] << 8) | h[o + 1]); o += 1 + h[o]; const end = o + 2 + ((h[o] << 8) | h[o + 1]); o += 2;
  while (o + 4 <= Math.min(end, h.length)) { const type = (h[o] << 8) | h[o + 1], n = (h[o + 2] << 8) | h[o + 3]; if (type === 0) { const len = (h[o + 7] << 8) | h[o + 8], s = ascii(h.subarray(o + 9, o + 9 + len)); return o + 9 + len <= h.length && HOST.test(s) ? s.toLowerCase() : null; } o += 4 + n; } return end <= h.length ? "" : null; // "" means: complete, and no name in it
}
const joined = (list) => { const out = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of list) { out.set(x, o); o += x.length; } return out; };
/** Puts pieces with their positions back together, up to the first hole. */
const pieces = (list) => { let at = 0; const out = []; for (const [o, d] of list.sort((a, b) => a[0] - b[0])) { if (o > at) break; if (o + d.length > at) { out.push(d.subarray(at - o)); at = o + d.length; } } return joined(out); };
function tlsName(b) { const hs = []; for (let o = 0; o + 5 <= b.length && b[o] === 22 && b[o + 1] === 3; ) { const n = (b[o + 3] << 8) | b[o + 4]; hs.push(b.subarray(o + 5, Math.min(b.length, o + 5 + n))); o += 5 + n; } return hs.length ? helloName(joined(hs)) : null; }

// QUIC, the transport under HTTP/3, encrypts even its first packet, but with a key that is worked out from the packet itself (RFC 9001).
const S = () => globalThis.crypto.subtle, hmac = async (k, d) => new Uint8Array(await S().sign("HMAC", await S().importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), d));
const label = async (key, name, len) => { const l = new TextEncoder().encode(`tls13 ${name}`); return (await hmac(key, Uint8Array.from([0, len, l.length, ...l, 0, 1]))).slice(0, len); };
const QUIC = { 1: { salt: "38762cf7f55934b34d179ae6a4c80cadccbb7f0a", first: 0, word: "quic" }, 0x6b3343cf: { salt: "0dede3def700a6db819381be6e269dcbf9bd2ed9", first: 1, word: "quicv2" } };
export async function quicKeys(version, dcid) { const q = QUIC[version], c = await label(await hmac(un(q.salt), dcid), "client in", 32); return { key: await label(c, `${q.word} key`, 16), iv: await label(c, `${q.word} iv`, 12), hp: await label(c, `${q.word} hp`, 16) }; }
export async function quicMask(hp, sample) { return new Uint8Array(await S().encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, await S().importKey("raw", hp, "AES-CBC", false, ["encrypt"]), sample)).subarray(0, 16); }
const varint = (b, o) => { const n = 1 << (b[o] >> 6); let v = b[o] & 63; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return [v, o + n]; };
/** Adds what one datagram holds to the flow. `flow` remembers the key of the first packet and the pieces of the first message. */
async function quicPieces(b, flow) {
  for (let s = 0; s + 7 < b.length && (b[s] & 0xc0) === 0xc0; ) {
    const version = view(b).getUint32(s + 1), q = QUIC[version]; if (!q) return; let o = s + 5; const dcid = b.subarray(o + 1, o + 1 + b[o]); o += 1 + b[o]; o += 1 + b[o]; const type = (b[s] >> 4) & 3; if (type === q.first) { const [n, x] = varint(b, o); o = x + n; } else if (type === (q.first + 3) % 4) return;
    const [len, pn] = varint(b, o), end = pn + len; if (!(end <= b.length) || pn + 20 > b.length) return; if (type !== q.first) { s = end; continue; }
    flow.keys ??= await quicKeys(version, dcid); const mask = await quicMask(flow.keys.hp, b.slice(pn + 4, pn + 20)), head = b.slice(s, pn + 4); head[0] ^= mask[0] & 15; const size = (head[0] & 3) + 1, iv = flow.keys.iv.slice(); for (let i = 0; i < size; i++) { head[pn - s + i] ^= mask[1 + i]; iv[12 - size + i] ^= head[pn - s + i]; }
    let f; try { f = new Uint8Array(await S().decrypt({ name: "AES-GCM", iv, additionalData: head.slice(0, pn - s + size) }, await S().importKey("raw", flow.keys.key, "AES-GCM", false, ["decrypt"]), b.slice(pn + size, end))); } catch { return; }
    for (let i = 0; i < f.length; ) { const t = f[i++]; if (t < 2) continue; if (t === 2 || t === 3) { let n; [, i] = varint(f, i); [, i] = varint(f, i); [n, i] = varint(f, i); [, i] = varint(f, i); while (n-- > 0 && i < f.length) { [, i] = varint(f, i); [, i] = varint(f, i); } if (t === 3) for (let k = 0; k < 3; k++) [, i] = varint(f, i); continue; } if (t !== 6) break; let at, n; [at, i] = varint(f, i); [n, i] = varint(f, i); flow.pieces.push([at, f.subarray(i, i + n)]); i += n; } s = end;
  }
}

const TWO = new Set("ac co com edu firm gen gov ind net nic org res".split(" "));
/** Groups names the way people think of them: "m.shop.example.co.in" belongs to "example.co.in". A simple rule, not the full public list. */
export const siteOf = (n) => { const p = n.split("."); return p.slice(p.at(-1).length === 2 && TWO.has(p.at(-2)) ? -3 : -2).join("."); };
const TOPICS = [["your bank or payments", /bank|upi|paytm|phonepe|bhim|razorpay|wallet|netbanking|\bpay\b|finance|loan/], ["your health", /health|clinic|hospital|doctor|pharma|medic|diabet|practo|1mg|apollo/], ["looking for a job", /\bjobs?\b|naukri|career|recruit|internshala|unstop/], ["dating or marriage", /dating|matrimon|shaadi|tinder|bumble|hinge/], ["your faith", /temple|church|mosque|quran|bible|darshan/], ["law or police", /lawyer|legal|court|police/], ["government services", /\.gov\.in$|\.nic\.in$|aadhaar|uidai|digilocker/], ["your mail and messages", /\bmail|whatsapp|telegram|signal\.org|outlook/], ["shopping", /shop|store|amazon\.|flipkart|myntra|meesho/], ["travel", /irctc|makemytrip|airline|booking|\buber|\bola/], ["learning", /school|college|university|coursera|edu\b|course/], ["news", /news|times|hindu\b|ndtv/]];
/** What a stranger could guess from a name alone. A guess from words in the name, and it can be wrong. */
export const topicOf = (n) => TOPICS.find(([, re]) => re.test(n))?.[0] ?? "";

export async function readCapture(bytes) {
  const all = []; let count = 0, first = Infinity, last = 0; for (const x of packets(bytes)) { if (AIR.has(x.link)) throw new Error("This recording was made by listening to the air, so it holds other people's traffic. We do not read it. Record on your own device instead."); if (!(x.link in LINKS)) throw new Error(`We do not know this kind of recording (link type ${x.link}).`); if (++count > 500_000) break; const p = open(x); if (x.t) { first = Math.min(first, x.t); last = Math.max(last, x.t); } if (p) all.push(p); }
  if (!all.length) throw new Error("There are no packets in this recording.");
  const own = whose(all), names = new Map(), http = [], tcp = new Map(), quic = new Map(), device = { names: new Set(), kinds: new Set(), mac: "" }, far = new Set(); let others = 0, mine = 0, sent = 0, hidden = 0, secureDns = 0, unread = 0;
  const saw = (name, how, t) => { name = name.toLowerCase().replace(/\.$/, ""); if (!HOST.test(name) || /\.(arpa|local|home|lan|internal)$/.test(name)) return; const n = names.get(name) ?? { name, how: new Set(), times: [] }; n.how.add(how); if (t) n.times.push(t); names.set(name, n); };
  const mineIps = new Set(); for (const p of all) if (own(p) && p.src && p.src !== "0.0.0.0") mineIps.add(p.src);
  for (const p of all) {
    if (!own(p)) { if (!mineIps.has(p.dst) && (p.src || p.smac)) others++; else mine++; continue; } mine++; sent += p.size; const d = p.data; if (!d) continue; if (!many(p.dst)) far.add(p.dst);
    if (p.udp && p.dport === 53) for (const q of readDns(d)?.asks ?? []) saw(q.name, "lookup", p.t);
    else if (p.udp && p.dport === 5353) { const m = readDns(d); for (const a of m?.answers ?? []) if ([1, 28, 33].includes(a.type) && /\.local$/i.test(a.name)) device.names.add(a.name.replace(/\.local$/i, "").replace(/\._[\w-]+\._(tcp|udp)$/i, "")); }
    else if (p.udp && p.dport === 67 && d.length > 240) { device.mac = hex(d.subarray(28, 34)); for (let o = 240; o + 1 < d.length && d[o] !== 255; ) { if (!d[o]) { o++; continue; } const s = ascii(d.subarray(o + 2, o + 2 + d[o + 1])).replace(/[^\x20-\x7e]/g, ""); if (d[o] === 12 && s) device.names.add(s); if (d[o] === 60 && s) device.kinds.add(s); o += 2 + d[o + 1]; } }
    else if (p.udp && d[0] >= 0xc0 && d.length > 100) { const k = `${p.src} ${p.sport} ${p.dst} ${p.dport}`, f = quic.get(k) ?? { t: p.t, list: [], pieces: [] }; if (f.list.length < 12) f.list.push(d); quic.set(k, f); }
    else if (p.tcp) { const k = `${p.src} ${p.sport} ${p.dst} ${p.dport}`; let f = tcp.get(k); if (!f || (p.syn && f.list.length)) { if (f) tcp.set(`${k} ${f.t} ${tcp.size}`, f); f = { t: p.t, port: p.dport, base: p.syn ? (p.seq + 1) >>> 0 : p.seq, list: [], n: 0 }; tcp.set(k, f); if (p.dport === 853) secureDns++; } if (d.length && f.n < 65_536) { const at = (p.seq - f.base) | 0; if (at >= 0) { f.list.push([at, d]); f.n += d.length; } } }
  }
  for (const f of tcp.values()) {
    const b = pieces(f.list); if (!b.length) continue; if (f.port === 53) { for (let o = 0; o + 2 < b.length; ) { const n = (b[o] << 8) | b[o + 1]; for (const q of readDns(b.subarray(o + 2, o + 2 + n))?.asks ?? []) saw(q.name, "lookup", f.t); o += 2 + n; } continue; }
    if (b[0] === 22) { const n = tlsName(b); if (n === ECH) hidden++; else if (n) saw(n, "hello", f.t); else unread++; continue; }
    if (!/^(GET|POST|PUT|HEAD|DELETE|PATCH|OPTIONS) /.test(ascii(b.subarray(0, 8)))) continue;
    for (const [, method, path, head] of ascii(b).matchAll(/(GET|POST|PUT|HEAD|DELETE|PATCH|OPTIONS) (\S{1,2000}) HTTP\/1\.[01]\r\n([\s\S]{0,16000}?)\r\n\r\n/g)) { const h = Object.fromEntries(head.split("\r\n").map((l) => l.split(/:\s*(.*)/s)).filter((x) => x.length > 1).map((x) => [x[0].toLowerCase(), x[1]])), host = (h.host ?? "").replace(/:\d+$/, "").toLowerCase(); if (host) saw(host, "open", f.t); http.push({ method, host: host || "an address without a name", path: path.split("?")[0], asks: [...new URLSearchParams(path.split("?")[1] ?? "").keys()].slice(0, 12), cookies: (h.cookie ?? "").split(";").map((c) => c.split("=")[0].trim()).filter(Boolean).slice(0, 12), login: !!h.authorization, agent: h["user-agent"] ?? "", t: f.t }); }
  }
  for (const f of quic.values()) { for (const d of f.list) await quicPieces(d, f); const h = pieces(f.pieces); if (!h.length) continue; const n = helloName(h); if (n === ECH) hidden++; else if (n) saw(n, "quic", f.t); else unread++; }
  const sites = new Map(); for (const n of names.values()) { const k = siteOf(n.name), s = sites.get(k) ?? { site: k, names: [], how: new Set(), first: Infinity, times: 0, topic: "" }; s.names.push(n.name); for (const x of n.how) s.how.add(x); s.first = Math.min(s.first, ...n.times.slice(0, 1000)); s.times += n.times.length; s.topic ||= topicOf(n.name); sites.set(k, s); }
  return { packets: count, mine, others, seconds: Number.isFinite(first) ? last - first : 0, start: Number.isFinite(first) ? first : 0, sent, far: far.size, hidden, unread, secureDns, http, device: { names: [...device.names], kinds: [...device.kinds], fixed: device.mac ? !(parseInt(device.mac.slice(0, 2), 16) & 2) : null }, sites: [...sites.values()].map((s) => ({ ...s, how: [...s.how] })).sort((a, b) => a.first - b.first) };
}

/** Who could read what of a recording, and what a fix takes away. The reasoning is in docs: the owner of a Wi-Fi sees what a neighbour sees. */
export const WATCHERS = [["near", "A stranger nearby, open Wi-Fi"], ["guest", "Another guest who knows the password"], ["owner", "Whoever runs the Wi-Fi"], ["provider", "The internet provider"]];
export function visible(r, who, { dns = false, vpn = false } = {}) {
  const sites = vpn ? [] : r.sites.map((s) => ({ ...s, how: s.how.filter((x) => !(dns && x === "lookup")) })).filter((s) => s.how.length);
  return { sites, http: vpn ? [] : r.http, device: who === "provider" ? { names: [], kinds: [], fixed: null } : r.device };
}
