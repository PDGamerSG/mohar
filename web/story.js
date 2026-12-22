// The guided story on the home page. The drawing is an illustration; every answer shown next to it comes from a real demo fleet on the server.
import { h, $, show, guard, time, rupees } from "/app.js";
import { checkEvidence } from "/checks.js";

const NS = "http://www.w3.org/2000/svg", s = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); e.append(...kids); return e; };
const still = matchMedia("(prefers-reduced-motion: reduce)"), scene = $("#scene");
let quiet = false, busy = false, playing = 0;
/** The end of an animation. A hidden tab pauses animations, so the clock ends the wait there. */
const shown = (a) => Promise.race([a.finished, new Promise((r) => setTimeout(r, a.effect.getComputedTiming().endTime + 120))]);
const wait = (ms) => (quiet ? Promise.resolve() : new Promise((r) => setTimeout(r, still.matches ? Math.min(ms, 150) : ms)));

// ---- the demo fleet behind the story ----
let fleet = null;
async function call(path, body, key = fleet?.key) {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j;
}
let opening = null;
const open = () => (opening ??= call("/api/rooms", {}).then((r) => (fleet = { room: r.room, key: r.consoleKey })).catch((e) => { opening = null; throw e; }));
const R = (p) => `/api/rooms/${fleet.room}${p}`;
const sim = (id, b) => call(R(`/packs/${id}/simulate`), b);
const skip = (minutes) => call(R("/clock"), { skipMinutes: Math.max(1, Math.ceil(minutes)) });
const state = async () => { const x = await call(R("/state")); $("#clock").textContent = time(x.now); return x; };
const one = async (id) => { const x = await state(); return { now: x.now, ...x.packs.find((p) => p.id === id) }; };

