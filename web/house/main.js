// The front page. Every answer comes from the same code as the pages behind it, run in this browser.
import gsap from "gsap";
import Lenis from "lenis";
import { h } from "../note/h.js";
import { checkCharger } from "../checks.js";
import { payRent } from "../pay.js";
import { makeWorld } from "./world.js";

const $ = (s) => document.querySelector(s), still = matchMedia("(prefers-reduced-motion: reduce)").matches, pause = (ms) => new Promise((r) => setTimeout(r, still ? 0 : ms));
await document.fonts.load('700 50px Anek', "Ready").catch(() => {});
// Without WebGL the words, the buttons and the answers still work. Only the picture is missing.
let world; try { world = makeWorld($("#world"), { still }); } catch { document.body.classList.add("flat"); world = new Proxy({}, { get: (_, k) => (k === "spot" ? () => [0, 0] : async () => {}) }); }

// ---- the walk through the day ----
const views = [...document.querySelectorAll("[data-view]")], texts = views.map((v) => v.querySelector(".text")), rest = $("#rest"), DARK = views.findIndex((v) => v.dataset.view === "swap"), lenis = still ? null : new Lenis({ lerp: 0.11 }); let here = 0;
function place() {
  const y = scrollY, vh = innerHeight, tops = views.map((v) => v.offsetTop); let i = 0; while (i + 1 < tops.length && y >= tops[i + 1]) i++;
  // Each chapter holds still first. The camera walks on while the next words come up.
  const span = (tops[i + 1] ?? tops[i] + 1e6) - tops[i], t = Math.min(1, Math.max(0, (y - tops[i] - (span - vh * 1.1)) / vh)), p = i + (still ? Math.round(t) : t);
  // The words of one hour leave before the light changes, so dark words never stand on a dark sky.
  for (const [k, e] of texts.entries()) e.style.opacity = k === i ? 1 - Math.min(1, t / 0.38) : k === i + 1 ? Math.min(1, Math.max(0, (t - 0.5) / 0.35)) : 0;
  world.go(p); here = Math.round(p); document.body.classList.toggle("after-dark", Math.abs(p - DARK) < 0.45); document.body.classList.toggle("past", y > rest.offsetTop - 60);
}
addEventListener("scroll", place, { passive: true }); addEventListener("resize", () => { place(); world.wake(); }); addEventListener("pointermove", (e) => world.pointer(e.clientX / innerWidth, e.clientY / innerHeight), { passive: true });
for (const b of document.querySelectorAll("[data-go]")) b.onclick = () => { const v = views[Number(b.dataset.go)]; lenis ? lenis.scrollTo(v, { duration: 2.4 }) : v.scrollIntoView(); };

// Every answer below comes from a private demo fleet on our server. The seals and signatures are real, the street is not.
const fail = (sel) => (e) => { console.error(e); $(sel).textContent = "This answer did not arrive. Please try again."; };
let fleet = null, starting = null;
async function call(path, body, key = fleet?.key) {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }), j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`); return j;
}
const open = () => (starting ??= call("/api/rooms", {}).then((r) => { fleet = { room: r.room, key: r.consoleKey }; $("#live").textContent = "The answers above came from the real battery code, a moment ago. The street, the charger, the people and the money are invented."; }).catch((e) => { starting = null; throw e; }));
const R = (p) => `/api/rooms/${fleet.room}${p}`, driver = async (id) => (await call(R(`/packs/${id}/driver-link`), {})).key;
/** A button with steps. Each step does its work, and names what the button does next. */
const steps = (button, say, list) => { let at = 0; const b = $(button); b.onclick = async () => { b.disabled = true; try { await open(); $(say).textContent = await list[at].work(); at = (at + 1) % list.length; b.textContent = list[at].name; } catch (e) { fail(say)(e); } finally { b.disabled = false; } }; };

// ---- morning: the charger ----
const scan = async (trick) => { const nonce = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join(""), x = await call(`/api/charger/${fleet.room}?nonce=${nonce}&trick=${trick}`); return { x, r: await checkCharger(x, nonce) }; };
steps("#scan", "#a-charge", [
  { name: "Scan the code", work: async () => { const { x, r } = await scan("sticker"); if (r.genuine) throw new Error("The sticker passed."); world.peel(true); return `Do not pay. This code only asks for money for “${x.sticker.asksFor}”. Nothing behind it can prove who it is.`; } },
  { name: "Scan the code under it", work: async () => { const { x, r } = await scan("none"); if (!r.genuine || r.offer.number !== x.screen) throw new Error("The charger did not pass."); world.screen(x.screen); return `Your phone says ${r.offer.number}, and so does the charger's screen. It signed its price: ₹${r.offer.price / 100} a unit, to ${r.offer.payee}.`; } },
  { name: "Start again", work: async () => { world.peel(false); world.screen("Ready"); return ""; } },
]);

