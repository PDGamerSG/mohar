import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { h } from "./h.js";
import { checkCharger, checkEvidence } from "../checks.js";
import { createNote, imprint } from "./scene.js";
import { address, call, driverKey, GONE, HIM, ME, one, open, PLAIN, R, room, rupees, sim, skip, time } from "./fleet.js";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)], still = matchMedia("(prefers-reduced-motion: reduce)").matches;
await Promise.all([document.fonts.load('100px "Rozha One"', "मोहर"), document.fonts.load('100px "Rozha One"', "Stop"), document.fonts.load("500 40px Anek", "Battery")]).catch(() => {});
// Without WebGL the words and the buttons still work; only the picture is missing.
let note; try { note = createNote($("#note"), { still }); } catch { const quiet = async () => {}; note = new Proxy({ live: {}, at: 0 }, { get: (o, k) => (k in o ? o[k] : quiet) }); }

// ---- scrolling through the note ----
const views = $$("[data-view]"), rest = $("#rest"), lenis = still ? null : new Lenis({ lerp: 0.11, anchors: true });
if (lenis) { lenis.on("scroll", ScrollTrigger.update); gsap.ticker.lagSmoothing(0); }
let here = -1;
function place() {
  const y = scrollY, tops = views.map((v) => v.offsetTop), vh = innerHeight; let i = 0; while (i + 1 < tops.length && y >= tops[i + 1]) i++;
  // Each chapter holds still for its first part. The move to the next one happens while the next words come up.
  const span = (tops[i + 1] ?? tops[i] + 1) - tops[i], t = Math.min(1, Math.max(0, (y - tops[i] - (span - vh * 1.15)) / (vh * 1.0))), e = t * t * (3 - 2 * t), p = Math.min(views.length - 1, i + e);
  $("header").classList.toggle("away", y > rest.offsetTop + 40); note.goTo(p); const now = Math.round(p); if (now !== here) { here = now; enter(views[now].dataset.view); }
  for (const [k, v] of views.entries()) { const s = $(".text", v); if (!s) continue; const out = k === i ? Math.min(1, Math.max(0, (y - tops[k] - (span - vh * 1.12)) / (vh * 0.4))) : 0; s.style.opacity = 1 - out; const f = $(".fluor", v); if (f) f.style.opacity = (1 - out) * (k === i ? 1 : Math.max(0, 1 - (tops[k] - y) / (vh * 0.5))); }
}
const go = (i) => { const t = views[Math.max(0, Math.min(views.length - 1, i))]; lenis ? lenis.scrollTo(t, { duration: 1.5 }) : t.scrollIntoView(); };
addEventListener("keydown", (e) => { if (e.altKey || e.metaKey || e.ctrlKey || e.target.closest?.("input, select, textarea, details, .scan")) return; if (e.key === "ArrowRight") go(here + 1); if (e.key === "ArrowLeft") go(here - 1); });

let last = 0;
gsap.ticker.add((t) => { lenis?.raf(t * 1000); const dt = Math.min(0.1, t - last); last = t; if (scrollY < rest.offsetTop) note.frame(t, dt); document.body.classList.toggle("night", note.live.night > 0.5); });
addEventListener("resize", () => { note.size(); place(); });
const fluor = $(".fluor"); fluor.classList.add("lamp");
function lamp(x, y) { note.pointer(x / innerWidth, y / innerHeight); const r = fluor.getBoundingClientRect(); fluor.style.setProperty("--x", `${x - r.left}px`); fluor.style.setProperty("--y", `${y - r.top}px`); }
addEventListener("pointermove", (e) => lamp(e.clientX, e.clientY), { passive: true }); addEventListener("touchmove", (e) => lamp(e.touches[0].clientX, e.touches[0].clientY), { passive: true });

// ---- what each chapter shows when you come back to it ----
const pose = { hero: { power: true, moving: true }, charge: { power: true, moving: false }, attack: { power: true, moving: true }, seal: { power: true, moving: true }, wait: { power: true, moving: true }, pay: { power: false, moving: false }, swap: { power: true, moving: false, night: 1 }, proof: { power: true, moving: true }, sheet: { power: true, moving: true }, end: { power: true, moving: true } };
let chapter = "hero", busy = false;
function enter(name) { chapter = name; $("header").classList.toggle("light", name === "proof"); if (!busy) { note.pose(pose[name]); note.ride(name === "attack" && !done.has("sealed")); } if (name === "proof") lamp(innerWidth * 0.68, innerHeight * 0.45); }
const print = (id, head, tone, ...kids) => $(`#${id} .out`).replaceChildren(h("h3", { class: tone }, head), ...kids.flat().filter(Boolean));
const list = (checks) => h("ul", { class: "checks" }, checks.map((c) => h("li", {}, h("b", {}, c.rule.replace(/^Guardian: /, "")), ` ${c.detail}`)));

