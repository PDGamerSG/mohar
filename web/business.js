// Opens each working page on one demo fleet. The first click starts the fleet, and every later one uses the same.
import { $ } from "/app.js";
import { appLink, openFleet } from "/fleet-links.js";

const links = [...document.querySelectorAll("[data-visit]")]; let ready = false;
const visit = async (a, button) => {
  // The tab is opened inside the click. A browser would block it a moment later.
  const tab = window.open("about:blank", "_blank"); button.setAttribute("aria-busy", "true"); $("#say").className = "say"; $("#say").textContent = "";
  try { const to = await openFleet(); await appLink(a.dataset.visit); for (const x of links) { x.href = to[x.dataset.visit]; x.target = "_blank"; } ready = true; if (tab) tab.location.href = a.href; else location.href = a.href; }
  catch (e) { tab?.close(); $("#say").textContent = `The demo fleet did not start: ${e.message} Please press again.`; $("#say").className = "say bad"; $("#say").scrollIntoView({ block: "center" }); }
  finally { button.removeAttribute("aria-busy"); }
};
for (const a of links) a.addEventListener("click", (e) => { if (ready && a.dataset.visit !== "technician") return; e.preventDefault(); visit(a, a); });
$("#start").onclick = (e) => visit(links.find((a) => a.dataset.visit === "console"), e.currentTarget);