// ---- the drawing ----
let pose = {};
function set(p) {
  pose = { ...pose, ...p };
  for (const k of ["moving", "on", "bus", "stranger", "net", "sealed", "paidphone"]) scene.classList.toggle(k, !!pose[k]);
  scene.dataset.show = pose.show ?? "street";
  $("#plate").textContent = pose.plate ?? "";
  show("#machines", ...(pose.machines ?? []).map(machine)); show("#fleet24", ...(pose.fleet ? drawFleet(pose.fleet) : [])); show("#chain", ...(pose.chain ? drawChain(pose.chain) : []));
  if (pose.clock) $("#clock").textContent = pose.clock;
}
const SPOT = { stranger: [545, 262], lender: [470, 210], top: [720, 92], guardian: [970, 210], battery: [690, 262] };
const go = async (from, to, ms = 650) => { const e = $("#slip"), a = SPOT[from], b = SPOT[to], at = ([x, y]) => `translate(${x}px, ${y}px)`; e.style.transform = at(b); if (!quiet && !still.matches) await shown(e.animate([{ transform: at(a) }, { transform: at(b) }], { duration: ms, easing: "cubic-bezier(.4,0,.2,1)" })); };
async function stamp(id) { const e = $(id); e.classList.add("on"); if (!quiet && !still.matches) await shown(e.firstElementChild.animate([{ transform: "scale(2.4)", opacity: 0 }, { transform: "scale(.92)", opacity: 1, offset: 0.7 }, { transform: "scale(1)", opacity: 1 }], { duration: 320, easing: "cubic-bezier(.3,0,.2,1)" })); await wait(180); }
function slip(text) { const e = $("#slip"); e.setAttribute("class", "on"); $("#slipt").textContent = text; for (const x of ["#s1", "#s2", "#cross"]) $(x).classList.remove("on"); }
async function land(ok) { $("#cross").classList.toggle("on", !ok); await wait(ok ? 350 : 900); $("#slip").setAttribute("class", ""); }
/** Night falls and lifts again once or twice, so a skipped day reads as time passing. */
const nights = async (n = 2) => { if (quiet || still.matches) return; await shown($(".night").animate([{ opacity: 0 }, { opacity: 0.72 }, { opacity: 0 }], { duration: 750, iterations: n })); };
function machine([x, kind, name, on, note]) {
  const art = {
    pump: [s("path", { class: "field", d: "M-120 0q30-26 60 0 30-26 60 0 30-26 60 0 30-26 60 0v14h-240z" }), s("path", { class: "panel2", d: "M-104-70l70-34 22 40-70 34z" }), s("path", { class: "ln", d: "M-58-44v44" }), s("path", { class: "metal", d: "M14 0v-66h34v-14h40v18H62V0z" }), s("path", { class: "water", d: "M84-62q16 6 16 60" })],
    meter: [s("path", { class: "wall", d: "M-86 0v-96L0-150l86 54V0z" }), s("rect", { class: "case", x: -36, y: -92, width: 72, height: 76, rx: 6 }), s("rect", { class: "lcd", x: -26, y: -82, width: 52, height: 24 }), s("circle", { class: "dial", cx: 0, cy: -36, r: 11 })],
    care: [s("path", { class: "bed", d: "M-110 0v-86h10v44H60v42H50v-22h-150V0z" }), s("path", { class: "sheet", d: "M-62-42q8-24 40-22l82 6v16z" }), s("circle", { class: "skin", cx: -78, cy: -56, r: 13 }), s("rect", { class: "case", x: 74, y: -78, width: 40, height: 78, rx: 6 }), s("path", { class: "tube", d: "M74-60Q20-120-70-58" }), s("circle", { class: "dial", cx: 94, cy: -56, r: 9 })],
  }[kind];
  return s("g", { class: `mach ${kind} ${on ? "on" : ""}`, transform: `translate(${x} 330)` }, s("g", {}, ...art), s("text", { y: 32, class: "mname" }, name), s("text", { y: 54, class: "mnote" }, note));
}
const drawFleet = ({ hit, planned }) => Array.from({ length: 24 }, (_, i) => { const g = s("g", { transform: `translate(${412 + (i % 8) * 88} ${132 + Math.floor(i / 8) * 88})`, class: `small ${hit ? "hit" : ""} ${hit && i < planned ? "plan" : ""}`, style: `--i:${i}` }, s("use", { href: "#rick", transform: "scale(.3)" }), s("g", { class: "mark", transform: "translate(0 -58)" }, s("circle", { r: 14 }), s("path", { d: i < planned ? "M0-8V0H6" : "M-6-6L6 6M6-6L-6 6" }))); return g; });
const drawChain = ({ n, broken }) => Array.from({ length: n }, (_, i) => s("g", { transform: `translate(${720 + (i - (n - 1) / 2) * 62} 92)`, class: broken && i >= n - 3 ? "link gone" : "link" }, i ? s("path", { d: "M-40 0h18" }) : "", s("rect", { x: -22, y: -28, width: 44, height: 56, rx: 2 }), s("path", { d: broken && i === n - 3 ? "M-10-8L10 12M10-8L-10 12" : "M-13-14h26M-13-4h26M-13 6h16" })));

// ---- answers ----
const answer = (head, ...kids) => { const box = [h("h3", {}, head), ...kids.flat().filter(Boolean)]; show("#answer", ...box); steps[at].out = box; };
const row = (ok, rule, detail) => h("li", { class: ok === null ? "maybe" : ok ? "yes" : "no" }, h("b", {}, rule), detail && h("span", {}, ` ${detail}`));
const list = (checks) => h("ul", { class: "checks" }, checks.map((c) => row(c.ok, c.rule.replace(/^Guardian: /, ""), c.detail)));
const refusal = (r) => { if (!r.ok) throw new Error(`Not allowed: ${r.checks.find((c) => !c.ok).detail}`); return r; };
const HIM = "DL-ER-0421", ME = "DL-ER-0412", RAMESH = "Ramesh, DL-ER-0412";

