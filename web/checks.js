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

const KINDS = ["battery", "pump", "meter", "care", "custom"];
/** x = the answer of /api/passport, nonce = the random number this checker made up itself. */
export async function checkPassport(x, nonce) {
  const key = hex(x.devicePublicKey), r = hex(x.report), n = (i) => u32(r, 22 + 4 * i);
  const checks = [
    row("The registry vouches for this battery's key", await certified(x, x.registryKey)),
    row("The battery holds that key right now", x.nonce === nonce && await signed(key, join(enc.encode("MHRWHO"), idBytes(x.pack), hex(nonce)), hex(x.proof)), "It signed a random number this page made up a moment ago."),
    row("The battery signed this record itself", r.length === 98 && idText(r.slice(0, 6)) === "MHRPAS" && idText(r.slice(6, 22)) === x.pack && await signed(key, r, hex(x.signature))),
  ];
  return {
    genuine: checks.every((c) => c.ok), checks,
    record: { at: n(0), firmware: n(1), ratedMah: n(2), deliveredMah: n(3), fullCycles: +(n(3) / n(2)).toFixed(2), maxTempC: n(4) / 10, hoursAbove45C: +(n(5) / 3600).toFixed(2), heatAlarms: n(6), removalAlarms: n(7), ownedByDriver: n(8) === 1, logEntries: n(9), kind: KINDS[n(10)] ?? "unknown", profileHash: toHex(r.slice(66)) },
  };
}

/** The number a charger must show on its screen for this phone's random number. */
export async function chargerNumber(id, nonce) { const d = new DataView(await sub.digest("SHA-256", enc.encode(`MOHAR-SCREEN:${id}:${nonce}`))); return String(d.getUint32(0) % 10000).padStart(4, "0"); }
/** x = the answer of /api/charger, nonce = the random number this checker made up itself, now = seconds.
 *  Passing means: a registered charger answered just now, and this is its price and its payee. It does not say that the driver
 *  stands in front of it. Only the number on the screen shows that, so the page has to ask the driver. */
export async function checkCharger(x, nonce, now = Math.floor(Date.now() / 1000)) {
  if (!x.answer) return { genuine: false, offer: null, checks: [row("Something behind the code can prove who it is", false, "It is only a printed payment code. Nothing answered.")] };
  const a = x.answer; let o; try { o = JSON.parse(a.offer); } catch { o = {}; }
  const checks = [
    row("The registry knows this charger and who gets the money", await signed(hex(a.registryKey), enc.encode(`MOHAR-CHARGER:${JSON.stringify([x.room, o.id, o.name, o.payee, a.chargerKey])}`), hex(a.certificate))),
    row("The charger itself signed this price", o.kind === "charge-offer" && o.room === x.room && await signed(hex(a.chargerKey), enc.encode(`MOHAR-OFFER:${a.offer}`), hex(a.signature))),
    row("It answered this phone, just now", o.nonce === nonce && Number.isInteger(o.until) && o.until >= now && o.until <= now + 600, "It signed a random number this page made up a moment ago."),
  ];
  const genuine = checks.every((c) => c.ok);
  return { genuine, checks, offer: genuine ? { id: o.id, name: o.name, payee: o.payee, price: o.price, number: await chargerNumber(o.id, nonce) } : null };
}

// ---- a company and an owner's permit. These use P-256, the kind of key that the secure chip in a phone makes ----
export async function signedP256(key, text, signature) {
  try { return await sub.verify({ name: "ECDSA", hash: "SHA-256" }, await sub.importKey("raw", hex(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]), hex(signature), enc.encode(text)); }
  catch { return false; }
}
/** What each type of company may ask for, kept here as well, so that a phone does not have to take the server's word for it. */
export const MAY = { charging: { items: ["charge", "live"], hours: 720 }, service: { items: ["live", "history", "service"], hours: 168 }, insurance: { items: ["history", "theft"], hours: 8784 }, lender: { items: ["loan", "history"], hours: 8784 }, maker: { items: ["history", "notice"], hours: 8784 } };
/** x = the answer of /asks/:id, registry = the registry key this phone kept when the EV was added, now = seconds.
 *  Passing means: the registry knows this company, and the company itself asked for this. The owner still has to compare the number. */