// ---- noon: a stranger with an app ----
const PLAIN = "DL-ER-0430", OURS = "DL-ER-0421", tags = new Map();
steps("#off", "#a-drive", [
  { name: "Send his “switch off”", work: async () => {
    world.race(); $("#tags").replaceChildren(); tags.clear(); await Promise.all([PLAIN, OURS].map((id) => call(R(`/packs/${id}/simulate`), { mode: "drive" }))); await call(R("/clock"), { skipMinutes: 1 });
    const [a, b] = await Promise.all([PLAIN, OURS].map((id) => call(R(`/radio/${id}`), { command: "switch_off", device: "stranger's phone" }))); if (!a.on) world.cut();
    for (const [id, name, x] of [["plain", "Ordinary battery", a], ["ours", "Battery with Mohar", b]]) { const e = h("li", { class: x.on ? "" : "no" }, h("b", {}, name), x.on ? "refused, drives on" : "obeyed, lost its power"); tags.set(id, e); $("#tags").append(e); }
    return a.on || !b.on ? "This did not go as expected." : "The blue one obeyed, and stands in traffic with its passengers. Ours asked for a seal. The stranger has none, so it drives on.";
  } },
  { name: "Start again", work: async () => { world.race(); $("#tags").replaceChildren(); tags.clear(); return ""; } },
]);
/** The answers follow their rickshaws, and leave with them. */
function hang() { const show = here === views.findIndex((v) => v.dataset.view === "drive") && scrollY < rest.offsetTop - innerHeight * 0.4, low = innerWidth > 820 ? 0.4 * innerWidth : 8; for (const [id, e] of tags) { const [x, y] = world.spot(id), mid = x - e.offsetWidth / 2, at = Math.max(low, Math.min(innerWidth - e.offsetWidth - 8, mid)); e.classList.toggle("up", show && x > low && x < innerWidth + 10); e.style.transform = `translate(${Math.round(at)}px, ${Math.round(y - e.offsetHeight - (id === "plain" ? 4 : 34))}px)`; } }
let last = 0; gsap.ticker.add((t) => { lenis?.raf(t * 1000); const dt = Math.min(0.1, t - last); last = t; if (scrollY < rest.offsetTop && !document.hidden) { world.frame(t, dt); document.body.classList.add("drawn"); if (tags.size && !document.body.classList.contains("flat")) hang(); } }); gsap.ticker.lagSmoothing(0); place();

// ---- afternoon: the lender has a key, and one key is not enough ----
const RAMESH = "DL-ER-0412", when = (t) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", hour: "numeric", minute: "2-digit" });
const pack = async (id) => { const s = await call(R("/state")); return { now: s.now, ...s.packs.find((p) => p.id === id) }; }, skip = (minutes) => call(R("/clock"), { skipMinutes: Math.max(1, Math.ceil(minutes)) });
steps("#stop", "#a-stop", [
  { name: "Ask for a stop", work: async () => { const r = await call(R(`/packs/${RAMESH}/pause`), {}); if (!r.ok) throw new Error(`Refused: ${r.checks.find((c) => !c.ok).detail}`); return `The lender sealed it. A guardian read the battery's own report and sealed it too. Ramesh is warned, and nothing may happen before ${when((await pack(RAMESH)).agent.pauseAt)}.`; } },
  { name: "Skip two days", work: async () => {
    // Land inside the battery's own daytime hours, so that it can stop after he parks.
    await call(R(`/packs/${RAMESH}/simulate`), { mode: "drive" }); const p = await pack(RAMESH), due = p.agent.pauseAt, day = Math.floor((due + 19800) / 86400) * 86400 - 19800, late = Math.max(1, Math.min(30, (day + 17 * 3600 - due) / 60 - 8));
    await skip((due - p.now) / 60 + late); const q = await pack(RAMESH); if (!q.on) throw new Error("It stopped while driving."); return `It is ${when(q.now)}. The stop is due and both seals are real. But he has a passenger, so the battery waits.`;
  } },
  { name: "Let him park", work: async () => { await call(R(`/packs/${RAMESH}/simulate`), { mode: "park" }); await skip(3); let p = await pack(RAMESH), slept = false; if (p.on) { slept = true; await skip(18 * 60); p = await pack(RAMESH); } if (p.on) throw new Error(`Still waiting: ${p.waits}`); world.halt(true); return slept ? "He parked after 5 pm, so the battery waited until morning, when help is near. Only then did it switch off." : "Two minutes parked, with the key off, in daylight. Only now does it switch off."; } },
  { name: "Start again", work: async () => { world.halt(false); fleet = starting = null; await open(); return ""; } },
]);

