// The loan book: check a list, load the good lines, repair the others, and see who is late by the lender's own dates.
import { h, $, show, api, guard, room, key, time, rupees } from "/app.js";
import { exampleList } from "/loans-example.js";
if (!room || !key) location.replace("/business");
const L = `/api/rooms/${room}/loans`, second = new URLSearchParams(location.hash.slice(1)).get("second"), n = (x) => x.toLocaleString("en-IN"), many = (x, one, more = `${one}s`) => `${n(x)} ${x === 1 ? one : more}`;
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
let last = null, checked = "", from = "", now = Math.floor(Date.now() / 1000);
async function send(check) {
  const text = $("#csv").value; if (!text.trim()) throw new Error("The list is empty.");
  const r = await fetch(`${L}${check ? "?check=1" : ""}`, { method: "POST", headers: { "x-mohar-key": key, "content-type": "text/csv" }, body: text }), j = await r.json().catch(() => ({}));
  if (!r.ok && !j.problems) throw new Error(j.error ?? `Request failed (${r.status})`);
  last = j; const good = j.added + j.updated, parts = [j.added && `${many(j.added, "new loan")}`, j.updated && `${many(j.updated, "change")}`, j.same && `${n(j.same)} already in the book`, j.refused && `${many(j.refused, "line")} to repair`].filter(Boolean).join(", ");
  $("#say").textContent = `${j.stored ? "Loaded" : "Checked, nothing stored yet"}: ${parts}.${j.notRead.length ? ` Not read and not kept: ${j.notRead.join(", ")}.` : ""}`; $("#say").className = `say ${j.refused ? "warn" : "ok"}`;
  checked = check && good ? text : ""; $("#load").textContent = checked ? `Load ${many(good, "good line")}` : "Load the good lines";
  $("#answer").hidden = !j.refused; $("#badtitle").textContent = `${many(j.refused, "line")} to repair`;
  show("#bad", j.problems.slice(0, 200).map((p) => h("tr", {}, h("td", {}, n(p.line)), h("td", {}, p.loan ?? ""), h("td", {}, p.reasons.map((r) => h("p", {}, h("b", {}, `${r.field}: `), r.why))))), j.problems.length > 200 && h("tr", {}, h("td", { colspan: 3 }, `And ${n(j.problems.length - 200)} more. The download has all of them.`)));
}
const ready = () => { $("#load").disabled = !checked || checked !== $("#csv").value; };
$("#check").onclick = async (e) => { await guard("#say", () => send(true))(e); ready(); };
$("#load").onclick = async (e) => { await guard("#say", async () => { await send(false); await refresh(); })(e); ready(); };
$("#csv").oninput = ready;
$("#example").onclick = () => { $("#csv").value = exampleList(now); $("#say").textContent = "1,000 invented loans. Press Check the list."; $("#say").className = "say"; ready(); };
$("#file").onchange = guard("#say", async () => { const f = $("#file").files[0]; if (!f) return; if (f.size > 1_400_000) throw new Error("This file is too big. Send at most 5,000 loans at once."); if (/\.xlsx?$/i.test(f.name)) throw new Error("Save the sheet as CSV first."); $("#csv").value = await f.text(); $("#say").textContent = `${f.name} is ready. Press Check the list.`; $("#say").className = "say"; ready(); });
// A spreadsheet runs a cell that starts with = + - or @, so such a cell gets a quote in front.
const cell = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`; };
$("#badcsv").onclick = () => { const text = [[...last.columns, "what is wrong"], ...last.problems.map((p) => [...last.columns.map((_, i) => p.row[i] ?? ""), p.reasons.map((r) => `${r.field}: ${r.why}`).join(" ")])].map((r) => r.map(cell).join(",")).join("\r\n"); h("a", { href: URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" })), download: "mohar-lines-to-repair.csv" }).click(); };

const STATE = { connected: "connected", waiting: "waiting for proof and consent", paid: "fully paid" };
const row = (l) => h("tr", {}, h("td", {}, l.loan), h("td", {}, l.driver), h("td", {}, l.machine), h("td", {}, `${rupees(l.instalment)} a ${l.every}`), h("td", {}, rupees(l.left)), h("td", {}, l.nextDue ? day(l.nextDue.date) : ""), h("td", {}, l.daysLate ? h("span", { class: "bad" }, `${many(l.daysLate, "day")}, ${rupees(l.overdue)}`) : "no", l.excused ? h("p", { class: "soft" }, `${many(l.excused, "day")} not counted`) : null),
  h("td", {}, l.state === "not_connected" ? h("button", { onclick: guard("#say2", async () => { const a = await api(`${L}/${encodeURIComponent(l.loan)}/connect`, { area: $("#area").value }); await refresh(); $("#say2").className = "say ok"; $("#say2").replaceChildren(`${a.application} is open for ${a.machine}. Nothing is connected yet. `, second ? h("a", { href: `/finance#room=${room}&key=${key}&second=${second}` }, "Go on with the proof, the driver and the second person") : "It goes on at financing day."); }) }, "Connect") : STATE[l.state]));