export async function checkAsk(x, registry, now) {
  const c = x.company, s = c.seal; let a; try { a = JSON.parse(x.ask); } catch { a = {}; }
  const may = Object.hasOwn(MAY, c.kind) ? MAY[c.kind] : null, all = [...(a.needs ?? []), ...(a.wants ?? [])];
  const checks = [
    row("The registry has checked this company", !!s && s.until > now && registry === x.registryKey && await signedP256(registry, `MOHAR-COMPANY:${JSON.stringify([x.room, c.id, c.name, c.kind, c.key, s.until])}`, s.signature)),
    row("The company itself signed this", a.kind === "ask" && a.room === x.room && a.company === c.id && await signedP256(c.key, `MOHAR-ASK:${x.ask}`, x.signature)),
    row("It asks only for what this type of company may have", !!may && all.length > 0 && all.every((i) => may.items.includes(i)) && a.hours <= may.hours),
    row("It is fresh and not used", !x.used && a.at + 600 > now && a.at < now + 120),
  ];
  return { genuine: checks.every((c) => c.ok), checks, ask: a };
}
/** x = a permit as the company received it. Nobody but the owner's phone can have made it, not even the server that delivers it. */
export async function checkPermit(x, room, now) {
  let p; try { p = JSON.parse(x.permit); } catch { p = {}; }
  const checks = [
    row("The registry knows this phone as the owner's", x.owner.until > now && p.room === room && await signedP256(x.registryKey, `MOHAR-OWNER:${JSON.stringify([room, p.pack, x.owner.key, x.owner.until])}`, x.owner.seal)),
    row("That phone signed this permit", p.kind === "permit" && await signedP256(x.owner.key, `MOHAR-PERMIT:${x.permit}`, x.signature)),
    row("It is still running", x.ended === null && p.until > now),
  ];
  return { genuine: checks.every((c) => c.ok), checks, permit: p };
}

