// Live examples: every button sends the request that is printed next to it.
import { h, $, show, api, guard } from "/app.js";
import { signed } from "/checks.js";
const bytes = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
let key = "";
const CALLS = [
  ["See the batteries", "GET", "/api/v1/machines/DL-ER-0412", null, "One battery. Leave out its number to get all of them."],
  ["Ask for a stop", "POST", "/api/v1/machines/DL-ER-0412/limit", { type: "stop" }, "Ramesh is two days late, so the rules allow it. The answer lists every rule that was checked."],
  ["Ask for an unfair one", "POST", "/api/v1/machines/DL-AM-0301/limit", { type: "stop" }, "Kamla's e-ambulance. She is 40 days late, and the answer is still no."],
  ["Take it back", "DELETE", "/api/v1/machines/DL-ER-0412/limit", null, "Lifting a limit is always allowed."],
  ["Send your loans", "POST", "/api/v1/loans", { loans: [{ loan: "L-1", machine: "UP-ER-77001", driver: "Asha Kumar", total: 7200000, instalment: 450000, every: "month", firstDue: "2026-12-05", paid: 0 }, { loan: "L-2", machine: "DL-ER-0412", driver: "Bilal Khan", total: 7200000, instalment: 450000, every: "month", firstDue: "31/02/2026", paid: 0 }] }, "The first loan goes in. The second comes back with both reasons. Money is in paise. A list from a spreadsheet works too, with Content-Type: text/csv and amounts in rupees."],
  ["Report a payment", "POST", "/api/v1/loans/L-1/payments", { amount: 450000, reference: "UTR-1001" }, "Send the loans first. The same reference counts once, so you can safely send it again. If the battery is connected, the driver gets the days at once."],
  ["Who is late", "GET", "/api/v1/loans?late=1", null, "Late by your own due dates, the longest first. The totals come in groups by days. For one group, ask for ?late=1-30, 31-60, 61-90 or over-90. Leave out the question mark to read the whole book, page by page."],
  ["Follow what happens", "GET", "/api/v1/events?after=0", null, "The page is signed. Your browser checks the signature when you press Send."],
];
const curl = (m, p, b) => `curl ${m === "GET" ? "" : `-X ${m} `}"${location.origin}${p}" \\\n  -H "Authorization: Bearer ${key}"${b ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(b)}'` : ""}`;
const f = await api("/api/rooms", {}); key = f.apiKey; $("#key").textContent = key; $("#read").textContent = f.eventsKey;
show("#calls", CALLS.map(([name, method, path, body, why], i) => h("section", { class: "call" }, h("h2", {}, name), h("div", {}, h("p", {}, why), h("pre", {}, curl(method, path, body)), h("button", { class: "main", onclick: guard(`#s${i}`, async () => {
  const r = await fetch(path, { method, headers: { authorization: `Bearer ${key}`, ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }) }), raw = await r.text(), sig = r.headers.get("mohar-signature");
  const ok = sig && await signed(bytes(r.headers.get("mohar-public-key")), new TextEncoder().encode(raw), bytes(sig));
  $(`#s${i}`).textContent = `${r.status}${sig ? (ok ? ". The signature is genuine." : ". The signature is wrong.") : ""}`; $(`#s${i}`).className = `say ${r.ok ? "ok" : "warn"}`; $(`#o${i}`).textContent = JSON.stringify(JSON.parse(raw), null, 2);
}) }, "Send")), h("div", {}, h("p", { class: "say", id: `s${i}`, role: "status" }), h("pre", { class: "out", id: `o${i}`, tabindex: 0, "aria-label": "Answer" }, "The answer appears here.")))));
