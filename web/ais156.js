// What we can show for each of the seven tests in clause 6.12, from a live run, and what a maker still has to show.
import { h, $, show, api, guard } from "/app.js";
const count = (r, ...areas) => { const l = r.rows.filter((x) => areas.includes(x.area)); return { sent: l.reduce((n, x) => n + x.sent, 0), through: l.reduce((n, x) => n + x.accepted, 0) }; };
const told = (c, what) => [c.through === 0, `${c.sent.toLocaleString("en-IN")} ${what}, ${c.through} got through.`];
const TESTS = [
  ["Can a stranger find it?", () => [null, "Nothing to show from software."], "What a scanner sees near your battery. The result is only recorded."],
  ["Pairing and login", () => [null, "Live data needs a login: the phone shows a signed pass and proves it holds the key. The answer is encrypted for that phone. Try it on the attack page. Every command carries its own signature."], "The same login on your real radio. Our command channel is open to anybody who carries a signed command. Ask your test agency if a signature on every command counts as the login."],
  ["Commands from a stranger", (r) => { const [ok, text] = told(count(r, "Command injection", "Stolen key", "Man in the middle"), "forged, changed or half-signed commands sent"); return [ok && !r.motion.cutWhileMoving, `${text} The test also records whether a battery tells parked from moving. Ours does: with a genuine stop due, ${r.motion.cutWhileMoving ? "it cut power on the road." : "it kept power on through an hour of driving."}`]; }, "The same attack through your real radio, with every command you declare, parked and moving."],
  ["A recorded command, sent again", (r) => told(count(r, "Replay"), "repeated or expired commands sent"), "A capture from your radio. The agent refuses by counter and expiry, and logs it."],
  ["A fake battery, or a listener", (r) => [r.identity.believed === 0, `${r.identity.copies} copies wore this battery's number. ${r.identity.believed} could prove it.`], "Your app must ask for that proof. Pairing keys must not be readable from recorded traffic."],
  ["Flooding", (r) => [count(r, "Denial of service").through === 0, "After 2,000 junk messages, a genuine payment still worked at once."], "A flood on the radio itself. Your cell protection must keep working on its own."],
  ["Malformed messages", (r) => told(count(r, "Fuzzing"), "random messages sent"), "The same at the level of your Bluetooth stack."],
];
let last = null;
const draw = () => show("#tests", TESTS.map(([name, f, still]) => { const [ok, text] = last ? f(last) : [null, "Press the button above."]; return h("li", {}, h("h3", {}, name), h("div", {}, h("h4", {}, "What we can show now"), h("p", { class: ok === null ? "" : ok ? "ok" : "bad" }, text)), h("div", {}, h("h4", {}, "What you still have to show"), h("p", {}, still))); }));
draw();
$("#run").onclick = guard("#say", async () => { $("#say").className = "say"; $("#say").textContent = "Attacking…"; last = await api("/api/selftest"); draw(); $("#say").textContent = last.passed ? "Done. Nothing got through." : "Something got through."; $("#say").className = `say ${last.passed ? "ok" : "bad"}`; });
const commands = await api("/api/commands");
show("#commands", commands.map((c) => h("tr", {}, h("td", {}, h("b", {}, c.name)), h("td", {}, c.signers), h("td", {}, c.does))));
$("#save").onclick = () => {
  const v = Object.fromEntries(new FormData($("#form"))), d = document.implementation.createHTMLDocument(`Draft declaration: ${v.model || "battery"}`), blank = "To be filled in", part = (t, x) => [h("h2", {}, t), h("p", { class: "text" }, x.trim() || blank)];
  d.head.append(h("meta", { charset: "utf-8" }), h("style", {}, "body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#24105c}h2{font-size:18px;margin:22px 0 4px}.text{white-space:pre-wrap;margin:0}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:6px;text-align:left;vertical-align:top}"));
  d.body.append(h("h1", {}, "Draft declaration of wireless functions"), h("p", {}, "Prepared for the test in AIS-156 Amendment 5, clause 6.12.4. A draft for the maker to check and complete. It is not an approval, and no test agency has seen it."),
    ...part("Maker", v.maker), ...part("Model", v.model), ...part("Firmware version", v.firmware), ...part("Wireless chipset", v.chipset), ...part("Bluetooth profiles, services and characteristics", v.services), ...part("Pairing method", v.pairing),
    h("h2", {}, "Commands reachable over the air: Mohar agent"), h("table", {}, h("tr", {}, ["Command", "Who can sign it", "What it does"].map((x) => h("th", {}, x))), commands.map((c) => h("tr", {}, h("td", {}, c.name), h("td", {}, c.signers), h("td", {}, c.does)))), ...part("Commands added by the maker", v.own));
  const a = h("a", { href: URL.createObjectURL(new Blob([`<!doctype html>${d.documentElement.outerHTML}`], { type: "text/html" })), download: "draft-declaration.html" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