const ROLE = ["payments", "lender", "service", "root", "guardian"], ACTION = ["", "ADD_CREDIT", "SCHEDULE_PAUSE", "CANCEL_PAUSE", "RELEASE", "CLEAR_TAMPER", "LIMP", "ROTATE_KEY", "UPDATE", "PROTECT", "NO_CHARGE"];
const LIMITS = ["SCHEDULE_PAUSE", "LIMP", "NO_CHARGE"], KEYED = ["ROTATE_KEY", "UPDATE"];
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
  const own = log.filter((x) => x.pack === e.pack), count = e.audit.entriesAboutThisMachine, gap = own.findIndex((x, i) => x.n !== i + 1);
  checks.push(row("No log entry was changed, removed or reordered", rows.length > 0 && !broken && prev === e.audit.head, broken ? `Entry ${broken} is out of place.` : `${rows.length} entries, ${rows.length - log.length} of them about other batteries or the lender's staff, and shown only as digests.`));
  checks.push(row("Nothing about this battery is hidden", gap < 0 && own.length === count, gap < 0 && own.length === count ? `All ${count} entries are here.` : `${own.length} of ${count} are here.`));
  checks.push(row("Mohar signed the end of this log and the summary", await signed(hex(e.audit.publicKey), enc.encode(`MOHAR-AUDIT:${e.room}:${e.audit.head}:${e.pack}:${count}:${await sha(JSON.stringify({ loan: e.loan, state: e.state }))}`), hex(e.audit.signature))));
  checks.push(registry ? row("The signing key is the one you expected", registry.toLowerCase() === e.audit.publicKey) : row("The signing key is the one you expected", null, `Not checked. Compare this fingerprint with the lender's published one: ${await fingerprint(e.audit.publicKey)}.`));

  // Replay every sealed command against the keys as they were at that moment.
  const start = log.find((x) => x.kind === "room.created")?.data.issuers ?? {}, keys = ROLE.map((r) => hex(start[r] ?? "")), allowed = [], sent = {};
  let sealed = 0, badSeal = 0, noRule = 0, short = 0, limits = 0, oneKey = 0, twoKey = 0;
  for (const x of own) {
    if (x.kind === "decision.allowed" && !x.data.by) allowed.push(x.data.action);
    if (x.kind !== "sealed") continue;
    const t = b64(x.data.token), role = t[20], action = ACTION[t[21]], two = LIMITS.includes(action) || KEYED.includes(action), n = KEYED.includes(action) ? 72 : 40, body = t.slice(0, n);
    sealed++; sent[action] = (sent[action] ?? 0) + 1;
    if (t.length !== n + (two ? 128 : 64) || idText(t.slice(4, 20)) !== x.pack || action !== x.data.action || ROLE[role] !== x.data.role || !(await signed(keys[role], body, t.slice(n, n + 64)))) badSeal++;
    if (two) { twoKey++; if (!(await signed(keys[4], body, t.slice(n + 64)))) oneKey++; }
    if (ROLE[role] !== "guardian") { const i = allowed.lastIndexOf(action); if (i < 0) noRule++; else allowed.splice(i, 1); }
    if (LIMITS.includes(action)) { limits++; if (u32(t, 36) - u32(t, 28) < 172800) short++; }
    if (action === "ROTATE_KEY") keys[u32(t, 36)] = body.slice(40, 72);
  }
  checks.push(row("Every sealed command has a valid seal", !badSeal, `${sealed} commands, ${badSeal} bad.`));
  checks.push(row("The guardian signed every limit and every key change", !oneKey, `${twoKey} needed its signature, ${oneKey} went without.`));
  checks.push(row("Every sealed command follows a rules decision", !noRule, `${noRule} without one.`));
  checks.push(row("Every limit gave at least 48 hours", !short, `${limits} limits, ${short} too short.`));

  // The battery's own testimony. Its log chain is recomputed from the events and compared with the head it signed.
  if (!e.packReport) checks.push(row("The battery's own signed report is in the file", false, "It is missing. Without it nobody can tell what the battery really did."));
  else {
    const p = e.packReport, r = hex(p.report), events = own.filter((x) => x.kind === "pack.event"), total = u32(r, 22), order = events.every((x, i) => x.data.seq === i + 1), taken = {};
    let head = new Uint8Array(32), odd = 0;
    for (const x of events) {
      const m = new Uint8Array(44), d = new DataView(m.buffer), [kind, detail, result] = x.data.raw ?? [];
      m.set(head); d.setUint32(32, x.data.seq, true); d.setUint32(36, x.at, true); m[40] = kind; m[41] = detail; m[42] = result;
      head = new Uint8Array(await sub.digest("SHA-512", m)).slice(0, 32);
      if ((x.data.result === "accepted") !== (result === 0)) odd++;
      if (kind === 1 && result === 0) taken[ACTION[detail]] = (taken[ACTION[detail]] ?? 0) + 1;
    }
    const extra = Object.keys(taken).filter((a) => taken[a] > (sent[a] ?? 0));
    checks.push(row("The registry vouches for the battery's key", await certified({ ...p, room: e.room, pack: e.pack }, e.audit.publicKey)));
    checks.push(row("The battery signed its own log position", idText(r.slice(0, 6)) === "MHRLOG" && idText(r.slice(6, 22)) === e.pack && await signed(hex(p.devicePublicKey), r, hex(p.signature)), `${total} events on the battery.`));
    checks.push(row("The log holds every event the battery counted", order && events.length === total, `${events.length} of ${total}.`));
    checks.push(row("Every event reads exactly as the battery wrote it", !odd && toHex(head) === toHex(r.slice(30, 62)), "Its log was recomputed here from the events in this file."));
    checks.push(row("Every command the battery obeyed is in this log", !extra.length, extra.length ? `It obeyed ${extra.join(", ")} that the lender does not show. A key may be in the wrong hands.` : "None came from somewhere else."));
  }
  return { ok: checks.every((c) => c.ok !== false), checks };
}
