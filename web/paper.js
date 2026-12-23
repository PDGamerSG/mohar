// Receipts, closing certificates and payment records. Everything is in the link; only the lender's public key is asked for.
import { h, $, show, time, rupees } from "/app.js";
import { signed } from "/checks.js";
const q = new URLSearchParams(location.hash.slice(1)), raw = (s) => Uint8Array.from(atob((s ?? "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)), hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
const stamp = (ok, head, text) => { $("#verdict").className = ""; show("#verdict", h("span", { class: `stamp new ${ok ? "ok" : "bad"}` }, head), h("p", {}, text)); };
const row = (a, b) => b != null && b !== "" && h("tr", {}, h("th", {}, a), h("td", {}, b));
const KINDS = {
  receipt: ["Receipt", (p) => [row("Amount", rupees(p.amount)), row("Paid", p.by), row("For machine", p.pack), row("When", time(p.at))], "The amount counts from the moment this receipt was made, even if the agent never hands the money over."],
  "paid-up": ["Fully paid", (p) => [row("Machine", p.pack), row("Owner", p.user), row("Total paid", rupees(p.total)), row("Paid off", p.at && time(p.at)), row("Still owed", "Nothing")], "The lender's remote control over this machine has ended for good. Ask the lender for the original papers, the no-dues letter, and the removal of its name from the registration."],
  theft: ["Theft case", (p) => [row("Machine", p.pack), row("Reported by", `${p.user}, ${p.area}`), row("Reported", time(p.at)), row("In their words", p.words), row("Police number", p.fir || "Not given yet"), row("Taken out of its place", p.alarm && time(p.alarm)), row(`Place at ${time(p.placeAt)}`, p.place), row("Seen since", p.seen.length ? p.seen.map((x) => h("div", {}, `${x.station}, ${time(x.at)}`)) : "Nowhere yet"), row("Now", p.backAt ? `Back with its user since ${time(p.backAt)}` : "Still missing"), row("Recognise it", h("a", { href: `/battery#room=${p.room}&pack=${p.pack}`, target: "_blank" }, "Ask the machine to prove who it is"))], "For the police and the insurer. A label can be copied. The machine's own signature cannot, so use the link above to check one that was found. This is a report by its user, not a police finding."],
  record: ["Payment record", (p) => [row("Name", p.user), row("Machine", p.pack), row("Contract since", p.since && time(p.since)), row("Paid so far", `${rupees(p.paid)} of ${rupees(p.of)}`), row("Payments recorded here", p.payments), row("Days that did not count", p.excused || "None"), row("Broken promises to pay", p.brokenPromises), row("Times it was switched off", p.stops), row("Appeals won", p.appealsWon), row("Valid until", time(p.until))], "The driver chose to show you this. It lists facts and gives no score. Do not keep it longer than you need it."],
};
try {
  const text = new TextDecoder().decode(raw(q.get("d"))), p = JSON.parse(text), [name, rows, note] = KINDS[p.kind], res = await fetch(`/api/rooms/${encodeURIComponent(p.room)}/public`), pub = await res.json();
  $("#kind").textContent = name; $("#no").textContent = p.no ? `No. ${p.no}` : ""; if (!res.ok) throw new Error("This lender is not known here.");
  const ok = await signed(hex(pub.registryKey), new TextEncoder().encode(`MOHAR-PAPER:${text}`), raw(q.get("s")));
  if (!ok) stamp(false, "Forged", "The signature does not fit. Somebody changed this paper or made it up. Do not accept it.");
  else if (p.until && p.until < pub.now) stamp(false, "Too old", "It was genuine, but it is no longer valid. Ask the driver for a fresh one.");
  else { stamp(true, "Genuine", ""); $("#note").textContent = note; }
  if (ok) show("#rows", rows(p));
} catch (e) { stamp(false, "Not readable", e instanceof SyntaxError || e instanceof TypeError ? "This link is damaged or incomplete." : e.message); }
$("#print").onclick = () => print(); $("#copy").onclick = async () => { await navigator.clipboard.writeText(location.href); $("#say").textContent = "Copied."; };
