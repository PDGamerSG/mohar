// Checks anyone can run without trusting Mohar's server. Used by the pages and by scripts/verify-evidence.mjs.
// Needs only WebCrypto: Ed25519 signatures and SHA-256.
const enc = new TextEncoder(), sub = globalThis.crypto.subtle;
const hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
const toHex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
const idBytes = (id) => { const b = new Uint8Array(16); b.set(enc.encode(id).slice(0, 16)); return b; };
const idText = (b) => new TextDecoder().decode(b).replace(/\0+$/, "");
const u32 = (b, at) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
export async function signed(key, message, signature) {
  try { return await sub.verify("Ed25519", await sub.importKey("raw", key, "Ed25519", false, ["verify"]), signature, message); }
  catch (e) { if (e.name === "NotSupportedError") throw new Error("This browser cannot check Ed25519 signatures. Use a current Chrome, Firefox or Safari."); return false; }
}
const row = (what, ok, detail = "") => ({ what, ok, detail });
export const fingerprint = async (key) => toHex(await sub.digest("SHA-256", hex(key))).slice(0, 16).match(/..../g).join(" ");
const certified = (x, registry) => signed(hex(registry), enc.encode(`MOHAR-DEVICE:${x.room}:${x.pack}:${x.devicePublicKey}`), hex(x.certificate));

/** x = the answer of /api/passport, nonce = the random number this checker made up itself. */
export async function checkPassport(x, nonce) {
  const key = hex(x.devicePublicKey), r = hex(x.report), n = (i) => u32(r, 22 + 4 * i);
  const checks = [
    row("The registry vouches for this battery's key", await certified(x, x.registryKey)),
    row("The battery holds that key right now", x.nonce === nonce && await signed(key, join(enc.encode("MHRWHO"), idBytes(x.pack), hex(nonce)), hex(x.proof)), "It signed a random number this page made up a moment ago."),
    row("The battery signed this record itself", r.length === 62 && idText(r.slice(0, 6)) === "MHRPAS" && idText(r.slice(6, 22)) === x.pack && await signed(key, r, hex(x.signature))),
  ];
  return {
    genuine: checks.every((c) => c.ok), checks,
    record: { at: n(0), firmware: n(1), ratedMah: n(2), deliveredMah: n(3), fullCycles: +(n(3) / n(2)).toFixed(2), maxTempC: n(4) / 10, hoursAbove45C: +(n(5) / 3600).toFixed(2), heatAlarms: n(6), removalAlarms: n(7), ownedByDriver: n(8) === 1, logEntries: n(9) },
  };
}

const ROLE = ["payments", "lender", "service", "root"], ACTION = ["", "ADD_CREDIT", "SCHEDULE_PAUSE", "CANCEL_PAUSE", "RELEASE", "CLEAR_TAMPER", "LIMP", "ROTATE_KEY", "UPDATE"];
/** e = an evidence file. registry = the registry public key, obtained some other way.
 *  Without it, a pass only means the file agrees with itself. */
export async function checkEvidence(e, registry) {
  const rows = e.audit.rows, checks = [], log = [];
  const sha = async (s) => toHex(await sub.digest("SHA-256", enc.encode(s)));
  let prev = "0".repeat(64), broken = 0;
  for (const [i, r] of rows.entries()) {
    if (r.entry) { const x = JSON.parse(r.entry); log.push(x); if (!broken && x.seq !== i + 1) broken = i + 1; }
    prev = await sha(prev + (r.entry ? await sha(r.entry) : r.digest));
  }
  checks.push(row("No log entry was changed, removed or reordered", rows.length > 0 && !broken && prev === e.audit.head, broken ? `Entry ${broken} is out of place.` : `${rows.length} entries, ${rows.length - log.length} of them about other batteries and shown only as digests.`));
  checks.push(row("Mohar signed the end of this log", await signed(hex(e.audit.publicKey), enc.encode(`MOHAR-AUDIT:${e.room}:${e.audit.head}`), hex(e.audit.signature))));
  checks.push(registry ? row("The signing key is the one you expected", registry.toLowerCase() === e.audit.publicKey) : row("The signing key is the one you expected", null, `Not checked. Compare this fingerprint with the lender's published one: ${await fingerprint(e.audit.publicKey)}.`));

  // Replay every sealed command against the keys as they were at that moment.
  const start = log.find((x) => x.kind === "room.created")?.data.issuers ?? {}, keys = new Map(), allowed = new Map();
  let sealed = 0, badSeal = 0, noRule = 0, short = 0, limits = 0;
  for (const x of log) {
    if (x.kind === "decision.allowed") allowed.set(x.pack, x.data.action);
    if (x.kind !== "sealed") continue;
    const t = b64(x.data.token), body = t.slice(0, -64), role = t[20], action = ACTION[t[21]], own = keys.get(x.pack) ?? ROLE.map((r) => hex(start[r] ?? ""));
    keys.set(x.pack, own); sealed++;
    if (idText(t.slice(4, 20)) !== x.pack || action !== x.data.action || ROLE[role] !== x.data.role || !(await signed(own[role], body, t.slice(-64)))) badSeal++;
    if (allowed.get(x.pack) !== action) noRule++;
    allowed.delete(x.pack);
    if (action === "SCHEDULE_PAUSE" || action === "LIMP") { limits++; if (u32(t, 36) - u32(t, 28) < 172800) short++; }
    if (action === "ROTATE_KEY") own[u32(t, 36)] = body.slice(40, 72);
  }
  checks.push(row("Every sealed command has a valid seal", !badSeal, `${sealed} commands, ${badSeal} bad.`));
  checks.push(row("Every sealed command follows a rules decision", !noRule, `${noRule} without one.`));
  checks.push(row("Every limit gave at least 48 hours", !short, `${limits} limits, ${short} too short.`));
  if (e.packReport) {
    const p = e.packReport, r = hex(p.report), got = log.filter((x) => x.kind === "pack.event" && x.pack === e.pack).length;
    checks.push(row("The registry vouches for the battery's key", await certified({ ...p, room: e.room, pack: e.pack }, e.audit.publicKey)));
    checks.push(row("The battery signed its own log position", idText(r.slice(6, 22)) === e.pack && await signed(hex(p.devicePublicKey), r, hex(p.signature)), `${u32(r, 22)} events on the battery.`));
    checks.push(row("The log holds every event the battery counted", got === u32(r, 22), `${got} of ${u32(r, 22)}.`));
  }
  return { ok: checks.every((c) => c.ok !== false), checks };
}
