// Three minutes for somebody in a hurry: attack a battery, pay its rent with no network, check the record.
// The sentences are ours, but each one appears only after a private demo fleet, started for this visitor, gave that answer.
import { h, $, show, time, rupees } from "/app.js";
import { picture } from "/art.js";
import { checkEvidence } from "/checks.js";
import { payRent } from "/pay.js";

const ORDINARY = "DL-ER-0430", OURS = "DL-ER-0421", RAMESH = "DL-ER-0412";
let fleet, file, busy = false;
async function call(path, body, key = fleet?.key) {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j;
}
const R = (p) => `/api/rooms/${fleet.room}${p}`, sim = (id, b) => call(R(`/packs/${id}/simulate`), b), skip = (minutes) => call(R("/clock"), { skipMinutes: Math.max(1, Math.ceil(minutes)) });
const one = async (id) => { const x = await call(R("/state")); return { now: x.now, ...x.packs.find((p) => p.id === id) }; };
const line = (ok, head, detail) => h("li", { class: ok === null ? "maybe" : ok ? "yes" : "no" }, h("b", {}, head), detail && h("span", {}, detail));
const draw = (i, id, { on, moving, sealed }) => show(`#p${i}`, picture("battery", { on, moving, sealed, label: `${id}, power ${on ? "on" : "off"}` }));

/** Runs one step. The next button appears only when the battery really did what the step says. */
const step = (id, work, next) => {
  $(id).onclick = async () => {
    if (busy) return;
    busy = true; $(id).disabled = true; $("#say").className = "say"; $("#say").textContent = "";
    try { await work(); if (next) { if ($(next).hidden) $(id).hidden = true; $(next).hidden = false; $(next).disabled = false; } }
    catch (e) { $("#say").textContent = e.message; $("#say").className = "say bad"; $(id).disabled = false; }
    finally { busy = false; }
  };
};

draw(0, ORDINARY, { on: true, moving: true, sealed: false }); draw(1, OURS, { on: true, moving: true, sealed: true });
const ramesh = (on, moving, text) => { draw(2, RAMESH, { on, moving, sealed: true }); $("#t2").textContent = text; }; ramesh(true, true, "Driving, two days late");
/** One block for each entry of the record. The blocks are linked, and a hidden entry leaves a hole. */
const chain = (n, hole = -1) => show("#chain", Array.from({ length: n }, (_, i) => h("i", { class: i === hole ? "hole" : "" }))); chain(12); $("#chain").classList.add("idle");

step("#b1", async () => {
  if (!fleet) { const r = await call("/api/rooms", {}); fleet = { room: r.room, key: r.consoleKey }; }
  await Promise.all([sim(ORDINARY, { mode: "drive" }), sim(OURS, { mode: "drive" })]); await skip(1);
  const [a, b] = await Promise.all([ORDINARY, OURS].map((id) => call(R(`/radio/${id}`), { command: "switch_off", device: "stranger's phone" })));
  draw(0, ORDINARY, { on: a.on, moving: a.on, sealed: false }); draw(1, OURS, { on: b.on, moving: b.on, sealed: true });
  $("#t0").textContent = a.on ? "Still on" : a.wasMoving ? "Obeyed. Lost power while moving" : "Obeyed. Power off"; $("#t0").className = a.on ? "ok" : "bad";
  $("#t1").textContent = b.accepted ? "Obeyed" : `Refused: “${b.result}”`; $("#t1").className = b.accepted ? "bad" : "ok";
  const path = `/attack#room=${fleet.room}`, box = h("div", { class: "qr" }), svg = await fetch(`/api/qr?path=${encodeURIComponent(path)}`).then((x) => (x.ok ? x.text() : ""));
  box.innerHTML = svg; // our own server draws the code
  show("#scan", svg && box, h("p", {}, "Scan it, or ", h("a", { href: path, target: "_blank" }, "open the attack page"), "."));
  $("#toattack").href = path; $("#toconsole").href = `/console#room=${fleet.room}&key=${fleet.key}`;
  fleet.driver = (await call(R(`/packs/${RAMESH}/driver-link`), {})).key; $("#todriver").href = `/driver#room=${fleet.room}&pack=${RAMESH}&key=${fleet.driver}`;
  $("#b6").disabled = false;
}, "#b2");

