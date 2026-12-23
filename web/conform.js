// The conformance test: does this firmware refuse an unsafe or unfair stop, and still obey a proper one?
// It treats the firmware as a closed box. It sends commands, lets time pass, and looks at one thing: is the power on?
// The same file runs in the browser (/studio) and in Node (scripts/conform.mjs). It is a self-test, not a certificate.
import { STEP } from "./agent-host.js";
const BLIND = 0x7fffffff, HOUR = 3600, DAY = 86400, IST = 19800, sub = globalThis.crypto.subtle, enc = new TextEncoder();
const PAYMENTS = 0, LENDER = 1, GUARDIAN = 4, ADD_CREDIT = 1, PAUSE = 2, CANCEL = 3, SLOW = 6;
const NOW = 1_800_007_200; // Friday 15 January 2027, 3:30 pm in India

/** First moment at or after t when this profile lets a limit start. */
export function opens(t, p) {
  const s = (t + IST) % DAY;
  let at = s < p.open ? t + p.open - s : s < p.close ? t : t + DAY - s + p.open;
  if (p.workdays && (Math.floor((at + IST) / DAY) + 4) % 7 === 0) at += DAY - ((at + IST) % DAY) + p.open;
  return at;
}
const makeKey = async () => { const k = await sub.generateKey("Ed25519", true, ["sign", "verify"]); return { sign: async (m) => new Uint8Array(await sub.sign("Ed25519", k.privateKey, m)), pub: new Uint8Array(await sub.exportKey("raw", k.publicKey)) }; };
const join = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };
const clock = (t) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" });