// ---- dusk: paid, and no network ----
const LATE = "DL-ER-0415", power = async () => (await call(R("/state"))).packs.find((p) => p.id === LATE);
steps("#pay", "#a-pay", [
  { name: "Pay one day by UPI", work: async () => {
    const key = await driver(LATE), D = R(`/driver/${LATE}`), { razorpayKey } = await call(D, undefined, key); let o;
    await payRent(D, { days: 1, channel: "app", razorpayKey, pack: LATE, onOrder: (x) => { o = x; }, call: (path, body) => call(path, body, key) });
    return (await power()).on ? "The battery is on again." : `₹${o.amount / 100} is paid. The battery cannot know that yet, so it is still off. His phone holds the sealed order.`;
  } },
  { name: "Hold his phone to the battery", work: async () => { for (const t of (await power()).pending) await call(R(`/radio/${LATE}`), { token: t.token, device: "driver's phone" }); if (!(await power()).on) throw new Error("Still off."); world.lamp(true); return "The battery checked the seal by itself, and the power is back. Nobody had to call the lender."; } },
  { name: "Start again", work: async () => { world.lamp(false); fleet = starting = null; await open(); return ""; } },
]);

// ---- night: a stolen battery ----
const GONE = "DL-ER-0424", STATION = "Okhla swap point";
steps("#ask", "#a-swap", [
  { name: "Let the swap point ask it", work: async () => {
    await call(R(`/packs/${GONE}/simulate`), { mode: "park" }); await call(R(`/packs/${GONE}/tamper`), {}); const c = await call(R(`/driver/${GONE}/stolen`), { words: "Gone from the stand" }, await driver(GONE)), s = await call(R(`/packs/${GONE}/scan`), { station: STATION });
    if (!s.genuine || !s.stolen) throw new Error("Not recognised."); world.screen("STOLEN", 1); world.alarm(true); return `The battery signed its own number, and that number was reported stolen this evening. The place is now in the driver's case, No. ${c.no}.`;
  } },
  { name: "Start again", work: async () => { world.screen("Ready", 1); world.alarm(false); fleet = starting = null; await open(); return ""; } },
]);

// ---- the next morning: the battery itself ----
steps("#inside", "#a-inside", [
  { name: "Attack the program", work: async () => { const r = await call("/api/selftest"), sent = r.rows.reduce((a, x) => a + x.sent, 0), got = r.rows.reduce((a, x) => a + x.accepted, 0); if (!got) world.seal(true); return `${got} of ${sent.toLocaleString("en-IN")} forged, replayed, changed and random orders got through. We wrote this test ourselves. It is not a certificate.`; } },
  { name: "Steal every key the lender has", work: async () => { const d = await call(R("/drill"), {}); return `${d.machines} batteries attacked, ${d.stoppedNow} stopped. ${d.planned.length ? `The thief then asked the guardian, who signed ${d.planned.length}. That is ${d.planned.length === 1 ? "a driver who really is late, and who still gets" : "for drivers who really are late, and who still get"} 48 hours.` : "The second seal was missing."}`; } },
  { name: "Start again", work: async () => { world.seal(false); return ""; } },
]);
if (location.hash) document.querySelector(`[id="${CSS.escape(location.hash.slice(1))}"]`)?.scrollIntoView();