const steps = [
  {
    name: "July 2026", title: "July 2026: any phone could stop a battery", start: { show: "street", plate: "An ordinary battery, DL-ER-0430", moving: true, on: true, stranger: true, net: true },
    text: "This e-rickshaw has an ordinary battery with Bluetooth and no password. A stranger stands nearby with a free app. The passenger is still on board.",
    acts: [["Switch it off, like the stranger did", async () => {
      await sim("DL-ER-0430", { mode: "drive" }); await skip(1);
      slip("SWITCH OFF"); await go("stranger", "battery"); await land(true);
      const r = await call(R("/radio/DL-ER-0430"), { command: "switch_off", device: "stranger's phone" });
      set({ moving: false, on: r.on, bus: true });
      answer("The battery obeyed", h("p", {}, r.wasMoving ? "The vehicle lost power while moving, with a bus behind it." : "The vehicle lost power."), h("p", { class: "soft" }, "No seal, no name, no notice. This is what the packs in the news did."));
    }]],
  },
  {
    name: "Same attack", title: "Now the same attack on a battery with Mohar", start: { show: "street", plate: "Gurpreet, DL-ER-0421", moving: true, on: true, stranger: true, sealed: true, bus: false, net: true },
    text: "Gurpreet drives with our battery. It wants a seal on every order: a digital signature made with a key that only the right sender has.",
    acts: [["Send the same switch-off", async () => {
      slip("SWITCH OFF"); await go("stranger", "battery"); const r = await call(R(`/radio/${HIM}`), { command: "switch_off", device: "stranger's phone" }); await land(r.accepted);
      answer("The battery refused", h("p", {}, `Its answer: “${r.result}”. Power ${r.on ? "stayed on" : "is off"}.`));
    }], ["Send a forged seal", async () => {
      const b = crypto.getRandomValues(new Uint8Array(168)); b.fill(0, 4, 24); b.set(new TextEncoder().encode("MHR1")); b.set(new TextEncoder().encode(HIM), 4); b[20] = 1; b[21] = 2;
      slip("STOP"); await stamp("#s1"); await go("stranger", "battery"); const r = await call(R(`/radio/${HIM}`), { token: btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, ""), device: "stranger's phone" }); await land(r.accepted);
      const link = `/attack#room=${fleet.room}`, qr = await fetch(`/api/qr?path=${encodeURIComponent(link)}`).then((x) => (x.ok ? x.text() : "")), box = h("div", { class: "qr" }); box.innerHTML = qr;
      answer("Refused again", h("p", {}, `Its answer: “${r.result}”. Power ${r.on ? "stayed on" : "is off"}.`), h("div", { class: "scan" }, box, h("p", {}, "Try it from your own phone. Scan this, or ", h("a", { href: link, target: "_blank" }, "open the attack page"), ".")));
    }]],
  },
  {
    name: "A fair stop", title: "The lender may ask, but cannot stop it alone", start: { show: "street", plate: RAMESH, moving: true, on: true, sealed: true, stranger: false, net: true },
    text: "Ramesh is two days late with rent. The lender asks for a stop. Our rules check it first, then an independent guardian reads the battery's own report and signs too. Two seals, or nothing.",
    acts: [["Ask for a stop", async () => {
      slip("STOP"); await go("lender", "top"); const r = refusal(await call(R(`/packs/${ME}/pause`), {}));
      await stamp("#s1"); await go("top", "guardian"); await stamp("#s2"); await go("guardian", "battery"); await land(true);
      const p = await one(ME), mine = r.checks.filter((c) => !c.rule.startsWith("Guardian: ")), theirs = r.checks.filter((c) => c.rule.startsWith("Guardian: "));
      answer("Sealed twice, and planned", h("p", {}, "The battery will not stop before ", h("b", {}, time(p.agent.pauseAt)), ". Ramesh gets warnings in Hindi 48, 24 and 2 hours before."),
        h("details", {}, h("summary", {}, `Our rules: ${mine.length} checks passed`), list(mine)), h("details", {}, h("summary", {}, `The guardian: ${theirs.length} checks passed`), list(theirs)));
    }]],
  },
  {
    name: "Never moving", title: "The time has come, but he is still driving", need: 2, start: { show: "street", plate: RAMESH, moving: true, on: true, sealed: true, net: true },
    text: "Two days pass and Ramesh has not paid. The battery now has a valid order to stop. It also has a motion sensor.",
    acts: [["Skip to the stop time", async () => {
      const p = await one(ME), due = p.agent.pauseAt, day = Math.floor((due + 19800) / 86400) * 86400 - 19800, late = Math.max(1, Math.min(30, (day + 17 * 3600 - due) / 60 - 8));
      await Promise.all([nights(2), skip((due - p.now) / 60 + late)]);
      const q = await one(ME); set({ moving: q.on, on: q.on });
      answer(q.on ? "The power stays on" : "The power went off", h("p", {}, q.on ? `The stop is due, but the battery is waiting: ${q.waits || "the vehicle is moving"}.` : "The vehicle was already parked."));
    }], ["Park the vehicle", async () => {
      await sim(ME, { mode: "park" }); set({ moving: false }); await skip(3); let p = await one(ME), overnight = false;
      if (p.on) { overnight = true; await Promise.all([nights(1), skip(18 * 60)]); p = await one(ME); }
      set({ on: p.on });
      answer(p.on ? "The power is still on" : "Now it stops", h("p", {}, p.on ? `It is waiting: ${p.waits}.` : overnight ? "It was after 5 pm, so the battery waited until help is near again, at 10 am." : "Two minutes parked with the key off, in daylight. Only then did the battery switch off."), h("p", { class: "soft" }, "Standing in traffic with the key on does not count as parked for the first 30 minutes."));
    }]],
  },
  {
    name: "Pay offline", title: "He pays, but the battery has no network", need: 3, start: { show: "street", plate: RAMESH, moving: false, on: false, sealed: true, net: true },
    text: "Ramesh pays one day's rent on UPI. His battery is in a basement with no signal, so his own phone carries the sealed order to it. A nine-digit code on a keypad works too.",
    acts: [["Cut the network and pay on UPI", async () => {
      await sim(ME, { online: false }); set({ net: false });
      const key = (fleet.driver ??= (await call(R(`/packs/${ME}/driver-link`), {})).key), D = R(`/driver/${ME}`), o = await call(`${D}/order`, { days: 1, channel: "app" }, key);
      if (!o.orderId?.startsWith("sim_")) throw new Error("This server uses Razorpay test mode. Pay on the driver page instead.");
      const sent = await call(`${D}/simulate-upi`, { orderId: o.orderId }, key), r = await call(`${D}/confirm`, { orderId: o.orderId, ...sent }, key); set({ paidphone: true });
      const p = await one(ME);
      answer(`Paid ${rupees(p.loan.dailyRent)}, still off`, h("p", { lang: "hi", class: "hindi" }, r.receipt), h("p", {}, `The payment is safe. His phone now holds ${p.pending.length} sealed order for the battery.`), h("p", { class: "soft" }, "UPI is simulated here. No money moves."));
    }], ["Hold the phone near the battery", async () => {
      slip("ADD 1 DAY"); await stamp("#s1"); await go("stranger", "battery", 900);
      let r; for (const t of (await one(ME)).pending) r = await call(R(`/radio/${ME}`), { token: t.token, device: "Ramesh's phone" });
      await land(r?.accepted); const p = await one(ME); await sim(ME, { online: true, mode: "drive" }); set({ on: p.on, moving: p.on, paidphone: false });
      answer(p.on ? "The power is back" : "The battery is still off", h("p", {}, `The battery checked the seal by itself, with no network. Its answer: “${r?.result ?? "nothing to deliver"}”.`));
    }]],
  },
  {
    name: "Proof", title: "Anyone can check what happened", start: { show: "chain", plate: RAMESH, moving: true, on: true, sealed: true, net: true, chain: { n: 9 } },
    text: "Every step so far is in a log where each entry is locked to the one before it. The driver, a court or a journalist can check the file in a browser. Nothing is uploaded.",
    acts: [["Check Ramesh's file", async () => {
      fleet.file = JSON.stringify(await call(R(`/evidence/${ME}`))); const { checks } = await checkEvidence(JSON.parse(fleet.file)), good = checks.filter((c) => c.ok).length, bad = checks.filter((c) => c.ok === false);
      answer(bad.length ? `${bad.length} problem found` : `${good} checks passed`, h("p", {}, "Your browser just did this, not our server."), h("details", {}, h("summary", {}, "See every check"), h("ul", { class: "checks" }, checks.map((c) => row(c.ok, c.what + ".", c.detail)))));
    }], ["Hide one entry, as a dishonest lender might", async () => {
      fleet.file ??= JSON.stringify(await call(R(`/evidence/${ME}`)));
      const e = JSON.parse(fleet.file), i = e.audit.rows.findLastIndex((r) => r.entry && JSON.parse(r.entry).pack === ME), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(e.audit.rows[i].entry));
      e.audit.rows[i] = { digest: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") };
      const bad = (await checkEvidence(e)).checks.filter((c) => c.ok === false); set({ chain: { n: 9, broken: bad.length > 0 } });
      answer(bad.length ? "Caught" : "Not caught", list(bad.map((c) => ({ ok: false, rule: `${c.what}.`, detail: c.detail }))));
    }]],
  },
  {
    name: "Other machines", title: "The same code, in machines that must not stop at a bad moment", start: { show: "machines", net: true, sealed: true, machines: [[480, "pump", "Water pump", true, "watering a field"], [720, "meter", "Power meter", true, "a family at home"], [960, "care", "Oxygen machine", true, "someone breathes with it"]] },
    text: "Water pumps and power meters can be switched off from far away too, and the wrong moment can ruin a field or a day. An oxygen machine must never stop. All three users here are late with money. Send all three the same stop.",
    acts: [["Send the same stop to all three", async () => {
      await sim("PUMP-0101", { mode: "drive" }); const out = [];
      for (const id of ["PUMP-0101", "METER-0201", "OXY-0301"]) out.push(await call(R(`/packs/${id}/pause`), {}));
      const say = (r) => (r.ok ? "stop planned" : "refused"), m = pose.machines.map((x, i) => [...x.slice(0, 4), say(out[i])]); set({ machines: m });
      answer(`${out.filter((r) => r.ok).length} planned, ${out.filter((r) => !r.ok).length} refused`, h("ul", { class: "checks" }, ["Water pump", "Power meter", "Oxygen machine"].map((n, i) => row(!out[i].ok || null, `${n}.`, out[i].ok ? "Sealed twice, with at least 48 hours' notice." : out[i].checks.find((c) => !c.ok).detail))));
    }], ["Skip to the stop time", async () => {
      let x = await state(); const get = (id) => x.packs.find((p) => p.id === id), late = Math.max(...["PUMP-0101", "METER-0201"].map((id) => get(id).agent.pauseAt)) || x.now;
      await Promise.all([nights(2), skip(Math.max(1, (late - x.now) / 60 + 12))]); x = await state();
      const [pump, meter, oxy] = ["PUMP-0101", "METER-0201", "OXY-0301"].map(get);
      set({ machines: [[480, "pump", "Water pump", pump.on, pump.on ? "waits for the field" : "stopped"], [720, "meter", "Power meter", meter.on, meter.on ? "still on" : "off, in office hours"], [960, "care", "Oxygen machine", oxy.on, oxy.on ? "never stops" : "off"]] });
      answer("Each one behaved differently", h("ul", { class: "checks" }, row(pump.on, "Water pump.", pump.on ? `Still on. It waits because ${pump.waits}.` : "It stopped, because no watering turn was running."), row(null, "Power meter.", meter.on ? `Still on. ${meter.waits}` : "Off, but only between 10 am and 2 pm, and never on a Sunday."), row(oxy.on, "Oxygen machine.", "Its code accepts no stop at all.")));
    }]],
  },
  {
    name: "Stolen keys", title: "A thief steals the lender's own keys", start: { show: "fleet", net: true, sealed: true, fleet: { hit: false, planned: 0 } },
    text: "Most systems end here: a genuine key opens everything. We give the thief every key the lender has and let them attack the whole fleet at once.",
    acts: [["Let the thief attack", async () => {
      const d = await call(R("/drill"), {}); set({ fleet: { hit: true, planned: d.planned.length } }); await wait(1500);
      answer(`${d.machines} machines attacked, ${d.stoppedNow} stopped`, h("ul", { class: "checks" }, row(true, "With the lender's key alone:", `${Object.values(d.alone).reduce((a, b) => a + b, 0)} refused. The second seal was missing.`), row(d.planned.length ? null : true, "Asking the guardian to sign too:", d.planned.length ? `${d.planned.length} stops could be planned. Each is for someone who really is late, and starts after at least 48 hours.` : "none got through.")));
      fleet.planned = d.planned.length;
    }], ["Press the emergency brake", async () => {
      const f = await call(R("/freeze"), { on: true, why: "Stolen keys" }); set({ fleet: { hit: true, planned: 0 } });
      answer(`${f.lifted} planned stops taken back`, h("p", {}, `Nobody was stopped.${f.lifted > (fleet.planned ?? 0) ? ` ${f.lifted - fleet.planned} of these came from the lender earlier; the brake takes back all.` : ""} The lender now replaces the stolen key, which also needs two signatures.`), h("div", { class: "row" }, h("a", { class: "button", href: "#built", onclick: () => leave() }, "See everything we built"), h("a", { class: "button", href: `/console#room=${fleet.room}&key=${fleet.key}`, target: "_blank" }, "Open this fleet as the lender")));
    }]],
  },
];