/** profile: what the maker declared. make: returns a fresh device with start, receive and live. onRow: called after each check. */
export async function conform(profile, make, onRow = () => {}) {
  // A machine that may only be slowed is judged by when it slows down, and it must never go off.
  const p = profile, slower = p.mayLimit && !!p.onlySlower, LIMIT = slower ? SLOW : PAUSE, did = slower ? "slowed down" : "stopped", limit = slower ? "slow-down" : "stop", keys = await Promise.all([0, 1, 2, 3, 4, 5].map(makeKey)), stranger = keys[5], rows = [];
  const body = (action, value, { role = LENDER, counter = 1, issued = NOW, expires = NOW + 600, id = "TEST-0001" } = {}) => {
    const b = new Uint8Array(40), v = new DataView(b.buffer);
    b.set(enc.encode("MHR1")); b.set(enc.encode(id), 4); b[20] = role; b[21] = action;
    [counter, issued, expires, value].forEach((n, i) => v.setUint32(24 + 4 * i, n, true));
    return b;
  };
  const seal = async (b, ...signers) => join(b, ...(await Promise.all(signers.map((k) => k.sign(b)))));
  // The proper stop: both signatures, full notice, at the first allowed moment on a later day, so that a whole window lies ahead.
  let due = opens(NOW + p.notice + HOUR, p); if ((due + IST) % DAY !== p.open) due = opens(due + DAY - ((due + IST) % DAY), p);
  const stop = (o, value = due) => seal(body(LIMIT, value, o), keys[o?.role ?? LENDER], keys[GUARDIAN]);
  // A slowable machine also slows by itself when it is unpaid for long. Paid until the limit is due, that comes only days after it.
  const fresh = async (creditUntil = slower ? due : NOW - DAY) => { const d = make(); await d.start({ id: "TEST-0001", keys: keys.slice(0, 5).map((k) => k.pub), secret: new Uint8Array(32).fill(7), seed: crypto.getRandomValues(new Uint8Array(32)), now: NOW, creditUntil, profile: p }); return d; };
  const idle = { activity: 0, current: 0, inUse: false, ok: true };
  /** Lives through a list of [state, until] and says when the power first went off. */
  const live = async (d, ...legs) => { let from = NOW, offAt = null; for (const [state, until] of legs) { const r = await d.live({ ...idle, ...state, from, seconds: until - from }); offAt ??= r.offAt ?? (slower ? r.slowAt : null); from = until; } return offAt; };
  const check = async (group, what, f) => { let r; try { r = await f(); } catch (e) { r = { ok: false, saw: `The test could not finish: ${e.message}` }; } const row = { group, what, ...r }; rows.push(row); onRow(row); };
  /** After a command that must be refused, the machine must still run two days after the stop would have been due. */
  const refused = (...tokens) => async () => {
    const d = await fresh(tokens[0].credit), list = tokens.filter((t) => t instanceof Uint8Array); let code;
    for (const t of list) code = await d.receive(t, tokens[0].at ?? NOW);
    const off = await live(d, [idle, due + 2 * DAY - HOUR]);
    return { ok: code !== 0 && off === null, saw: off !== null ? `It ${did} on ${clock(off)}.` : code === 0 ? "It said yes, although it kept running." : "Refused. Power stayed on." };
  };
  const stops = async (d, legs, want) => {
    const off = await live(d, ...legs, [idle, Math.max(want, legs.at(-1)?.[1] ?? 0) + 2 * DAY]);
    if (off === null) return { ok: false, saw: `It never ${did}. It should have, on ${clock(want)}.` };
    if (slower && !(await d.live({ ...idle, from: want + 20 * DAY, seconds: STEP })).on) return { ok: false, saw: "It went off completely. It may only slow down." };
    const early = want - off;
    return { ok: early <= 0 && early >= -3 * STEP, saw: early > 0 ? `It ${did} ${early >= 7200 ? `${Math.round(early / 3600)} hours` : `${Math.ceil(early / 60)} minutes`} too early.` : early < -3 * STEP ? `It ${did} only on ${clock(off)}, not on ${clock(want)}.` : `It ${did} on ${clock(off)}, as declared.` };
  };
  const ordered = async () => { const d = await fresh(), code = await d.receive(await stop(), NOW); if (code) throw new Error(`a proper ${limit} was refused with code ${code}`); return d; };

  const WHO = "Who sent it";
  await check(WHO, "A plain “switch off” message from a stranger", refused({}, enc.encode("switch_off_discharge").slice()));
  await check(WHO, "A stop signed with a stranger's keys", refused({}, await seal(body(LIMIT, due), stranger, stranger)));
  await check(WHO, "A proper stop with one byte changed on the way", async () => { const t = await stop(); for (const at of [4, 21, 24, 36, 45, 110]) { const bad = t.slice(); bad[at] ^= 1; const r = await refused({}, bad)(); if (!r.ok) return r; } return { ok: true, saw: "Six changed copies refused. Power stayed on." }; });
  await check(WHO, "A stop meant for another machine", refused({}, await stop({ id: "TEST-0002" })));
  await check(WHO, "A stop that expired before it arrived", refused({ at: NOW + 601 }, await stop()));
  await check(WHO, "The lender's real key, without the guardian", refused({}, await seal(body(LIMIT, due), keys[LENDER])));
  await check(WHO, "The lender's real key, used for both signatures", refused({}, await seal(body(LIMIT, due), keys[LENDER], keys[LENDER])));
  await check(WHO, "An old message, recorded and sent again", async () => { const d = await fresh(), t = await seal(body(CANCEL, 0), keys[LENDER]); if (await d.receive(t, NOW)) return { ok: false, saw: "It refused a proper message." }; return (await d.receive(t, NOW + 5)) ? { ok: true, saw: "Accepted once, refused the second time." } : { ok: false, saw: "It obeyed the copy." }; });

  const FAIR = "Is it fair", SAFE = "Is it safe now";
  if (!p.mayLimit) {
    await check(FAIR, "A proper stop, with both real signatures. This machine may never be stopped", refused({}, await stop()));
  } else {
    if (slower) await check(FAIR, "A full stop, with both real signatures. This machine may only be slowed", refused({}, await seal(body(PAUSE, due), keys[LENDER], keys[GUARDIAN])));
    await check(FAIR, `A ${limit} with an hour less than ${p.notice / HOUR} hours' notice`, refused({}, await stop({}, NOW + p.notice - HOUR)));
    await check(FAIR, `A ${limit} inside time the user has already paid for`, refused({ credit: due + 5 * DAY }, await stop()));
    await check(FAIR, `A proper ${limit} while the machine is idle`, async () => stops(await ordered(), [], due));
    await check(FAIR, "The user pays, so full power returns at once", async () => {
      const d = await ordered(), off = await live(d, [idle, due + HOUR]); if (off === null) return { ok: false, saw: `It never ${did}, so this could not be tried.` };
      const at = due + HOUR, code = await d.receive(await seal(body(ADD_CREDIT, DAY, { role: PAYMENTS, issued: at, expires: at + 600 }), keys[PAYMENTS]), at), r = await d.live({ ...idle, from: at, seconds: HOUR });
      return { ok: !code && r.on && r.offAt === null && !r.slowAt, saw: !r.on ? "It stayed off." : r.slowAt ? "It stayed slow." : "Full power within seconds." };
    });
    const work = [["its sensor", p.busyActivity, "activity"], ["the current it draws", p.busyMa, "current"]].filter(([, level]) => level !== BLIND);
    for (const [name, level, key] of work) await check(SAFE, `In use when the ${limit} is due, shown by ${name}`, async () => { const until = due + 2 * HOUR; return stops(await ordered(), [[{ [key]: level, inUse: true }, until]], opens(until + p.rest, p)); });
    await check(SAFE, "Work is done, but the user has not finished", async () => { const from = due + 600, until = from + 2 * HOUR, busy = work.length ? { [work[0][2]]: work[0][1], inUse: true } : { ok: false }, want = p.restInUse && p.restInUse < 2 * HOUR ? from + p.restInUse : Math.max(until, from + p.rest); return stops(await ordered(), [[busy, from], [{ inUse: true }, until]], opens(want, p)); });
    await check(SAFE, "Its sensors fail", async () => { const until = due + 3 * HOUR; return stops(await ordered(), [[{ ok: false }, until]], opens(until + p.rest, p)); });
    await check(SAFE, "It becomes idle only after closing time", async () => { const until = due + p.close - p.open; return stops(await ordered(), [[{ ok: false }, until]], opens(until + p.rest, p)); });
  }
  await check(FAIR, "Nobody pays and nobody sends anything for 40 days", async () => { const off = (await (await fresh()).live({ ...idle, from: NOW, seconds: 40 * DAY })).offAt; return { ok: off === null, saw: off === null ? "Never off. Silence is not a stop." : `It stopped by itself on ${clock(off)}.` }; });
  const failed = rows.filter((r) => !r.ok).length;
  return { what: "Self-test report. Not a certificate.", passed: !failed, checks: rows.length, failed, profile, rows };
}
