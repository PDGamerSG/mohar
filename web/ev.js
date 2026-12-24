// Five moments when somebody can cheat the person with an electric vehicle. Every answer comes from a private demo fleet,
// and every signature is checked here, in the visitor's browser.
import { h, $, show, time, rupees } from "/app.js";
import { picture } from "/art.js";
import { checkCharger, checkPassport, signed } from "/checks.js";

const ORDINARY = "DL-ER-0430", OURS = "DL-ER-0421", STOLEN = "DL-ER-0424", IN_DEBT = "DL-ER-0436", PAID_OFF = "DL-ER-0427", RAMESH = "DL-ER-0412", STATION = "Okhla swap point";
let fleet = null;
async function call(path, body, key = fleet?.key) {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j;
}
/** One private fleet for this visitor, started by the first button. */
let starting = null;
const start = () => (starting ??= call("/api/rooms", {}).then((r) => { fleet = { room: r.room, key: r.consoleKey }; $("#tofinance").href = `/finance#room=${r.room}&key=${r.consoleKey}`; return call(R(`/packs/${RAMESH}/driver-link`), {}); }).then(({ key }) => { $("#todriver").href = `/driver#room=${fleet.room}&pack=${RAMESH}&key=${key}`; }).catch((e) => { starting = null; throw e; }));
const R = (p) => `/api/rooms/${fleet.room}${p}`, link = async (id, who) => (await call(R(`/packs/${id}/${who}-link`), {})).key;
const random = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join(""), chosen = (name) => document.querySelector(`[name=${name}]:checked`).value;

const stamp = (ok, text) => h("div", {}, h("span", { class: `stamp new ${ok ? "ok" : "bad"}` }, text)), line = (ok, head, detail) => h("li", { class: ok === null ? "maybe" : ok ? "yes" : "no" }, h("b", {}, head), detail && h("span", {}, ` ${detail}`)), list = (...x) => h("ol", { class: "line" }, x), found = (checks) => list(checks.map((c) => line(c.ok, `${c.what}.`, !c.ok && c.detail)));
const button = (id, work) => { $(id).onclick = async () => {
  $(id).disabled = true; $("#say").className = "say"; $("#say").textContent = "";
  try { await start(); await work(); } catch (e) { $("#say").textContent = e.message; $("#say").className = "say bad"; } finally { $(id).disabled = false; }
}; };

// ---- charging ----
show("#p-charge", picture("ev-charger", { on: true, label: "A charging point with a car beside it" }));
const fresh = () => { $("#screen").textContent = "Ready"; show("#o-charge", h("p", { class: "soft" }, "What your phone finds appears here.")); }; $("#tricks").onchange = fresh;
button("#b-charge", async () => {
  const nonce = random(), x = await call(`/api/charger/${fleet.room}?nonce=${nonce}&trick=${chosen("trick")}`), r = await checkCharger(x, nonce), o = r.offer;
  $("#screen").textContent = x.screen ?? "Ready";
  if (!r.genuine) return show("#o-charge", stamp(false, "Do not pay"), x.sticker && h("p", {}, `The code only asks for money for “${x.sticker.asksFor}”.`), found(r.checks));
  const end = (yes) => {
    // The page does not know better than the driver's eyes, so it asks. Afterwards it says what was true.
    const right = x.screen === o.number;
    show("#o-charge", stamp(yes && right, yes && right ? "Safe to pay" : "Do not pay"), h("p", {}, !yes ? (right ? "The number was there. Look again before you walk away." : `Right. This code belongs to ${o.name}. You would have paid for somebody else's plug.`) : right ? `${rupees(o.price)} a unit, to ${o.payee}. The demo ends here and no money moves.` : `Look again: the screen shows no number. This code belongs to ${o.name}, and you would have paid for a plug that is not in front of you.`), found(r.checks));
  };
  show("#o-charge", h("p", { class: "big" }, `Does the charger's screen show ${o.number}?`), h("p", {}, `${o.name}. ${rupees(o.price)} a unit, to ${o.payee}.`), h("div", { class: "row" }, h("button", { class: "main", onclick: () => end(true) }, "Yes, the same number"), h("button", { onclick: () => end(false) }, "No")), found(r.checks));
});

// ---- driving ----
const draw = (id, pack, on, sealed) => show(id, picture("battery", { on, moving: on, sealed, label: `${pack}, power ${on ? "on" : "off"}` })); draw("#p-plain", ORDINARY, true, false); draw("#p-ours", OURS, true, true);
button("#b-drive", async () => {
  await Promise.all([ORDINARY, OURS].map((id) => call(R(`/packs/${id}/simulate`), { mode: "drive" }))); await call(R("/clock"), { skipMinutes: 1 });
  const [a, b] = await Promise.all([ORDINARY, OURS].map((id) => call(R(`/radio/${id}`), { command: "switch_off", device: "stranger's phone" })));
  draw("#p-plain", ORDINARY, a.on, false); draw("#p-ours", OURS, b.on, true);
  $("#t-plain").textContent = a.on ? "Still on" : a.wasMoving ? "Obeyed. Lost power while moving" : "Obeyed. Power off"; $("#t-plain").className = a.on ? "ok" : "bad";
  $("#t-ours").textContent = b.accepted ? "Obeyed" : `Refused: “${b.result}”`; $("#t-ours").className = b.accepted ? "bad" : "ok";
});