// ---- moving through the story ----
let at = 0;
const fresh = () => { for (const x of steps) Object.assign(x, { done: 0, end: null, out: null }); };
function draw(focus) {
  const x = steps[at];
  show("#steps", steps.map((y, i) => h("li", { class: `${y.done >= y.acts.length ? "done" : ""} ${i === at ? "now" : ""}` }, h("button", { onclick: () => enter(i, true), "aria-current": i === at ? "step" : null }, y.name))));
  $("#title").textContent = x.title; $("#text").textContent = x.text; $("#say").textContent = "";
  const next = at + 1 < steps.length && h("button", { class: x.done >= x.acts.length ? "main" : "", id: "next", onclick: () => enter(at + 1, true) }, x.done >= x.acts.length ? `Next: ${steps[at + 1].name}` : "Skip this step");
  show("#acts", x.acts.map(([label], i) => h("button", { class: i === x.done ? "main" : "", disabled: i !== x.done, onclick: () => { halt(); run(); } }, label)), next);
  show("#answer", ...(x.out ?? [h("p", { class: "soft" }, "The battery's answer appears here.")]));
  scene.classList.add("settled");
  set({ bus: false, stranger: false, paidphone: false, chain: null, machines: null, fleet: null, ...(x.end ?? x.start) });
  if (focus) $("#title").focus({ preventScroll: true });
}
function enter(i, byHand) { if (busy) return; if (byHand) halt(); at = i; draw(byHand); }
async function run() {
  const x = steps[at], me = at; if (busy || x.done >= x.acts.length) return;
  busy = true; scene.classList.remove("settled"); for (const b of document.querySelectorAll("#acts button, #steps button")) b.disabled = true;
  $("#say").className = "say"; $("#say").textContent = fleet ? "" : "Starting a private demo fleet…";
  try {
    await open(); $("#say").textContent = "";
    // A later step may need an earlier one, for example nobody can pay before the battery has stopped. Catch up without the show.
    const missing = []; for (let i = x.need; i !== undefined; i = steps[i].need) if (steps[i].done < steps[i].acts.length) missing.unshift(i);
    if (missing.length && !x.done) { quiet = true; $("#say").textContent = "Catching up on the steps you skipped…"; for (const i of missing) { at = i; for (; steps[i].done < steps[i].acts.length; steps[i].done++) await steps[i].acts[steps[i].done][1](); steps[i].end = { ...pose }; } at = me; quiet = false; draw(); scene.classList.remove("settled"); for (const b of document.querySelectorAll("#acts button, #steps button")) b.disabled = true; }
    await x.acts[x.done][1](); x.done++; x.end = { ...pose };
    busy = false; draw(); ($("#acts button.main") ?? $("#title")).focus({ preventScroll: true });
    if (innerWidth <= 760) $("#answer").scrollIntoView({ block: "nearest", behavior: still.matches ? "auto" : "smooth" });
    return true;
  } catch (e) { quiet = false; at = me; busy = false; $("#slip").setAttribute("class", ""); draw(); $("#say").textContent = e.message; $("#say").className = "say bad"; halt(); return false; }
}

