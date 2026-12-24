// The rule simulator's page. All counting happens in simulate.js, in this browser.
import { h, $, show, api } from "/app.js";
import { DAYS, MACHINES, MARKS, simulate } from "/simulate.js";
const f = $("#rule").elements, live = await api("/api/rules"), cap = live.brake;
const OURS = { daysLate: live.daysLate, noticeHours: live.noticeHours, waitsForUse: true, daytimeOnly: true, knowsPayment: true, brake: cap }, HARSH = { daysLate: 1, noticeHours: 0, waitsForUse: false, daytimeOnly: false, knowsPayment: false, brake: 0 };
const read = () => ({ daysLate: Number(f.late.value), noticeHours: Number(f.notice.value), waitsForUse: f.waits.checked, daytimeOnly: f.day.checked, knowsPayment: f.knows.checked, brake: f.brake.checked ? cap : 0 });
const set = (r) => { f.late.value = r.daysLate; f.notice.value = r.noticeHours; f.waits.checked = r.waitsForUse; f.day.checked = r.daytimeOnly; f.knows.checked = r.knowsPayment; f.brake.checked = !!r.brake; draw(); };
const n = (x) => x.toLocaleString("en-IN"), days = (d) => `${d} day${d === 1 ? "" : "s"}`;
function bars(rows) {
  const w = 640, most = Math.max(1, ...rows.map((r) => r[1].stops)), scale = (w - 70) / most;
  return h("svg", { viewBox: `0 0 ${w} ${rows.length * 56}`, role: "img", "aria-label": rows.map(([name, r]) => `${name}: ${r.stops} stops`).join(". ") }, ...rows.map(([name, r], i) => {
    let x = 0; const y = i * 56;
    return h("g", {}, h("text", { x: 0, y: y + 15 }, name), ...r.marks.map((c, k) => { if (!c) return null; const at = x; x += c * scale; return h("rect", { class: `seg m${k}`, x: at, y: y + 22, width: Math.max(2, c * scale), height: 24 }, svgTitle(`${n(c)} stops: ${MARKS[k]}`)); }), h("text", { class: "n", x: x + 8, y: y + 39 }, n(r.stops)));
  }));
}
const svgTitle = (t) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "title"); e.textContent = t; return e; };
let queued = 0;
function draw() {
  $("#o-late").textContent = days(Number(f.late.value)); $("#o-notice").textContent = Number(f.notice.value) ? `${f.notice.value} hours'` : "no";
  cancelAnimationFrame(queued); queued = requestAnimationFrame(() => {
    const o = { hours: live.hours, outage: f.outage.checked }, a = simulate(read(), o), b = simulate(OURS, o), bad = a.marks[0] + a.marks[1] + a.marks[2];
    $("#verdict").textContent = bad ? `${n(bad)} of ${n(a.stops)} stops would hit somebody who had paid, was using the battery, or could not get help` : `${n(a.stops)} stops, all of people who were late, at a time when the battery was idle`; $("#verdict").className = `verdict ${bad ? "bad" : "ok"}`;
    show("#chart", bars([["Your rule", a], ["Mohar's rule", b]]), h("div", { class: "legend" }, MARKS.map((m, k) => h("span", {}, h("i", { class: `m${k}` }), m))));
    const row = (t, x, y) => h("tr", {}, h("td", {}, t), h("td", {}, n(x)), h("td", {}, n(y)));
    show("#table", row(`Stops in ${DAYS} days, ${MACHINES} batteries`, a.stops, b.stops), ...MARKS.map((m, k) => row(`of these, ${m}`, a.marks[k], b.marks[k])), row("Hours off for people who had paid", a.hoursLost, b.hoursLost), row("Paid during the notice, so never stopped", a.paidInTime, b.paidInTime));
  });
}
$("#rule").oninput = draw; $("#harsh").onclick = () => set(HARSH); $("#ours").onclick = () => set(OURS); set(HARSH);
