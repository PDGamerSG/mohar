// Every app, on one demo fleet. A person on a computer gets a code for the phone, a person on a phone goes straight in.
import { h, $, show } from "/app.js";
import { appLink } from "/fleet-links.js";

const NAME = { my: "The owner's app", phone: "Ramesh's app", hired: "The hired driver's app", technician: "The technician's app", collector: "The cash agent's app", sms: "A simple phone", driver: "The driver's page", battery: "The battery passport", company: "The company desk", console: "The lender console", guardian: "The guardian's desk" };
const say = (text) => { $("#say").textContent = text; $("#say").className = "say bad"; $("#say").scrollIntoView({ block: "center" }); }, clear = () => { $("#say").textContent = ""; };
const busy = async (b, work) => { b.disabled = true; clear(); try { await work(); } catch (e) { say(`This did not open: ${e.message} Please press again.`); } finally { b.disabled = false; } };
for (const b of document.querySelectorAll("[data-open]")) b.onclick = () => {
  // The tab is opened inside the click. A browser would block it a moment later.
  const tab = window.open("about:blank", "_blank"); busy(b, async () => { try { const to = await appLink(b.dataset.open); if (tab) tab.location.href = to; else location.href = to; } catch (e) { tab?.close(); throw e; } });
};
for (const b of document.querySelectorAll("[data-code]")) b.onclick = () => busy(b, async () => {
  // The key travels in the body, so it never lands in a server log.
  const path = b.dataset.path ?? await appLink(b.dataset.code), res = await fetch("/api/qr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }); if (!res.ok) throw new Error("The code could not be drawn.");
  const box = $("#code"), svg = new DOMParser().parseFromString(await res.text(), "image/svg+xml").documentElement;
  show("#code", h("h2", {}, NAME[b.dataset.code]), h("div", { class: "qr" }, document.importNode(svg, true)), h("p", {}, "Scan this with a phone. The app opens in its browser, on the same demo fleet as this page."), h("div", { class: "row" }, h("button", { class: "main", onclick: () => box.close() }, "Close"))); box.showModal();
});