// ---- paying ----
button("#b-lender", async () => {
  const r = await call(R(`/packs/${OURS}/pause`), {}), no = r.checks.filter((c) => !c.ok);
  show("#o-pay", stamp(!r.ok, r.ok ? "Allowed" : "Refused"), h("p", {}, r.ok ? "The stop was planned." : "The lender asked to cut a driver who has paid. The rules said no, and the driver keeps driving."), list(no.map((c) => line(false, `${c.detail}`))));
});
const raw = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)), hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
button("#b-cash", async () => {
  const agent = await link(RAMESH, "collector"), { paper, days } = await call(R("/collector/cash"), { id: crypto.randomUUID(), pack: RAMESH, rupees: 350 }, agent), { registryKey } = await call(R("/public"));
  const q = new URLSearchParams(paper.split("#")[1]), text = new TextDecoder().decode(raw(q.get("d"))), genuine = (t) => signed(hex(registryKey), new TextEncoder().encode(`MOHAR-PAPER:${t}`), raw(q.get("s"))), p = JSON.parse(text);
  const [real, forged] = [await genuine(text), await genuine(JSON.stringify({ ...p, amount: 15000 }))];
  show("#o-pay", stamp(!forged, forged ? "Not caught" : "Forged"), h("div", { class: "slips" }, h("div", { class: `slip ${forged ? "" : "no"}` }, h("span", {}, "What the collector shows"), h("b", {}, "₹150"), h("span", {}, forged ? "The signature fits" : "The signature does not fit")), h("div", { class: "slip" }, h("span", {}, "What the driver has"), h("b", {}, rupees(p.amount)), h("span", {}, real ? `Genuine, No. ${p.no}` : "The signature does not fit"))), h("p", {}, `The driver got ${days} ${days === 1 ? "day" : "days"} at once, even if the collector keeps the cash.`), h("p", { class: "soft" }, h("a", { href: paper, target: "_blank" }, "Open the driver's receipt"), ". No receipt from the app means no payment, so ask for it before you hand over cash."));
});

// ---- parking ----
const parked = (taken) => { show("#p-park", picture("battery", { on: !taken, moving: false, sealed: !taken, label: taken ? "A parked e-rickshaw without its battery" : "A parked e-rickshaw" })); $("#p-park").classList.toggle("taken", taken); }; parked(false);
const report = async () => { const key = await link(STOLEN, "driver"); return call(R(`/driver/${STOLEN}/stolen`), { words: "The battery is gone." }, key); };
button("#b-park", async () => {
  await call(R(`/packs/${STOLEN}/simulate`), { mode: "park" }); await call(R(`/packs/${STOLEN}/tamper`), {}); const p = (await call(R("/state"))).packs.find((x) => x.id === STOLEN), c = await report();
  show("#o-park", stamp(false, "Alarm"), list(line(!!p.agent.tamperedAt, "The battery noticed that it left its vehicle.", `${p.area}, ${time(p.agent.tamperedAt)}.`), line(true, "The driver reports it in the app.", `Case ${c.no}.`)), h("p", {}, "If nobody clears the alarm, the battery cuts its own power 30 minutes later. The thief can still carry it away. Next he needs power."));
  parked(true); $("#b-park").hidden = true; $("#b-scan").hidden = false;
});
button("#b-scan", async () => {
  const s = await call(R(`/packs/${STOLEN}/scan`), { station: STATION }), key = await link(STOLEN, "driver"), { path } = await call(R(`/driver/${STOLEN}/theft-file`), undefined, key);
  show("#o-park", stamp(false, s.stolen ? "Reported stolen" : "Not recognised"), list(line(s.stolen, `${STATION} asked the battery who it is.`, "It cannot lie: it signs with a key of its own."), line(true, "The place and the time are in the driver's case now.")), h("p", { class: "soft" }, h("a", { href: path, target: "_blank" }, "Open the file for the police and the insurer"), "."));
  $("#b-scan").hidden = true; $("#b-park").hidden = false; $("#b-park").textContent = "Start again";
});

// ---- buying used ----
let settled = false; // the honest seller's battery owes one last day. It is paid here, so that the lender's control really ends
const settle = async () => { if (!settled) await call(R("/collector/cash"), { id: crypto.randomUUID(), pack: PAID_OFF, rupees: 350 }, await link(PAID_OFF, "collector")); settled = true; };
button("#b-buy", async () => {
  const how = chosen("seller"), id = { loan: IN_DEBT, stolen: STOLEN, copy: PAID_OFF, none: PAID_OFF }[how]; if (how === "stolen") await report(); if (id === PAID_OFF) await settle();
  const nonce = random(), x = await call(`/api/passport/${fleet.room}/${id}?nonce=${nonce}${how === "copy" ? "&copy=1" : ""}`), r = await checkPassport(x, nonce), p = r.record, fact = (a, b) => h("tr", {}, h("th", {}, a), h("td", {}, b));
  if (!r.genuine) return show("#o-buy", stamp(false, "This is a copy"), h("p", {}, "The label is right. The battery behind it cannot sign, so do not buy it."), found(r.checks));
  const bad = x.reportedStolen ? "Reported stolen" : p.ownedByDriver ? "" : "Not paid off";
  show("#o-buy", stamp(!bad, bad || "Genuine and paid"), h("p", {}, x.reportedStolen ? "Its user reported it stolen. Do not buy it. Tell the police, and do not confront anybody." : bad ? "A lender still has control over this battery. If the seller stops paying, it can be limited in your hands." : "No loan, no theft report. Compare its record with what the seller told you."),
    h("table", { class: "told" }, h("tbody", {}, fact("Hottest ever", `${p.maxTempC} °C`), fact("Heat alarms", p.heatAlarms), fact("Times pulled out", p.removalAlarms), fact("Lender's control", p.ownedByDriver ? "Ended" : "Still active"))), h("p", { class: "soft" }, h("a", { href: `/battery#room=${fleet.room}&pack=${id}`, target: "_blank" }, "See the whole passport"), ". The battery signed it. This demo battery is minutes old, so its record is short."));
});
