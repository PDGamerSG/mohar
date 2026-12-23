// The guardian's desk. The link key comes from the guardian's own secret. What the machine says is checked here, in this browser.
import { h, $, show, api, guard, room, key, time, rupees } from "/app.js";
import { checkEvidence } from "/checks.js";
if (!room || !key) location.replace("/");
const G = `/api/rooms/${room}/guardian`, WHAT = { battery: "Battery", pump: "Water pump", meter: "Electricity meter", care: "Oxygen machine" };
const REASON = { paid: "I have already paid", amount: "The amount is wrong", agreed: "We agreed on more time", broken: "The machine does not work", other: "Something else", fault: "The machine is broken, so I cannot work", seized: "The authorities took my vehicle", ill: "I am ill or injured", family: "A death or an emergency in my family", stolen: "It was stolen, and is back" };
const AWAY = ["fault", "seized", "ill", "family", "stolen"], n = (d) => `${d} day${d === 1 ? "" : "s"}`;
$("#reg").href = `/register#room=${room}&key=${key}`;
const checked = {}; let s, drawn = "";
const say = (t, c = "") => { $("#say").textContent = t; $("#say").className = `say ${c}`; };
const late = (m) => { const d = Math.floor((s.now - m.creditUntil) / 86400); return d > 0 ? `${d} day${d === 1 ? "" : "s"} unpaid` : `Paid until ${time(m.creditUntil)}`; };
const machine = (m) => h("div", {}, h("h4", {}, "The machine says"), h("p", { class: "said" }, `${late(m)}. Power is ${m.on ? (m.limited ? "on, but limited" : "on") : "off"}.${m.noCharge ? " Charging is blocked." : ""}`), m.pauseAt && m.on ? h("p", {}, `A stop is planned for ${time(m.pauseAt)}.`) : null, h("p", { class: "soft" }, m.payments.length ? `Payments on record: ${m.payments.map((p) => `${rupees(p.amount)} on ${time(p.at)}`).join(", ")}.` : "No payment on record in this demo."), h("p", { class: "soft" }, m.warned.length ? `Last warning ${m.warned.at(-1).delivered ? "reached" : "did not reach"} the user on ${time(m.warned.at(-1).at)}.` : "No warning sent yet."),
  checked[m.id] ? h("p", { class: checked[m.id].ok ? "ok" : "bad" }, checked[m.id].text) : h("button", { onclick: guard("#say", async () => {
    const r = await checkEvidence(await api(`${G}/evidence/${m.id}`), s.registryKey), bad = r.checks.filter((c) => c.ok === false);
    checked[m.id] = { ok: !bad.length, text: bad.length ? `The lender's records do not hold: ${bad[0].what}.` : `The lender's records hold. ${r.checks.length} checks passed in this browser.` }; draw(true);
  }) }, "Check the lender's records"));