// ---- the story's actions. A later one may need an earlier one, so it runs that first without the show. ----
const done = new Set(); let quiet = false;
const show = (f) => (quiet ? undefined : f());
const need = async (...names) => { for (const n of names) if (!done.has(n)) { const was = quiet; quiet = true; try { await acts[n].run(); done.add(n); } finally { quiet = was; } } };
/** A fresh number goes to the charger each time, so an old answer cannot be played back. The check runs in this browser. */
const scan = async (trick) => { const nonce = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join(""), x = await call(`/api/charger/${room()}?nonce=${nonce}&trick=${trick}`); return { x, r: await checkCharger(x, nonce) }; };
const acts = {
  scan: { at: "charge", async run() {
    note.peel(false); note.screen("Ready"); const { x, r } = await scan("sticker"); if (r.genuine) throw new Error("The sticker passed as genuine. Please tell us."); note.peel(true);
    print("charge", "Do not pay", "no", h("p", {}, `This code only asks for money for “${x.sticker.asksFor}”.`), h("p", {}, "Nothing behind it can prove who it is."));
  } },
  under: { at: "charge", async run() {
    const { x, r } = await scan("none"); if (!r.genuine || r.offer.number !== x.screen) throw new Error("The charger could not prove itself."); note.peel(true); note.screen(x.screen);
    print("charge", "This one is real", "yes", h("p", {}, `Your phone says ${r.offer.number}, and so does the charger's screen.`), h("p", {}, `The charger signed its price: ${rupees(r.offer.price)} a unit, to ${r.offer.payee}.`));
  } },
  ordinary: { at: "attack", async run() {
    await note.ride(true); await sim(PLAIN, { mode: "drive" }); await skip(1); note.pose({ power: true, moving: true }); await note.slip("Switch off", null, true);
    const r = await call(R(`/radio/${PLAIN}`), { command: "switch_off", device: "stranger's phone" }); if (!r.on) await note.cut(); pose.attack = { power: r.on, moving: r.on };
    print("attack", "It obeyed you", "no", h("p", {}, r.wasMoving ? "The power went off while it was moving, with a passenger on board." : "The power went off."), h("p", {}, "Nobody asked who you are. This is what the batteries in the news did."));
  } },
  sealed: { at: "attack", async run() {
    note.pose({ power: true, moving: true }); pose.attack = { power: true, moving: true }; await note.ride(false); const [r] = await Promise.all([call(R(`/radio/${HIM}`), { command: "switch_off", device: "stranger's phone" }), new Promise((x) => setTimeout(x, still ? 0 : 450))]); await note.slip("Switch off", null, r.accepted);
    const link = await address("attack"), qr = await fetch(`/api/qr?path=${encodeURIComponent(link)}`).then((x) => (x.ok ? x.text() : "")).catch(() => ""), box = h("div"); box.innerHTML = qr;
    print("attack", r.on ? "It refused you" : "It stopped", r.on ? "yes" : "no", h("p", {}, `The battery answered “${r.result}” and kept driving.`), h("div", { class: "scan" }, box, h("p", {}, "Try harder from your own phone, or ", h("a", { href: link, target: "_blank" }, "open the attack page"), ".")));
  } },
  press: { at: "seal", async run() {
    const asked = call(R(`/packs/${ME}/pause`), {}); if (!quiet) await note.stamp(0); const r = await asked; if (!r.ok) throw new Error(`The rules refused this order: ${r.checks.find((c) => !c.ok).detail}`);
    await show(() => note.stamp(1)); const p = await one(ME); note.order({ when: `Not before ${time(p.agent.pauseAt)}`, sealed: true });
    // The rosette behind the order is drawn from this order's own seal, so no two visitors see the same one.
    const rows = (await call(R(`/evidence/${ME}`))).audit.rows, token = rows.map((x) => x.entry && JSON.parse(x.entry).data?.token).filter(Boolean).at(-1); if (token) note.seed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
    const mine = r.checks.filter((c) => !c.rule.startsWith("Guardian: ")), theirs = r.checks.filter((c) => c.rule.startsWith("Guardian: "));
    print("seal", "Sealed twice", "yes", h("p", {}, `The battery will not stop before ${time(p.agent.pauseAt)}. Ramesh is warned in Hindi first.`), h("details", {}, h("summary", {}, `See all ${mine.length + theirs.length} checks`), list([...mine, ...theirs])), token && h("p", {}, "The rosette behind the order is drawn from its seal. Yours is the only one like it."));
  } },
  jump: { at: "wait", async run() {
    await need("press"); await sim(ME, { mode: "drive" }); const p = await one(ME), due = p.agent.pauseAt, day = Math.floor((due + 19800) / 86400) * 86400 - 19800, late = Math.max(1, Math.min(30, (day + 17 * 3600 - due) / 60 - 8));
    await Promise.all([show(() => note.nights(2)), skip((due - p.now) / 60 + late)]); const q = await one(ME); pose.wait = { power: q.on, moving: q.on }; if (!quiet) note.pose(pose.wait);
    print("wait", q.on ? "The power stays on" : "The power went off", q.on ? "yes" : "no", h("p", {}, q.on ? `It is ${time(q.now)}. The stop is due, and the battery waits: ${q.waits || "the vehicle is moving"}.` : "The vehicle was already parked."));
  } },
  park: { at: "wait", async run() {
    await need("jump"); await show(() => note.brake()); await sim(ME, { mode: "park" }); await skip(3); let p = await one(ME), slept = false; if (p.on) { slept = true; await Promise.all([show(() => note.nights(1)), skip(18 * 60)]); p = await one(ME); }
    if (!p.on) await show(() => note.cut()); pose.wait = pose.pay = { power: p.on, moving: false };
    print("wait", p.on ? "The power is still on" : "Now it stops", "", h("p", {}, p.on ? `It is waiting: ${p.waits}.` : slept ? "It was after 5 pm, so the battery waited until 10 am, when help is near again." : "Two minutes parked, with the key off, in daylight. Only then."));
  } },
  pay: { at: "pay", async run() {
    await need("park"); if (!quiet) note.pose(pose.pay); await sim(ME, { online: false }); const key = await driverKey(), D = R(`/driver/${ME}`), o = await call(`${D}/order`, { days: 1, channel: "app" }, key);
    if (!o.orderId?.startsWith("sim_")) throw new Error("This server uses Razorpay test mode. Open the driver page to pay."); const sent = await call(`${D}/simulate-upi`, { orderId: o.orderId }, key), r = await call(`${D}/confirm`, { orderId: o.orderId, ...sent }, key), p = await one(ME);
    print("pay", `${rupees(p.loan.dailyRent)} paid, still dark`, "", h("p", { lang: "hi" }, r.receipt), h("p", {}, "The battery cannot hear us, so the sealed order waits in his phone. UPI is simulated here, and no money moves."));
  } },
  carry: { at: "pay", async run() {
    await need("pay"); const flight = show(() => note.slip("Add 1 day", [2.0, 1.4, 2.4], true)); let r; for (const t of (await one(ME)).pending) r = await call(R(`/radio/${ME}`), { token: t.token, device: "Ramesh's phone" }); await flight; const p = await one(ME); await sim(ME, { online: true, mode: "drive" });
    if (p.on) await show(() => note.revive()); pose.pay = { power: p.on, moving: p.on };
    print("pay", p.on ? "The colour comes back" : "The battery is still off", p.on ? "yes" : "no", h("p", {}, `The battery checked the seal by itself, with no network. It answered “${r?.result ?? "nothing to deliver"}”.`));
  } },
  ask: { at: "swap", async run() {
    const place = "Okhla swap point"; await sim(GONE, { mode: "park" }); await call(R(`/packs/${GONE}/tamper`), {}); const { key } = await call(R(`/packs/${GONE}/driver-link`), {}), c = await call(R(`/driver/${GONE}/stolen`), { words: "Gone from the stand" }, key), s = await call(R(`/packs/${GONE}/scan`), { station: place });
    if (!s.genuine || !s.stolen) throw new Error("The swap point did not recognise it."); note.screen("STOLEN", 1); note.alarm(true);
    print("swap", "It gives itself away", "yes", h("p", {}, "The battery signed its own number, and that number was reported stolen."), h("p", {}, `${place} is now in the driver's case, No. ${c.no}.`));
  } },
  check: { at: "proof", async run() {
    await need("carry"); file = JSON.stringify(await call(R(`/evidence/${ME}`))); const { checks } = await checkEvidence(JSON.parse(file)), bad = checks.filter((c) => c.ok === false), good = checks.filter((c) => c.ok); glow(JSON.parse(file).audit.rows); note.fullLamp(true); fluor.classList.remove("lamp");
    print("proof", bad.length ? `${bad.length} problem found` : "Genuine", bad.length ? "no" : "yes", h("p", {}, `${good.length} checks passed. Your browser did this, not our server.`), h("details", {}, h("summary", {}, "See every check"), h("ul", { class: "checks" }, checks.map((c) => h("li", {}, h("b", {}, `${c.what}.`), ` ${c.detail ?? ""}`)))));
  } },
  hide: { at: "proof", async run() {
    await need("check"); const e = JSON.parse(file), i = e.audit.rows.findLastIndex((r) => r.entry && JSON.parse(r.entry).pack === ME), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(e.audit.rows[i].entry));
    e.audit.rows[i] = { digest: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") }; const bad = (await checkEvidence(e)).checks.filter((c) => c.ok === false); glow(e.audit.rows, i);
    print("proof", bad.length ? "Caught" : "Not caught", "no", bad.map((c) => h("p", {}, h("b", {}, `${c.what}. `), c.detail)));
  } },
  drill: { at: "sheet", async run() {
    const d = await call(R("/drill"), {}); note.marks(null); const wave = show(() => note.sweep()); if (!still) await new Promise((r) => setTimeout(r, 1100)); note.marks(new Set(d.planned.map((_, i) => i * 7 + 2))); await wave;
    print("sheet", `${d.machines} attacked, ${d.stoppedNow} stopped`, d.stoppedNow ? "no" : "yes", h("p", {}, `With the lender’s keys alone, ${Object.values(d.alone).reduce((a, b) => a + b, 0)} refused. The second seal was missing.`), h("p", {}, d.planned.length ? `The thief then asked the guardian. It signed ${d.planned.length}, shown in yellow. ${d.planned.length === 1 ? "That driver really is late, and still gets" : "Those drivers really are late, and still get"} 48 hours.` : "The guardian signed none."));
  } },
  brake: { at: "sheet", async run() { await need("drill"); const f = await call(R("/freeze"), { on: true, why: "Stolen keys" }); note.marks(new Set()); print("sheet", f.lifted ? `${f.lifted} planned ${f.lifted === 1 ? "stop" : "stops"} taken back` : "No new stop can start", "yes", h("p", {}, "Nobody was stopped. The lender now replaces the stolen key, and that also needs two signatures.")); } },
};
let file = null;
const WORDS = { sealed: "Sealed", "decision.allowed": "The rules allowed it", "decision.refused": "The rules refused", "guardian.signed": "The guardian signed", "guardian.refused": "The guardian refused", payment: "Payment received" }, ACTION = { SCHEDULE_PAUSE: "a planned stop", ADD_CREDIT: "one more day", SET_CREDIT: "paid time", CANCEL_PAUSE: "the stop is lifted" };
function glow(rows, gone = -1) {
  const said = rows.map((r, i) => { if (i === gone) return ["An entry is missing here", true]; if (!r.entry) return null; const e = JSON.parse(r.entry); if (e.pack !== ME) return null; const k = WORDS[e.kind] ?? e.kind.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase()), a = ACTION[e.data?.action]; return [`${time(e.at).replace(/^\w+, /, "")}  ${k}${a ? `: ${a}` : ""}`, false]; }).filter(Boolean);
  const most = innerWidth < 820 ? 6 : 14; fluor.replaceChildren(...said.slice(-most).map(([t, bad]) => h("li", { class: bad ? "gap" : null }, t)));
}
fluor.replaceChildren(...["Ramesh agreed at sign-up", "Two days late", "The lender sealed a stop", "The guardian signed", "Warned in Hindi, three times", "Waited while he was driving", "Paid with no network", "Power back"].map((t) => h("li", {}, t)));