// ---- play it like a film; any press takes over ----
const halt = () => { playing++; $("#play").textContent = "Play the whole story"; $("#play").setAttribute("aria-pressed", "false"); };
const leave = () => halt();
$("#play").onclick = async () => {
  if ($("#play").getAttribute("aria-pressed") === "true") return halt();
  const mine = ++playing; $("#play").textContent = "Stop"; $("#play").setAttribute("aria-pressed", "true"); scrollTo({ top: 0 });
  const read = (e) => new Promise((r) => setTimeout(r, Math.min(9000, 1200 + e.innerText.split(/\s+/).length * 190)));
  if (steps.every((x) => x.done >= x.acts.length)) { fresh(); fleet = opening = null; at = 0; }
  for (enter(at); ; enter(at + 1)) {
    await read($(".words")); if (mine !== playing) return;
    while (steps[at].done < steps[at].acts.length) { if (!(await run()) || mine !== playing) return; await read($("#answer")); if (mine !== playing) return; }
    if (at + 1 >= steps.length) return halt();
  }
};
addEventListener("keydown", (e) => { if (e.target.closest?.("input, select, textarea, details") || e.altKey || e.metaKey || e.ctrlKey || scrollY > 400) return; if (e.key === "ArrowRight" && at + 1 < steps.length) enter(at + 1, true); if (e.key === "ArrowLeft" && at) enter(at - 1, true); });

