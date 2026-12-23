#!/usr/bin/env node
// Looks at the network this computer is on right now, and at this computer's own connections. Needs Node 20 or newer, no
// administrator rights and no installation:   node netcheck.mjs            (add  --save result.json  to open it on the Wi-Fi page)
//
// It never listens to other people's traffic and never contacts other devices on the network. To test the way out it asks a few
// public addresses, which see your internet address as with any visit: captive.apple.com, connectivitycheck.gstatic.com,
// www.wikipedia.org, github.com, www.cloudflare.com, and two names that do not exist.
// It never says "safe". "Not seen" means only that this test did not find it at this moment.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { writeFile } from "node:fs/promises";
import { get } from "node:http";
import { platform } from "node:os";
import { connect, rootCertificates } from "node:tls";

const WAIT = 6000;
/** Everything that touches the outside, so that tests can stand in for a hostile network. */
export const real = {
  os: platform(), pid: process.pid,
  run: (cmd, args) => new Promise((yes) => execFile(cmd, args, { timeout: WAIT, maxBuffer: 8e6 }, (e, out) => yes(out || ""))),
  lookup: (name) => lookup(name, { all: true }).then((a) => a.map((x) => x.address)),
  http: (url) => new Promise((yes, no) => { const r = get(url, { timeout: WAIT, headers: { "user-agent": "netcheck" } }, (s) => { let b = ""; s.setEncoding("utf8"); s.on("data", (d) => { if (b.length < 20_000) b += d; }).on("end", () => yes({ status: s.statusCode, to: s.headers.location ?? "", body: b })).on("error", no); }); r.on("timeout", () => r.destroy(new Error("no answer"))).on("error", no); }),
  tls: (host) => new Promise((yes, no) => { const s = connect({ host, port: 443, servername: host, ca: rootCertificates, rejectUnauthorized: false, timeout: WAIT }, () => { const c = s.getPeerCertificate(); yes({ ok: s.authorized, why: String(s.authorizationError ?? ""), issuer: String(c?.issuer?.O ?? c?.issuer?.CN ?? "nobody") }); s.destroy(); }); s.on("timeout", () => s.destroy(new Error("no answer"))).on("error", no); }),
};
const seen = (text, fix) => ({ state: "seen", text, fix }), clear = (text) => ({ state: "not seen", text }), cannot = (text) => ({ state: "cannot tell", text });