async function perform(name) {
  if (busy) return; const a = acts[name], box = $(`#${a.at}`); busy = true; const all = $$("[data-do]"), was = new Map(all.map((b) => [b, b.disabled])); for (const b of all) b.disabled = true;
  if (name !== "press") print(a.at, done.size ? "Working…" : "Opening your own demo fleet…", "");
  try { await open(); await a.run(); done.add(name); } catch (e) { print(a.at, "That did not work", "no", h("p", {}, e.message)); }
  for (const [b, d] of was) b.disabled = d; const mine = $$("[data-do]", box), me = mine.findIndex((b) => b.dataset.do === name), next = mine[me + 1];
  if (done.has(name)) { if (next) { next.disabled = false; mine[me].classList.remove("main"); next.classList.add("main"); } if (name === "press" || !["scan", "under", "ordinary", "sealed", "drill", "check", "hide"].includes(name)) mine[me].disabled = true; }
  busy = false; if (chapter !== a.at) note.pose(pose[chapter]); if (document.activeElement === document.body) (next && !next.disabled ? next : mine[me]).focus({ preventScroll: true });
}
for (const b of $$("[data-do]")) if (!b.classList.contains("hold")) b.onclick = () => perform(b.dataset.do);

// ---- hold to press the seal ----
{ const b = $(".hold"), s = $("span", b), k = { v: 0 }; let on = null; const draw = () => { b.style.setProperty("--k", k.v); note.hold(k.v); };
  const start = (e) => { if (busy || b.disabled || e.button) return; b.setPointerCapture?.(e.pointerId); s.textContent = "Keep holding"; on?.kill(); on = gsap.to(k, { v: 1, duration: 0.85 * (1 - k.v), ease: "power1.in", onUpdate: draw, onComplete: finish }); };
  const finish = () => { on = null; k.v = 0; b.style.setProperty("--k", 0); s.textContent = "Pressed"; navigator.vibrate?.(30); perform("press").then(() => { if (!done.has("press")) { s.textContent = "Hold to press your seal"; note.order({ sealed: false }); } }); };
  const stop = () => { if (!on) return; on.kill(); on = gsap.to(k, { v: 0, duration: 0.35, ease: "power2.out", onUpdate: draw, onComplete: () => (on = null) }); s.textContent = "Hold a little longer"; };
  b.addEventListener("pointerdown", start); for (const x of ["pointerup", "pointercancel"]) b.addEventListener(x, stop); b.addEventListener("contextmenu", (e) => e.preventDefault());
  b.addEventListener("click", (e) => { if (e.detail === 0 && !on && !busy) finish(); }); // the keyboard and screen readers press once
}