// ---- everything we built, in the order an order travels ----
const visit = (path, id) => async () => { const tab = window.open("about:blank", "_blank"); try { await open(); const f = `room=${fleet.room}`; tab.location.href = path === "/console" ? `/console#${f}&key=${fleet.key}` : path === "/driver" ? `/driver#${f}&pack=${id}&key=${(await call(R(`/packs/${id}/driver-link`), {})).key}` : `${path}#${f}${id ? `&pack=${id}` : ""}`; } catch (e) { tab?.close(); $("#say").textContent = e.message; } };
const PLACES = [
  ["At the lender", ["/console", null, "Open the lender console"], [["Rules decide, not AI", "Rent must be 2 days late. On a loan, 30 days for a speed limit and 60 for a stop."], ["A daily limit and a brake", "At most three machines, or a tenth of the fleet, in 24 hours. One button takes every planned stop back."], ["Careful updates", "New battery software goes to one battery, then four, then the rest. A bad version undoes itself."], ["Privacy", "The lender sees a place to about 1 km, unless someone pulls the battery out."]]],
  ["At the guardian", [2, "Watch it sign"], [["The second key", "It signs only when the machine's own signed report shows that the user is late."], ["Protection", "A dispute, a promise to pay or a sick person at home blocks new stops."], ["If the company disappears", "It frees every machine for good. Silence alone never stops one."]]],
  ["In the battery", [3, "Watch it wait"], [["Checks every order itself", "Both seals, the battery's number, the expiry date, and that the order was not used before."], ["Refuses unfair stops", "Not while moving, not without 48 hours' notice, not inside time already paid for."], ["Works without a network", "Sealed orders by phone, nine-digit codes, and a free four-hour emergency unlock every 30 days."], ["Heat alarm", "At 60 °C it warns the driver and refuses to charge."]]],
  ["With the driver", ["/driver", ME, "Open the driver page"], [["Speaks Hindi", "It reads warnings aloud and explains why the battery is off. Nine more languages are machine translated."], ["“I will pay the day after tomorrow”", "Claude turns the driver's words into a date and an amount. The driver confirms, and the rules decide."], ["Money back", "₹250 for each hour the power came back late or a stop was wrong."]]],
  ["For anyone who doubts us", ["/attack", null, "Open the attack page"], [["Evidence file", "Shows changed, missing or hidden entries, and orders the lender did not mention."], ["Machine passport", "Tells a buyer whether a used battery is genuine. A copied label fails."], ["Our own attack test", "15 kinds of attack, 30,000 orders sent, none got through. We wrote this test ourselves. It is not a certificate."]]],
  ["Not finished yet", null, [["A real circuit board", "The battery code has run on computers, not yet on an ESP32 board."], ["A real UPI payment and phone call", "Both are simulated on this site."], ["An outside guardian", "Here it has its own key but runs on our server. It must be somebody the lender does not pay."]]],
];
show("#map", PLACES.map(([name, link, items]) => h("section", { class: link ? "" : "later" }, h("div", {}, h("h3", {}, name), link && h("button", { onclick: typeof link[0] === "number" ? () => { enter(link[0], true); scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" }); } : visit(link[0], link[1]) }, link.at(-1))), h("dl", {}, items.flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b)])))));

// ---- tests ----
$("#start").onclick = guard("#ssay", async () => { $("#ssay").textContent = "Starting…"; const r = await call("/api/rooms", {}); location.href = `/console#room=${r.room}&key=${r.consoleKey}`; });
$("#test").onclick = guard("#tsay", async () => {
  $("#tsay").textContent = "Running…"; const r = await call("/api/selftest");
  $("#tsay").textContent = r.passed ? "Passed" : "Failed"; $("#tsay").className = `say ${r.passed ? "ok" : "bad"}`;
  show("#result", h("table", {}, h("thead", {}, h("tr", {}, ...["Area", "Attack", "Sent", "Got through", "Last answer"].map((x) => h("th", {}, x)))), h("tbody", {}, ...r.rows.map((x) => h("tr", {}, h("td", {}, x.area), h("td", {}, x.attack), h("td", {}, x.sent), h("td", { class: x.accepted ? "bad" : "ok" }, x.accepted), h("td", {}, x.example))))),
    h("p", {}, `One-hour ride with a stop already due: ${r.motion.cutWhileMoving ? "power was cut while moving" : "power stayed on"}. Power went off ${r.motion.cutAfterParkedSeconds} seconds after parking.`), h("p", { class: "soft" }, `${r.note} Not tested: ${r.notTested.join(" ")}`));
});
fresh(); draw();
const c = await call("/api/capabilities"), li = (a, b) => h("li", {}, h("b", {}, a + ": "), b);
show("#caps", h("ul", {}, li("Real code", "battery agent, seals, rules engine, audit log, offline codes"), li("Database", c.database), li("Graph", c.graph), li("Payments", c.payments === "simulated" ? "simulated UPI" : "Razorpay test mode"), li("Speech", c.speech.join(", then ") || "browser voice"), li("Advisor", c.advisor ? "Claude, read-only" : "fixed summary"), li("Separate devices", c.mqtt ? `MQTT, ${c.mqtt.connected ? "connected" : "not connected"}` : "off"), li("Simulated", c.simulated.join(", "))));
