// The complaints register. The same page for the lender and the guardian; each opens it with their own key.
import { h, $, show, api, guard, room, key, staff, time } from "/app.js";
if (!room || !(key || staff)) location.replace("/business");
let s, drawn = "";
const WHO = { lender: "The lender", guardian: "The guardian", technician: "A technician", bank: "The bank", driver: "The driver" }, days = (n) => `${n} day${n === 1 ? "" : "s"}`;
const left = (c) => { if (c.due === null) return "no deadline"; const d = Math.floor(Math.abs(c.due - s.now) / 86400); return c.late ? `${d ? days(d) : "less than a day"} late` : d ? `${days(d)} left` : "today"; };
const rows = () => s.cases.filter((c) => ($("#which").value === "all" || !c.closed) && ($("#which").value !== "late" || c.late) && (!$("#owner").value || c.owner === $("#owner").value));
function draw() {
  $("#clock").textContent = time(s.now); const list = rows(), sig = JSON.stringify([list, Math.floor(s.now / 3600)]); if (sig === drawn) return; drawn = sig;
  const open = s.cases.filter((c) => !c.closed), done = s.cases.filter((c) => c.closed && c.due !== null), figure = (v, t, c = "") => h("div", {}, h("dd", { class: c }, v), h("dt", {}, t)), late = open.filter((c) => c.late).length;
  show("#numbers", figure(open.length, "open"), figure(late, "open and late", late ? "bad" : ""), figure(done.length ? `${done.filter((c) => !c.late).length} of ${done.length}` : "none yet", "closed in time"));
  show("#rows", list.length ? list.map((c) => h("tr", {}, h("td", {}, c.no), h("td", {}, c.name), h("td", {}, c.pack), h("td", {}, time(c.opened)), h("td", {}, c.closed ? "" : WHO[c.owner]), h("td", {}, c.closed ? (c.late ? h("span", { class: "bad" }, "closed late") : "in time") : [c.due ? `${time(c.due)}, ` : "", h("span", { class: c.late ? "bad" : "" }, left(c))], h("div", { class: "soft" }, c.due === null ? "" : c.law)), h("td", {}, c.closed ? `${c.outcome}, ${time(c.closed)}` : "open"))) : h("tr", {}, h("td", { colspan: 7 }, "Nothing here.")));
}
// A spreadsheet runs a cell that starts with = + - or @, so such a cell gets a quote in front.
const cell = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`; }, iso = (t) => (t ? new Date(t * 1000).toISOString() : "");
$("#csv").onclick = () => { const text = [["number", "case", "machine", "opened", "owner", "due", "deadline from", "closed", "late", "result"], ...s.cases.map((c) => [c.no, c.name, c.pack, iso(c.opened), c.owner, iso(c.due), c.law, iso(c.closed), c.late ? "yes" : "no", c.outcome])].map((r) => r.map(cell).join(",")).join("\r\n"); h("a", { href: URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" })), download: "mohar-register.csv" }).click(); };
$("#which").onchange = $("#owner").onchange = draw;
async function refresh() { s = await api(`/api/rooms/${room}/register`); draw(); }
await guard("#say", refresh)(); setInterval(() => document.hidden || refresh().catch(() => {}), 5000);
