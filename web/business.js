// Opens each working page on one demo fleet. The first click starts the fleet, and every later one uses the same.
import { $, api } from "/app.js";

const RAMESH = "DL-ER-0412", links = [...document.querySelectorAll("[data-visit]")]; let opening = null;
/** Afterwards every link on the page carries its own keys, so it can be opened again, copied or opened in a new tab. */
const open = () => (opening ??= (async () => {
  const f = await api("/api/rooms", {}), res = await fetch(`/api/rooms/${f.room}/packs/${RAMESH}/driver-link`, { method: "POST", headers: { "x-mohar-key": f.consoleKey, "content-type": "application/json" }, body: "{}" }), { key: driver, error } = await res.json(); if (!res.ok) throw new Error(error);
  const lender = `key=${f.consoleKey}&second=${f.secondKey}`, me = `pack=${RAMESH}&key=${driver}`, needs = { console: `${lender}&guardian=${f.guardianKey}`, finance: lender, loans: lender, shared: lender, guardian: `key=${f.guardianKey}`, register: `key=${f.consoleKey}`, driver: me, sms: me, battery: `pack=${RAMESH}`, attack: "" };
  for (const a of links) { a.href = `/${a.dataset.visit}#room=${f.room}${needs[a.dataset.visit] && `&${needs[a.dataset.visit]}`}`; a.target = "_blank"; }
})().catch((e) => { opening = null; throw e; }));
let ready = false;
const visit = async (a, button) => {
  // The tab is opened inside the click. A browser would block it a moment later.
  const tab = window.open("about:blank", "_blank"); button.setAttribute("aria-busy", "true"); $("#say").className = "say"; $("#say").textContent = "";
  try { await open(); ready = true; if (tab) tab.location.href = a.href; else location.href = a.href; }
  catch (e) { tab?.close(); $("#say").textContent = `The demo fleet did not start: ${e.message} Please press again.`; $("#say").className = "say bad"; $("#say").scrollIntoView({ block: "center" }); }
  finally { button.removeAttribute("aria-busy"); }
};
for (const a of links) a.addEventListener("click", (e) => { if (ready) return; e.preventDefault(); visit(a, a); });
$("#start").onclick = (e) => visit(links.find((a) => a.dataset.visit === "console"), e.currentTarget);
