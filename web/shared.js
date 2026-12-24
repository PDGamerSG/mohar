// The shared register: invite a lender, answer their questions, and see which batteries two lenders finance.
import { h, $, show, api, guard, room, key, staff, time } from "/app.js";
if (!room || !(key || staff)) location.replace("/business");
const S = `/api/rooms/${room}/shared`, second = new URLSearchParams(location.hash.slice(1)).get("second"), KEEP = `mohar-second-lender-${room}`, BATTERY = "DL-ER-0602";
const say = (t, c = "ok") => { $("#say").textContent = t; $("#say").className = `say ${c}`; };
/** A request in the name of the second lender. Returns the refusal as text, because here a refusal is the point. */
async function as(who, path, body) { const r = await fetch(`/api/rooms/${who.room}${path}`, { method: "POST", headers: { "x-mohar-key": who.consoleKey, "content-type": "application/json" }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); return { ok: r.ok, why: j.error ?? "", ...j }; }
let drawn = "";
function draw(s) {
  const sig = JSON.stringify([s.member, s.lenders, s.questions, s.asked, s.twice]); if (sig === drawn) return; drawn = sig;
  $("#state").textContent = !s.member ? "You are not in a register yet. Invite a lender to start one, or join with an invitation." : s.lenders === 1 ? "You are the only lender so far." : `${s.lenders} lenders are in this register.`; $("#join").hidden = s.member;
  const answer = (machine, open) => guard("#say", async () => { draw(await api(`${S}/answer`, { machine, open })); say(open ? `${machine}: the other lender will be refused.` : `${machine} is free for others now.`); });
  show("#questions", s.questions.length && h("h3", {}, "Questions for you"), s.questions.map((q) => h("div", { class: "app" }, h("p", {}, h("b", {}, q.machine), ": another lender wants to finance it. ", q.answer === "yes" ? "You said that your loan is still open." : q.answer === "no" ? "You said that your loan is not open." : "Is your loan still open?"), q.answer === "no" ? null : h("div", { class: "row" }, q.answer ? null : h("button", { class: "main", onclick: answer(q.machine, true) }, "Yes, still open"), h("button", { onclick: answer(q.machine, false) }, "No, not open any more")))));
  show("#twice", s.twice.length && h("h3", {}, "Financed twice"), s.twice.length && h("ul", { class: "checks" }, s.twice.map((t) => h("li", { class: "no" }, `${t.machine}${t.loan ? `, your loan ${t.loan}` : ""}: another lender has an open loan on it too${t.how === "connected" ? ", and the battery proved itself to them" : ", in their book"}.`))));
  show("#asked", s.asked.length && h("h3", {}, "You asked"), s.asked.length && h("ul", { class: "checks" }, s.asked.map((a) => h("li", { class: a.answer === "yes" ? "no" : a.answer === "no" || s.now >= a.until ? "yes" : "maybe" }, `${a.machine}: ${a.answer === "yes" ? "their loan is still open." : a.answer === "no" ? "their loan is not open. You can go on." : s.now >= a.until ? "no answer for two days. You can go on." : `no answer yet. You can go on after ${time(a.until)}.`}`))));
}
const refresh = async () => draw(await api(S));
$("#invite").onclick = guard("#say", async () => { const { code } = await api(`${S}/invite`, {}); $("#code").hidden = false; $("#code").replaceChildren("Give this to one lender. It works once, for one day: ", h("code", {}, code)); await refresh(); });
$("#join").onsubmit = (e) => { e.preventDefault(); guard("#say", async () => { draw(await api(`${S}/join`, { code: new FormData(e.target).get("code") })); say("You are in the register."); })(); };

let other = null; try { other = JSON.parse(sessionStorage.getItem(KEEP)); } catch { /* start again */ }
const step = (text, ok = null) => $("#steps").append(h("li", { class: ok === false ? "bad" : ok ? "ok" : "" }, text));
/** The same for this lender, whose person may be signed in with an account. */
const own = (path, body) => (staff ? api(`/api/rooms/${room}${path}`, body).then((j) => ({ ok: true, why: "", ...j }), (e) => ({ ok: false, why: e.message })) : as({ room, consoleKey: key }, path, body));
const theirs = () => { if (!other) return; $("#try").textContent = "Let the second lender try again"; $("#theirs").hidden = false; $("#theirs").replaceChildren(h("a", { href: `/finance#room=${other.room}&key=${other.consoleKey}&second=${other.secondKey}`, target: "_blank" }, "Open the second lender's desk")); };
$("#try").onclick = guard("#say", async () => {
  if (!other) {
    $("#steps").replaceChildren();
    const mine = await own("/loans", { loans: [{ loan: "TWICE-1", machine: BATTERY, driver: "Suresh Kumar", total: 7200000, instalment: 450000, every: "month", firstDue: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10), paid: 0 }] });
    step(mine.added || mine.same || !mine.problems ? `Your book has loan TWICE-1 on ${BATTERY}.` : `Your book: ${mine.problems[0].reasons[0].why}`);
    const { code } = await api(`${S}/invite`, {}), r = await fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), made = await r.json(); if (!r.ok) throw new Error(made.error ?? "The second lender could not be made.");
    const j = await as(made, "/shared/join", { code }); if (!j.ok) throw new Error(j.why); other = made; try { sessionStorage.setItem(KEEP, JSON.stringify(made)); } catch { /* works until the page closes */ }
    step("A second lender joined your register."); theirs();
  }
  const a = await as(other, "/finance", { pack: BATTERY, driver: "Suresh Kumar", area: "Dwarka", rupees: 72000, rent: 350 });
  step(a.ok ? `Second lender: ${BATTERY} is written down as ${a.id}. Next come the battery's proof, the driver and a second person.` : `Second lender, refused: ${a.why}`, a.ok); await refresh();
});
theirs(); await guard("#say", refresh)(); setInterval(() => document.hidden || refresh().catch(() => {}), 4000);