export async function wifi(x) {
  let s = ""; if (x.os === "darwin") { const i = /interface:\s*(\S+)/.exec(await x.run("/sbin/route", ["-n", "get", "default"]))?.[1]; const t = i ? await x.run("/usr/sbin/ipconfig", ["getsummary", i]) : ""; if (/InterfaceType\s*:\s*WiFi/.test(t)) s = /^\s*Security\s*:\s*(.+)$/m.exec(t)?.[1] ?? ""; else if (t) return cannot("You are not on Wi-Fi right now."); }
  else if (x.os === "linux") { const l = (await x.run("nmcli", ["-t", "-f", "ACTIVE,SECURITY", "dev", "wifi"])).split("\n").find((r) => r.startsWith("yes:")); s = l === undefined ? "" : l.slice(4) || "none"; }
  else if (x.os === "win32") s = /^\s*(?:Authentication|प्रमाणीकरण)\s*:\s*(.+)$/m.exec(await x.run("netsh", ["wlan", "show", "interfaces"]))?.[1] ?? "";
  s = s.trim(); if (!s) return cannot("This computer did not tell us how the Wi-Fi is protected.");
  if (/owe|enhanced/i.test(s)) return clear(`No password, but every device gets its own encryption (${s}). People nearby cannot read along. The owner of the Wi-Fi still can see where you go.`);
  if (/none|open/i.test(s)) return seen("This Wi-Fi is open. Anybody nearby can record what your device sends, and read everything that is not encrypted by itself.", "Use mobile data or a VPN for anything private. Do not type passwords into the Wi-Fi's own login page.");
  if (/wep/i.test(s)) return seen(`This Wi-Fi uses ${s}, which was broken long ago. Treat it as open.`, "Use another network.");
  if (/wpa3|sae/i.test(s) && !/wpa2/i.test(s)) return clear(`Protected with ${s}. Other guests cannot read along just by knowing the password. The owner still can see where you go.`);
  if (/ent|802\.?1x|eap/i.test(s)) return clear(`Protected with ${s}. Everybody has a key of their own. The owner still can see where you go.`);
  return seen(`Protected with ${s}. In a public place many people know that password, and one who records the moment you join can read along. It keeps out people passing by, not other guests.`, "At home this is fine. In a café, treat it almost like an open network.");
}
export async function names(x) {
  try { await x.lookup("www.wikipedia.org"); } catch { return cannot("Site names cannot be looked up at all right now."); }
  let hit = 0; for (let i = 0; i < 2; i++) try { if ((await x.lookup(`nc-${randomBytes(9).toString("hex")}.com`)).length) hit++; } catch { /* the right answer: there is no such name */ }
  return hit ? seen("We asked for a site that does not exist and got an address. Somebody on the way changes the answers to site lookups. Often it is the internet provider, for advertising. A fake Wi-Fi does the same.", "Turn on encrypted DNS: “Private DNS” on Android, “Secure DNS” in the browser.") : clear("A site that does not exist was answered with “no such site”, as it should be.");
}
export async function portal(x) {
  const r = await Promise.allSettled([x.http("http://captive.apple.com/hotspot-detect.html"), x.http("http://connectivitycheck.gstatic.com/generate_204")]), [a, g] = r.map((y) => (y.status === "fulfilled" ? y.value : null)); if (!a && !g) return cannot("Neither test page answered.");
  const bad = [a && !(a.status === 200 && /<BODY>\s*Success\s*<\/BODY>/i.test(a.body)), g && !(g.status === 204 && !g.body)].some(Boolean);
  return bad ? seen("A test page came back changed. Either this Wi-Fi wants you to log in first, or something on the way rewrites pages that are not encrypted.", "A Wi-Fi login page may ask for a phone number and a code. It never needs your UPI PIN, card, or the password of your email.") : clear("Two unencrypted test pages arrived unchanged.");
}
export async function certificates(x) {
  const hosts = ["www.wikipedia.org", "github.com", "www.cloudflare.com"], r = await Promise.all(hosts.map((h) => x.tls(h).then((v) => ({ h, ...v }), () => null))), got = r.filter(Boolean), bad = got.filter((v) => !v.ok); if (!got.length) return cannot("No encrypted test connection could be opened.");
  return bad.length ? seen(`The certificate of ${bad.map((v) => v.h).join(", ")} is not from a public authority. It was issued by “${bad[0].issuer}” (${bad[0].why}). Something opens your encrypted connections and closes them again. It can be antivirus or your office. On a public Wi-Fi it is a reason to leave.`, "If the browser shows a certificate warning, do not continue. Leave this Wi-Fi.") : clear(`Genuine certificates from ${got.map((v) => v.h).join(", ")}. Nobody opened these connections on the way.`);
}
export async function downgrade(x) {
  const r = (await Promise.allSettled(["http://github.com/", "http://www.wikipedia.org/"].map((u) => x.http(u)))).filter((y) => y.status === "fulfilled").map((y) => y.value); if (!r.length) return cannot("The test sites did not answer.");
  return r.some((v) => !(v.status >= 300 && v.status < 400 && /^https:\/\//i.test(v.to))) ? seen("A site that always moves you to an encrypted address did not do so here. A login page can cause this, and so can an attack that keeps you on the unencrypted page.", "Turn on “HTTPS-only” or “Always use secure connections” in the browser.") : clear("Sites that insist on encryption could still move you to it.");
}
const PLAIN = { 21: "file transfer (FTP)", 23: "Telnet", 25: "mail", 80: "web without encryption", 110: "mail", 143: "mail", 1883: "device messages (MQTT)", 8080: "web without encryption" };
const local = (a) => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1|\[?f[cde])/i.test(a);
async function sockets(x) {
  if (x.os === "win32") return (await x.run("netstat", ["-ano", "-p", "TCP"])).split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p[0] === "TCP" && p[4] !== String(x.pid)).map((p) => ({ app: `process ${p[4]}`, from: p[1], to: p[3] === "LISTENING" ? "" : p[2] }));
  const out = []; let app = "", me = false; for (const l of (await x.run(x.os === "darwin" ? "/usr/sbin/lsof" : "lsof", ["-nP", "-iTCP", "-sTCP:ESTABLISHED,LISTEN", "-Fpcn"])).split("\n")) { if (l[0] === "p") me = l.slice(1) === String(x.pid); if (l[0] === "c") app = l.slice(1).replace(/\\x20/g, " "); if (l[0] === "n" && !me) { const [from, to = ""] = l.slice(1).split("->"); out.push({ app, from, to }); } } return out;
}
export async function open(x) {
  const all = await sockets(x), far = all.filter((s) => s.to && !local(s.to)); if (!all.length) return cannot("This computer did not list its connections.");
  const weak = [...new Set(far.map((s) => [s.app, PLAIN[/:(\d+)$/.exec(s.to)?.[1]]]).filter((s) => s[1]).map(([a, w]) => `${a} (${w})`))];
  return weak.length ? seen(`${weak.length === 1 ? "One program uses" : `${weak.length} programs use`} a connection that often has no encryption: ${weak.slice(0, 8).join(", ")}. We judge by its number only and did not look inside.`, "Update the program, or close it on public Wi-Fi.") : clear(`${far.length} open connections to the internet, none on a number that often means no encryption.`);
}
export async function doors(x) {
  const all = await sockets(x); if (!all.length) return cannot("This computer did not list its open doors.");
  const by = new Map(); for (const s of all) if (!s.to && /^(\*|0\.0\.0\.0|\[::\]|\[\*\]):/.test(s.from)) by.set(s.app, (by.get(s.app) ?? new Set()).add(/:(\d+)$/.exec(s.from)?.[1] ?? "?"));
  const list = [...by].map(([a, p]) => `${a} (${[...p].slice(0, 3).join(", ")}${p.size > 3 ? ", …" : ""})`);
  return list.length ? seen(`${list.length} program${list.length > 1 ? "s wait" : " waits"} for calls from other devices on this network: ${list.slice(0, 8).join(", ")}${list.length > 8 ? " and more" : ""}. A firewall may still stop them.`, "Turn off sharing, and stop programs you do not need. On Windows choose “Public network”.") : clear("No program waits for calls from other devices.");
}
export const CHECKS = [["wifi", "Who can listen nearby", wifi], ["names", "Are answers to site lookups changed", names], ["portal", "Are plain pages changed on the way", portal], ["certificates", "Does somebody open encrypted connections", certificates], ["downgrade", "Is encryption being switched off", downgrade], ["open", "Your programs that talk without encryption", open], ["doors", "Doors this computer leaves open", doors]];
export const look = async (x = real) => ({ tool: "netcheck", version: 1, at: Math.floor(Date.now() / 1000), results: await Promise.all(CHECKS.map(async ([id, title, f]) => ({ id, title, ...(await f(x).catch(() => cannot("This check did not work here."))) }))) });

if (import.meta.main ?? process.argv[1]?.endsWith("netcheck.mjs")) {
  console.log("Looking at your network. This takes up to 15 seconds.\n"); const r = await look(), mark = { seen: "!", "not seen": "-", "cannot tell": "?" };
  for (const c of r.results) console.log(`${mark[c.state]} ${c.title}\n  ${c.text}${c.fix ? `\n  What helps: ${c.fix}` : ""}\n`);
  console.log("! seen   - not seen in this test   ? cannot tell here\nNone of this proves that a network is safe.");
  const at = process.argv.indexOf("--save"); if (at > 0) { const f = process.argv[at + 1] ?? "netcheck.json"; await writeFile(f, JSON.stringify(r, null, 2)); console.log(`Saved to ${f}. Open it on the Wi-Fi page. It names programs on this computer, so think before you pass it on.`); }
}