step("#b2", async () => {
  let p = await one(RAMESH);
  if (!p.agent.pauseAt && p.on) { const r = await call(R(`/packs/${RAMESH}/pause`), {}); if (!r.ok) throw new Error(`Not allowed: ${r.checks.find((c) => !c.ok).detail}`); p = await one(RAMESH); }
  const due = p.agent.pauseAt, notice = Math.floor((due - p.now) / 3600), out = [line(null, "The lender's order needs a second seal.", ` A guardian who is not the lender read the battery's own report and signed. He gets ${notice} hours' notice, in Hindi.`)];
  show("#l2", out);
  if (p.on) {
    // Land inside the battery's own daytime hours, so that it can stop after he parks.
    const day = Math.floor((due + 19800) / 86400) * 86400 - 19800, late = Math.max(1, Math.min(30, (day + 17 * 3600 - due) / 60 - 8));
    await sim(RAMESH, { mode: "drive" }); await skip((due - p.now) / 60 + late); p = await one(RAMESH);
    if (p.on) ramesh(true, true, "Driving, the stop is due"); out.push(line(p.on, p.on ? "Time is up, and he is still driving. The power stays on." : "The power went off.")); show("#l2", out);
    await sim(RAMESH, { mode: "park" }); await skip(3); p = await one(RAMESH);
    if (p.on) { await skip(18 * 60); p = await one(RAMESH); }
  }
  if (p.on) throw new Error(`The battery is still waiting: ${p.waits}.`);
  ramesh(false, false, "Parked, power off"); out.push(line(null, "He parks. Two minutes later the battery switches off.")); show("#l2", out);
}, "#b3");

step("#b3", async () => {
  await sim(RAMESH, { online: false });
  const D = R(`/driver/${RAMESH}`);
  if (!fleet.paid) {
    let o; const { razorpayKey } = await call(D, undefined, fleet.driver);
    await payRent(D, { days: 1, channel: "app", razorpayKey, pack: RAMESH, onOrder: (x) => { o = x; }, call: (path, body) => call(path, body, fleet.driver) });
    fleet.paid = o.amount; $("#l2").append(line(null, `Paid ${rupees(o.amount)} ${o.provider === "simulated" ? "by UPI (simulated)" : `in Razorpay test mode, order ${o.orderId}`}. The battery has no network, so it is still off.`));
  }
  let r; for (const t of (await one(RAMESH)).pending) r = await call(R(`/radio/${RAMESH}`), { token: t.token, device: "Ramesh's phone" });
  const p = await one(RAMESH);
  if (p.on) ramesh(true, false, "Paid, power on"); else throw new Error(`The battery is still off. Its answer: ${r?.result ?? "nothing to deliver"}.`);
  $("#l2").append(line(true, "His phone hands the sealed order to the battery. Power is back.", " The battery checked the seal by itself.")); await sim(RAMESH, { online: true });
  $("#b3").hidden = true;
}, "#b4");

const problems = (checks) => checks.filter((c) => c.ok === false);
step("#b4", async () => {
  file = JSON.stringify(await call(R(`/evidence/${RAMESH}`))); const { checks } = await checkEvidence(JSON.parse(file)), bad = problems(checks), good = checks.filter((c) => c.ok);
  show("#l3", bad.length ? bad.map((c) => line(false, `${c.what}.`, ` ${c.detail}`)) : line(true, `${good.length} checks passed.`, ` ${JSON.parse(file).audit.rows.length} entries, each locked to the one before it.`));
  $("#chain").classList.remove("idle"); chain(JSON.parse(file).audit.rows.length);
  if (bad.length) throw new Error("The record did not pass. Please tell us.");
}, "#b5");
step("#b5", async () => {
  const e = JSON.parse(file), i = e.audit.rows.findLastIndex((r) => r.entry && JSON.parse(r.entry).pack === RAMESH), hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(e.audit.rows[i].entry));
  e.audit.rows[i] = { digest: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("") };
  chain(e.audit.rows.length, i); const bad = problems((await checkEvidence(e)).checks);
  $("#l3").append(line(!!bad.length, bad.length ? "Caught." : "Not caught.", bad.length ? " An entry about this battery is missing from the file." : "")); $("#b5").hidden = true;
});
step("#b6", async () => {
  const d = await call(R("/drill"), {});
  $("#a6").textContent = `${d.machines} batteries attacked, ${d.stoppedNow} stopped.${d.planned.length ? ` ${d.planned.length} stops could be planned, only for people who really are late, and with 48 hours' notice. One button takes them back.` : ""}`; $("#a6").classList.add(d.stoppedNow ? "bad" : "ok");
});
call("/api/capabilities").then((c) => { show("#caps", [`Database: ${c.database}`, `Graph: ${c.graph}`, `Payments: ${c.payments === "simulated" ? "simulated UPI" : "Razorpay test mode"}`, `Speech: ${c.speech.join(", then ") || "the browser's voice"}`, `Advisor: ${c.advisor ? "Claude, which cannot sign" : "a fixed summary"}`].map((x) => h("li", {}, x))); if (c.payments !== "simulated") $("#upi").textContent = "the bank (Razorpay test mode)"; }).catch(() => show("#caps", h("li", {}, "The server did not answer. Reload the page to ask again.")));
