// Live examples: every button sends the request that is printed next to it.
import { h, $, show, api, guard } from "/app.js";
import { signed } from "/checks.js";
const bytes = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
let key = "";
const CALLS = [
  ["See the machines", "GET", "/api/v1/machines/DL-ER-0412", null, "One machine. Leave out its number to get all of them."],
  ["Ask for a stop", "POST", "/api/v1/machines/DL-ER-0412/limit", { type: "stop" }, "Ramesh is two days late, so the rules allow it. The answer lists every rule that was checked."],
  ["Ask for an unfair one", "POST", "/api/v1/machines/OXY-0301/limit", { type: "stop" }, "Kamla's oxygen machine. She is 40 days late, and the answer is still no."],
  ["Take it back", "DELETE", "/api/v1/machines/DL-ER-0412/limit", null, "Lifting a limit is always allowed."],
  ["Follow what happens", "GET", "/api/v1/events?after=0", null, "The page is signed. Your browser checks the signature when you press Send."],
];
const curl = (m, p, b) => `curl ${m === "GET" ? "" : `-X ${m} `}"${location.origin}${p}" \\\n  -H "Authorization: Bearer ${key}"${b ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(b)}'` : ""}`;
const f = await api("/api/rooms", {}); key = f.apiKey; $("#key").textContent = key; $("#read").textContent = f.eventsKey;
show("#calls", CALLS.map(([name, method, path, body, why], i) => h("section", { class: "call" }, h("h2", {}, name), h("div", {}, h("p", {}, why), h("pre", {}, curl(method, path, body)), h("button", { class: "main", onclick: guard(`#s${i}`, async () => {
  const r = await fetch(path, { method, headers: { authorization: `Bearer ${key}`, ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }) }), raw = await r.text(), sig = r.headers.get("mohar-signature");
  const ok = sig && await signed(bytes(r.headers.get("mohar-public-key")), new TextEncoder().encode(raw), bytes(sig));
  $(`#s${i}`).textContent = `${r.status}${sig ? (ok ? ". The signature is genuine." : ". The signature is wrong.") : ""}`; $(`#s${i}`).className = `say ${r.ok ? "ok" : "warn"}`; $(`#o${i}`).textContent = JSON.stringify(JSON.parse(raw), null, 2);
}) }, "Send")), h("div", {}, h("p", { class: "say", id: `s${i}`, role: "status" }), h("pre", { class: "out", id: `o${i}`, tabindex: 0, "aria-label": "Answer" }, "The answer appears here.")))));
