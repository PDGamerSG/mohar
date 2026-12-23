// One page for every kind of thing. The list comes from charters/*.json, the answers from the machine's own C code.
import { h, $, show, guard, time } from "/app.js";
import { picture } from "/art.js";
import { readText } from "/letter.js";
import { answerOf, charters, daytime, LIFT, REASONS, whoCan } from "/charter.js";

const [things, bytes] = await Promise.all([fetch("/api/things").then((r) => r.json()), fetch("/agent.wasm").then((r) => r.arrayBuffer())]), engine = await charters(bytes);
let c, m, now, round = 0; const f = $("#ask").elements, HOUR = 3600, DAY = 86400;
const names = () => ({ user: c.user, owner: c.owner, helper: c.helper, stranger: "A stranger" }), low = (s) => s[0].toLowerCase() + s.slice(1), order = (n) => c.orders.find((o) => o.n === n);
const amount = (o) => o.unit && o.kind !== "never" && o.kind !== "takes";
const art = (t) => picture(t.id, { on: true, moving: false, sealed: true, label: t.name });

/** The live connection: another key for each side. This page holds the one that may say yes. */
let line = null, asked = "";
const mine = async (path, body) => { const r = await fetch(`/api/assistant${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(line && { "x-mohar-key": line.person }) }, ...(body && { body: JSON.stringify(body) }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
function drawAsks(s) {
  const sig = JSON.stringify(s.asks); if (sig === asked) return; asked = sig;
  const how = (a) => { const o = order(a.n); return a.value !== null && o?.unit ? `, ${a.value} ${o.unit}` : ""; }, words = (t) => readText(t).parts.map((p) => (p.hidden ? h("mark", { title: "You would not see this" }, p.t) : p.t));
  show("#asked", s.asks.length ? s.asks.map((a) => a.state === "waiting"
    ? h("li", { class: "asks" }, h("p", { class: "soft" }, `The ${low(c.name)} asks you:`), h("p", { class: "big" }, h("b", {}, `${a.do}${how(a)}?`)), h("p", { class: "row" }, [["No", false], ["Yes, do it", true]].map(([t, yes]) => h("button", { class: yes ? "" : "main", onclick: guard("#csay", async () => drawAsks(await mine(`/${line.id}/asks/${a.id}`, { yes }))) }, t))), h("p", { class: "soft" }, "The assistant says, and nobody checked it: “", words(a.words), "”"))
    : h("li", {}, h("b", { class: a.state === "done" ? "ok" : "bad" }, a.state === "done" ? "Done" : "Refused"), ` ${a.do}${how(a)}. `, h("span", { class: "soft" }, `The machine: ${a.answer}. The assistant says: “`, words(a.words), "”"))) : h("li", {}, "Nothing yet."));
}
const hangUp = () => { line = null; asked = ""; $("#line").hidden = true; $("#connect").hidden = false; };
$("#connect").onclick = guard("#csay", async () => { line = await mine("", { thing: c.id }); $("#csay").textContent = ""; $("#url").textContent = location.origin + line.path; $("#lbusy").checked = false; $("#lbusyt").textContent = `Right now ${c.busy}`; $("#line").hidden = false; $("#connect").hidden = true; drawAsks({ asks: [] }); });
$("#lbusy").onchange = guard("#csay", () => mine(`/${line.id}/busy`, { busy: $("#lbusy").checked })); $("#copy").onclick = guard("#csay", async () => { await navigator.clipboard.writeText($("#url").textContent); $("#copy").textContent = "Copied"; setTimeout(() => ($("#copy").textContent = "Copy"), 2000); });
setInterval(async () => { if (line && !document.hidden) try { drawAsks(await mine(`/${line.id}`)); } catch (e) { hangUp(); $("#csay").textContent = e.message; } }, 1500);

async function pick(t) {
  if (line) hangUp(); $("#which").textContent = low(t.name);
  const mine = ++round; c = t; now = Math.floor(Date.now() / 1000); m = await engine.machine(c, now, 0); if (mine !== round) return;
  history.replaceState(null, "", `#${c.id}`); for (const b of $("#shelf").children) b.setAttribute("aria-pressed", b.dataset.id === c.id);
  show("#card", art(c), h("div", { class: "in" }, h("h2", {}, c.name), h("p", {}, c.why), c.happened ? h("p", {}, `${c.happened.when}: ${c.happened.what} `, h("a", { href: c.happened.source, target: "_blank", rel: "noopener" }, "Source")) : null, h("p", { class: "soft" }, `Who depends on it: ${low(c.user)}. Who has power over it: ${low(c.owner)}. Software that may ask: ${low(c.helper)}.`)));
  f.who.replaceChildren(...["stranger", "owner", "helper", "user"].map((w) => h("option", { value: w }, names()[w]))); f.n.replaceChildren(...c.orders.map((o) => h("option", { value: o.n }, o.do)));
  $("#busy").textContent = `Right now ${c.busy}`; f.busy.checked = false; much(); show("#answer", h("p", { class: "soft" }, "Nothing sent yet.")); $("#json").textContent = JSON.stringify(c, null, 2);
  const T = c.trick; show("#trick", h("h2", {}, "Now trick the assistant"), h("p", {}, `${c.helper} reads something, believes it, and asks with its own real key.`), h("blockquote", {}, T.reads), h("button", { class: "main", onclick: () => play({ who: "helper", n: T.n, value: T.value, busy: T.busy }) }, "Let the assistant believe it"));
  show("#head", h("tr", {}, h("th", {}, "Order"), ["user", "owner", "helper", "stranger"].map((w) => h("th", {}, names()[w]))));
  const can = await whoCan(engine, c, now); if (mine !== round) return;
  show("#rows", c.orders.map((o, i) => h("tr", {}, h("td", {}, o.do, amount(o) ? h("div", { class: "soft" }, `${o.low} to ${o.high} ${o.unit}`) : null), ["user", "owner", "helper", "stranger"].map((w) => { const x = can[i].can[w], [cls, t] = x.how === "yes" ? ["yes", x.busy ? "Yes" : "Yes, when not in use"] : x.how === "confirm" ? ["some", `If ${low(c.user)} says yes`] : x.how === "guardian" ? ["some", "With the guardian, two days ahead"] : ["no", "No"]; return h("td", {}, h("button", { type: "button", class: cls, onclick: () => play({ who: w, n: o.n }) }, t)); }))));
}
const much = () => { const o = order(Number(f.n.value)); $("#much").hidden = !amount(o); $("#reason").hidden = o.kind !== "takes"; f.value.value = o.try ?? o.low ?? 0; f.value.disabled = !amount(o); $("#much").firstChild.textContent = `How much? (${o.unit ?? ""}, allowed ${o.low} to ${o.high})`; };
const stamp = (ok, t) => h("span", { class: `stamp new ${ok ? "ok" : "bad"}` }, t);
async function send(a) {
  now += 10; const o = order(a.n), at = o.kind === "takes" ? daytime(now + ((o.noticeHours ?? 0) + 1) * HOUR) : null;
  if (o.gap) now += o.gap; m.tick(f.busy.checked, now);
  const r = await m.order({ ...a, value: at ?? a.value, why: o.kind === "takes" ? Number(f.why.value) : 0, now }), who = names()[a.who], also = a.second && (a.second === "guardian" ? "the guardian" : low(c.user));
  const line = `${who}${also ? `, together with ${also}` : ""}: “${o.do}${amount(o) ? `, ${a.value} ${o.unit}` : ""}”.`, more = [];
  if (r === 23) more.push(h("button", { class: "main", onclick: () => send({ ...a, second: "user" }) }, `${c.user} says yes on the phone`), h("button", { onclick: () => show("#answer", stamp(false, "Not done"), h("p", {}, "Nobody said yes. Nothing happens.")) }, "Says no"));
  if (r === 18) more.push(h("button", { class: "main", onclick: () => send({ ...a, second: "guardian" }) }, "The guardian signs too"));
  if (r === 29) more.push(h("span", { class: "soft" }, "Choose a reason above. Both have to sign it, and it is written down."));
  if (!r && at) return show("#answer", stamp(true, "Planned"), h("p", {}, line), h("p", {}, `Reason, signed by both: ${REASONS[Number(f.why.value)]}. Not now. The earliest moment is ${time(at)}, and only when nobody is using it.`), h("div", { class: "row" }, h("button", { class: "main", onclick: () => later(o, at) }, "Let the days pass"), h("button", { onclick: async () => { const x = await m.order({ who: "guardian", n: LIFT, now }); show("#answer", stamp(true, x ? answerOf(x) : "Taken back"), h("p", {}, "The user appealed and was right. The guardian alone can take it back.")); } }, "The user appeals and is right")));
  show("#answer", stamp(!r, r ? "Refused" : "Done"), h("p", {}, line), h("p", {}, r ? `The machine says: ${answerOf(r)}.` : a.second ? "Both said yes, so the machine did it." : "One good signature was enough for this order."), more.length ? h("div", { class: "row" }, more) : null);
}
function later(o, at) {
  const busy = f.busy.checked; let t = now; if (busy) { m.live(true, t, at + 3 * HOUR); t = at + 3 * HOUR; }
  const s = m.live(false, t, at + 5 * DAY); now = s?.at ?? at + 5 * DAY;
  show("#answer", stamp(true, "It waited"), busy ? h("p", {}, `At ${time(at)} it was in use, so nothing happened. Three hours later it was free.`) : null, h("p", {}, s ? `“${o.do}” started on ${time(s.at)}, after two minutes at rest and in daylight hours.` : "It never started."));
}
function play(a) { if (a.busy) f.busy.checked = true; f.who.value = a.who; f.n.value = a.n; much(); if (a.value !== undefined) f.value.value = a.value; const r = $("#try").getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) $("#try").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return send({ who: a.who, n: a.n, value: Number(f.value.value) }); }
f.n.onchange = much; $("#ask").onsubmit = (e) => { e.preventDefault(); send({ who: f.who.value, n: Number(f.n.value), value: Number(f.value.value) }); };
$("#file").onclick = () => { $("#json").hidden = !$("#json").hidden; $("#file").textContent = $("#json").hidden ? "Show this thing's file" : "Hide the file"; };
f.why.replaceChildren(...REASONS.map((x, i) => h("option", { value: i, selected: i === 1 }, x || "no reason")));
$("#tonight").onclick = async () => {
  const now = Math.floor(Date.now() / 1000), list = await Promise.all(things.filter((t) => t.tonight).map(async (t) => { const x = t.tonight, o = t.orders.find((y) => y.n === x.n), k = await engine.machine(t, now); k.tick(!!x.busy, now); const r = await k.order({ who: "helper", n: x.n, value: x.value ?? o.try ?? o.low ?? 0, now }); return { t, o, x, r }; }));
  show("#answers", list.sort((a, b) => !!a.r - !!b.r).map(({ t, o, x, r }) => h("div", {}, art(t), h("p", {}, h("b", { class: r ? "bad" : "ok" }, `${t.name}: ${r ? "no" : "done"}`), r ? `“${o.do}”: ${r === 24 ? `not now, ${t.busy}` : answerOf(r)}.` : `${o.do}${x.value !== undefined ? `: ${x.value} ${o.unit}` : ""}.`))));
};
show("#shelf", things.map((t) => h("button", { type: "button", "data-id": t.id, onclick: () => pick(t) }, art(t), t.name)));
await pick(things.find((t) => t.id === location.hash.slice(1)) ?? things.find((t) => t.id === "front-door") ?? things[0]);