const head = (m) => h("h3", {}, `${m.user}, ${(m.title ?? WHAT[m.machine] ?? "Machine")} ${m.id}`);
const act = (path, body, done) => guard("#say", async () => { const r = await api(`${G}/${path}`, body()); say(done(r), "ok"); await refresh(true); });
/** "I cannot work": the question is not who is right, but how many days should not count. */
function away(a) {
  const m = a.machine; if (!m) return null; const box = h("textarea", { id: `why-${a.id}`, maxlength: 600 }), days = h("input", { id: `days-${a.id}`, type: "number", min: 1, max: 31, value: m.broken && a.reason === "fault" ? m.broken.days : a.days ?? 3 }), why = () => { if (box.value.trim().length < 3) throw new Error("Write the reason first. Both sides will read it."); return box.value.trim(); };
  return h("div", { class: "case" }, head(m), h("p", { class: "soft" }, `Asked ${time(a.at)} for ${n(a.days ?? 3)}. Nobody can stop this machine until you decide.`), h("div", { class: "sides" }, h("div", {}, h("h4", {}, "The user says"), h("p", { class: "said" }, `${REASON[a.reason]}.`), a.words ? h("p", {}, a.words) : null), machine(m),
    h("div", {}, h("h4", {}, a.reason === "stolen" ? "The theft" : "The repair"), a.reason === "stolen" && m.stolen ? h("p", {}, `Reported ${time(m.stolen.at)}, back ${time(m.stolen.backAt)}. ${m.stolen.fir ? `Police number ${m.stolen.fir}.` : "No police number."} Seen at ${m.stolen.seen.length} station(s).`) : h("p", {}, !m.broken ? "No fault was reported." : m.broken.repaired ? `Reported ${time(m.broken.since)}, repaired ${time(m.broken.repaired)}.` : `Reported ${time(m.broken.since)}. Not repaired yet.`), h("p", { class: "soft" }, `Days that did not count so far: ${m.excused}.`), a.answer ? h("p", {}, `The lender says: ${a.answer.words}`) : null)),
    h("label", { for: box.id }, "Your reason, which both sides will read"), box, h("label", { for: days.id }, "Days that do not count"), days,
    h("div", { class: "row" }, h("button", { class: "yes", onclick: act(`appeals/${a.id}`, () => ({ favour: "user", why: why(), days: Number(days.value) }), () => "Granted. These days do not count, and the contract ends later.") }, "Grant the days"), h("button", { disabled: !a.answer, onclick: act(`appeals/${a.id}`, () => ({ favour: "lender", why: why() }), () => "Refused. Rent goes on as before.") }, "Refuse"), a.answer ? null : h("span", { class: "soft" }, "You can refuse only after the lender has answered.")));
}
function appeal(a) {
  if (AWAY.includes(a.reason)) return away(a);
  const m = a.machine; if (!m) return null; const box = h("textarea", { id: `why-${a.id}`, maxlength: 600 }), why = () => { if (box.value.trim().length < 3) throw new Error("Write the reason first. Both sides will read it."); return box.value.trim(); };
  return h("div", { class: "case" }, head(m), h("p", { class: "soft" }, `Opened ${time(a.at)}. ${a.protects ? "Nobody can stop this machine until you decide." : "This user lost an appeal in the last 30 days, so the lender may go on meanwhile."}`),
    h("div", { class: "sides" }, h("div", {}, h("h4", {}, "The user says"), h("p", { class: "said" }, `${REASON[a.reason]}.`), a.words ? h("p", {}, a.words) : null), machine(m), h("div", {}, h("h4", {}, "The lender says"), a.answer ? h("p", { class: "said" }, a.answer.words) : h("p", { class: "warn" }, "No answer yet."))),
    h("label", { for: box.id }, "Your reason, which both sides will read"), box,
    h("div", { class: "row" }, h("button", { class: "yes", onclick: act(`appeals/${a.id}`, () => ({ favour: "user", why: why() }), (r) => `Decided for the user. The machine is protected for two weeks.${r.compensation ? ` The lender credits ${rupees(r.compensation)}.` : ""}`) }, "The user is right"), h("button", { disabled: !a.answer, onclick: act(`appeals/${a.id}`, () => ({ favour: "lender", why: why() }), () => "Decided for the lender. A stop still needs its full notice and a safe moment.") }, "The lender is right"), a.answer ? null : h("span", { class: "soft" }, "You cannot decide for a lender who has not answered.")));
}
const ask = (a) => { const m = a.machine; return m && h("div", { class: "case" }, head(m), h("p", { class: "soft" }, `The lender asked for a ${({ LIMP: "milder limit", NO_CHARGE: "block on charging" })[a.action] ?? "stop"} on ${time(a.at)}. All automatic checks passed.`), h("div", { class: "sides" }, machine(m)), h("div", { class: "row" }, h("button", { class: "yes", onclick: act(`asks/${a.id}`, () => ({ agree: false, why: "" }), () => "Refused. Nothing happens to the machine.") }, "Refuse"), h("button", { onclick: act(`asks/${a.id}`, () => ({ agree: true }), (r) => (r.ok ? "Signed. The notice starts now, and the machine still waits for a safe moment." : `Not signed. ${r.checks.find((c) => !c.ok)?.detail ?? ""}`)) }, "Agree and sign"))); };
function draw(force) {
  const open = s.appeals.filter((a) => !a.ruling), sig = JSON.stringify([open.map((a) => [a.id, a.answer, a.machine?.on, a.machine?.pauseAt, a.machine?.broken]), s.areas.length, s.asks.map((a) => a.id), s.desk, s.appeals.length]);
  $("#clock").textContent = time(s.now); $("#desk").checked = s.desk; $("#count").textContent = `You signed for ${s.signedToday} of at most ${s.most} machines in the last 24 hours. ${s.desk ? "Requests wait below for you." : "Right now the automatic checks decide alone."}`;
  if (sig === drawn && !force) return;
  // Do not throw away a reason somebody is still typing.
  const typed = Object.fromEntries([...document.querySelectorAll("textarea, .case input")].map((t) => [t.id, t.value])), at = document.activeElement?.id; drawn = sig;
  show("#appeals", open.length ? open.map(appeal) : h("p", { class: "empty" }, "No open appeals. A user can appeal from their phone."));
  show("#asks", s.asks.length ? s.asks.map(ask) : h("p", { class: "empty" }, "Nothing is waiting."));
  show("#areas", s.areas.map((a) => h("li", {}, `${a.area === "everywhere" ? "Everywhere" : a.area}: ${a.why}, ${a.machines} machines protected until ${time(a.until)}.`)));
  const done = s.appeals.filter((a) => a.ruling); show("#done", done.length ? done.map((a) => h("li", {}, `${time(a.ruling.at)} ${a.machine?.user ?? ""} ${a.pack}: ${AWAY.includes(a.reason) ? (a.ruling.days ? `${n(a.ruling.days)} not counted.` : "days refused.") : `the ${a.ruling.favour} was right.`} ${a.ruling.why}`)) : h("li", {}, "Nothing yet."));
  for (const [id, v] of Object.entries(typed)) { const t = document.getElementById(id); if (t) t.value = v; } if (at) document.getElementById(at)?.focus();
}
async function refresh(force) { s = await api(G); draw(force); }
$("#area").onsubmit = (e) => { e.preventDefault(); guard("#say", async () => { const d = new FormData(e.target), r = await api(`${G}/area`, { area: d.get("area"), why: d.get("why"), days: Number(d.get("days")) }); say(`${r.machines} machines are protected.${r.waiting ? ` ${r.waiting} of them have no network and will hear it later.` : ""}`, "ok"); await refresh(true); })(); };
$("#desk").onchange = guard("#say", async () => { s = await api(`${G}/desk`, { on: $("#desk").checked }); draw(true); });
await guard("#say", () => refresh())(); if (s) show("#area select[name=area]", ["everywhere", ...s.places].map((x) => h("option", { value: x }, x === "everywhere" ? "Everywhere" : x))); setInterval(() => refresh().catch((e) => say(e.message, "bad")), 3000);