const which = () => ($("#which").value === "all" ? "" : `&late=${$("#which").value}`), NAMES = { "1-30": "1 to 30", "31-60": "31 to 60", "61-90": "61 to 90", "over-90": "more than 90" };
const share = (part, whole) => (whole ? part / whole : 0), percent = (x) => x.toLocaleString("en-IN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
function groups(t) {
  $("#late").hidden = !t.open; const late = t.groups.reduce((x, g) => x + g.left, 0);
  const line = (name, g, open) => h("tr", {}, h("td", {}, open ? h("button", { class: "link", onclick: () => { $("#which").value = open; $("#which").dispatchEvent(new Event("change")); } }, name) : name), h("td", {}, n(g.loans)), h("td", {}, rupees(g.overdue)), h("td", {}, rupees(g.left)), h("td", {}, h("progress", { max: 1, value: share(g.left, t.left), "aria-hidden": "true" }), percent(share(g.left, t.left))));
  show("#groups", line("not late", { loans: t.open - t.late, overdue: 0, left: t.left - late }), t.groups.map((g) => line(NAMES[g.group], g, g.loans ? g.group : "")), h("tr", { class: "sum" }, h("td", {}, "all open loans"), h("td", {}, n(t.open)), h("td", {}, rupees(t.overdue)), h("td", {}, rupees(t.left)), h("td", {}, percent(t.left ? 1 : 0))));
}
async function page(more) {
  const late = $("#which").value !== "all", s = await api(`${L}?limit=100${which()}${more ? `&after=${encodeURIComponent(from)}` : ""}`), t = s.totals; from = s.next ?? ""; now = s.now; $("#clock").textContent = time(now);
  const figure = (v, name, c = "") => h("div", {}, h("dd", { class: c }, v), h("dt", {}, name));
  show("#numbers", figure(n(t.open), "open loans"), figure(rupees(t.left), "still to pay"), figure(n(t.late), "late by your dates", t.late ? "bad" : ""), figure(rupees(t.overdue), "overdue", t.overdue ? "bad" : ""), figure(percent(share(t.groups.slice(1).reduce((x, g) => x + g.left, 0), t.left)), "on loans over 30 days late"), figure(n(t.connected), "machines connected")); groups(t);
  const rows = s.loans.map(row); if (more) $("#rows").append(...rows); else show("#rows", rows.length ? rows : h("tr", {}, h("td", { colspan: 8 }, late ? "Nobody is late here." : "No loan yet. Load a list, or take the example.")));
  $("#more").hidden = !s.next;
}
const S = `/shared#room=${room}&key=${key}${second ? `&second=${second}` : ""}`; $("#shared").href = S;
const refresh = async () => { await page(false); const { twice } = await api(`/api/rooms/${room}/shared`); $("#twice").hidden = !twice.length; $("#twice").replaceChildren(`${`${twice.length} ${twice.length === 1 ? "battery" : "batteries"}`} in your book ${twice.length === 1 ? "is" : "are"} with another lender too. `, h("a", { href: S }, "Look at them in the shared register")); };
// The whole list on show, not only the lines on the screen, so that the lender can put it next to their own sheet. Amounts are in rupees.
$("#csvlate").onclick = guard("#say2", async () => {
  const all = []; for (let next = ""; next !== null;) { const s = await api(`${L}?limit=500${which()}${next ? `&after=${encodeURIComponent(next)}` : ""}`); all.push(...s.loans); next = s.next; }
  const text = [["loan", "machine", "driver", "days late", "group", "overdue", "still to pay", "days not counted"], ...all.map((l) => [l.loan, l.machine, l.driver, l.daysLate, l.group ? `${NAMES[l.group]} days` : "not late", l.overdue / 100, l.left / 100, l.excused])].map((r) => r.map(cell).join(",")).join("\r\n");
  h("a", { href: URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv" })), download: "mohar-loans.csv" }).click(); $("#say2").textContent = `${many(all.length, "loan")} in the file.`; $("#say2").className = "say ok";
});
$("#more").onclick = guard("#say2", () => page(true)); $("#which").onchange = guard("#say2", refresh);
await guard("#say2", async () => { show("#area", (await api(`/api/rooms/${room}/finance`)).areas.map((a) => h("option", {}, a))); await refresh(); })();