// ---- below the note ----
// Each stamp has its own rosette, and the battery on it moves a little more than its paper does.
const INKS = ["#d98a1f", "#1f8f78", "#6a4fd0", "#cf5277"];
/** Cuts the perforations: a hole at every step along all four sides, so two joined stamps share one row of round holes. */
function perforate(s) { const w = s.clientWidth, t = s.clientHeight, step = innerWidth < 820 ? 17 : 21, nx = Math.round(w / step), ny = Math.round(t / step), r = step * 0.29; let holes = ""; const dot = (x, y) => (holes += `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`); for (let i = 0; i <= nx; i++) { dot((i * w) / nx, 0); dot((i * w) / nx, t); } for (let i = 1; i < ny; i++) { dot(0, (i * t) / ny); dot(w, (i * t) / ny); }
  const m = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${t}" preserveAspectRatio="none"><mask id="m"><rect width="${w}" height="${t}" fill="#fff"/><path d="${holes}" fill="#000"/></mask><rect width="${w}" height="${t}" mask="url(#m)"/></svg>`)}") 0 0 / 100% 100%`; s.style.webkitMask = m; s.style.mask = m; }
function rosette(c, ink, i) { const d = Math.min(devicePixelRatio, 2), w = (c.width = c.clientWidth * d), t = (c.height = c.clientHeight * d), k = c.getContext("2d"), n = [14, 11, 17, 9][i], R = t * 0.6; if (!w) return; k.translate(w * 0.66, t * 0.56); k.strokeStyle = ink; k.lineWidth = 0.9 * d; k.globalAlpha = 0.5; for (const [at, amp, m, lines] of [[0.3, 0.1, n, 10], [0.6, 0.13, n * 2, 10], [0.95, 0.16, n * 3, 10]]) for (let j = 0; j < lines; j++) { k.beginPath(); for (let a = 0; a <= 1440; a++) { const q = (a * Math.PI) / 720, r = R * (at + amp * Math.sin(m * q + (j / lines) * Math.PI * 2) * (0.75 + 0.25 * Math.cos(n * q))); k[a ? "lineTo" : "moveTo"](Math.cos(q) * r, Math.sin(q) * r); } k.stroke(); } }
const faces = $$(".face"), printStamps = () => faces.forEach((f, i) => { perforate(f.parentElement); rosette($("canvas", f), INKS[i], i); }); printStamps(); addEventListener("resize", printStamps);
if (!still && matchMedia("(hover: hover)").matches) for (const f of faces) { const x = gsap.quickTo($("img", f), "x", { duration: 0.6, ease: "power3" }), y = gsap.quickTo($("img", f), "y", { duration: 0.6, ease: "power3" }); f.addEventListener("pointermove", (e) => { const r = f.getBoundingClientRect(); x(((e.clientX - r.left) / r.width - 0.5) * -22); y(((e.clientY - r.top) / r.height - 0.5) * -14); }); f.addEventListener("pointerleave", () => { x(0); y(0); }); }
for (const a of $$("[data-visit]")) a.onclick = async (e) => { e.preventDefault(); const tab = window.open("about:blank", "_blank"); try { const to = await address(a.dataset.visit); if (tab) tab.location.href = to; else location.href = to; } catch { tab?.close(); location.href = a.getAttribute("href"); } };
$("#test").onclick = async (ev) => { const b = ev.currentTarget; b.disabled = true; $("#tsay").textContent = ""; b.textContent = "Attacking…"; try { const r = await call("/api/selftest"), sent = r.rows.reduce((a, x) => a + x.sent, 0), got = r.rows.reduce((a, x) => a + x.accepted, 0);
  $("#result").replaceChildren(h("p", { class: "big" }, String(got)), h("p", {}, `of ${sent.toLocaleString("en-IN")} hostile orders got through. In a one-hour ride with a stop already due, the power ${r.motion.cutWhileMoving ? "was cut while moving" : "stayed on, and went off " + r.motion.cutAfterParkedSeconds + " seconds after parking"}.`), h("table", {}, h("thead", {}, h("tr", {}, ...["Attack", "Sent", "Through"].map((x) => h("th", {}, x)))), h("tbody", {}, r.rows.map((x) => h("tr", {}, h("td", {}, x.attack), h("td", {}, x.sent.toLocaleString("en-IN")), h("td", {}, x.accepted)))))); ScrollTrigger.refresh();
} catch (e) { $("#tsay").textContent = e.message; } b.disabled = false; b.textContent = "Run it again"; };
call("/api/capabilities").then((c) => { $("#real").append(...[`Database: ${c.database}`, `Graph: ${c.graph}`, c.speech.length && `Speech: ${c.speech.join(" and ")}`, c.advisor && "Claude explains, and cannot sign"].filter(Boolean).map((x) => h("li", {}, x))); $("#fake").replaceChildren(...c.simulated.map((x) => h("li", {}, x[0].toUpperCase() + x.slice(1)))); }).catch(() => {});
{ const c = $("#pad"), k = c.getContext("2d"), marks = []; const draw = (m) => imprint(k, m.x * c.width, m.y * c.height, m.r * Math.min(devicePixelRatio, 2), m.c, m.w, m.t); const fit = () => { const r = c.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2); c.width = r.width * d; c.height = r.height * d; marks.forEach(draw); };
  fit(); addEventListener("resize", fit); const add = (x, y) => { const g = marks.length % 3 === 2, m = { x, y, r: innerWidth < 820 ? 52 : 84, c: g ? "#0c7355" : "#4f2ca3", w: g ? "Guardian" : "मोहर", t: (Math.random() - 0.5) * 0.9 }; marks.push(m); draw(m); };
  c.addEventListener("pointerdown", (e) => { const r = c.getBoundingClientRect(); add((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }); innerWidth < 820 ? add(0.8, 0.66) : add(0.84, 0.24); }
ScrollTrigger.create({ start: 0, end: "max", onUpdate: place, onRefresh: place });
place(); note.frame?.(0, 0); await note.load?.().catch((e) => console.error("The 3D models did not load.", e)); place(); scrollY > innerHeight * 0.5 ? note.here?.() : note.intro(); document.documentElement.classList.add("ready");
if (location.hostname === "localhost") window.mohar = { note, perform, go }; // for checking the page by hand
