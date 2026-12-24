// The studio: turns a plain form into a safety profile, asks the real C code whether it is acceptable, and tests firmware against it.
import { h, $, show, api, guard } from "/app.js";
import { picture } from "/art.js";
import { loadAgent, obeysAnyone } from "/agent-host.js";
import { conform } from "/conform.js";

const BLIND = 0x7fffffff, f = $("#form").elements, agent = await loadAgent(await (await fetch("/agent.wasm")).arrayBuffer());
// The numbers in these examples are our own choices for a demo. No standard sets them.
const PRESETS = {
  "E-rickshaw": { busyWord: "carrying passengers", activity: 0.5, amps: 3, rest: 2, inUse: 30, open: "10:00", close: "17:00", notice: 48, workdays: false, limit: "stop" },
  "Delivery scooter": { busyWord: "on a delivery", activity: 1, amps: 2, rest: 5, inUse: 30, open: "10:00", close: "17:00", notice: 48, workdays: false, limit: "stop" },
  "Cargo loader": { busyWord: "carrying goods", activity: 0.5, amps: 4, rest: 15, inUse: 0, open: "11:00", close: "16:00", notice: 72, workdays: true, limit: "slow" },
  "School van": { busyWord: "carrying children", activity: 0.5, amps: 4, rest: 60, inUse: 0, open: "10:00", close: "12:00", notice: 96, workdays: true, limit: "stop" },
  "E-ambulance": { busyWord: "on duty", activity: 0.1, amps: 0.1, rest: 10, inUse: 0, open: "10:00", close: "17:00", notice: 48, workdays: true, limit: "never" },
  "A harsh lender's wish": { busyWord: "running", activity: 1, amps: 3, rest: 0, inUse: 0, open: "00:00", close: "23:30", notice: 1, workdays: false, limit: "stop" },
};
const WHY = ["", "“In use” needs a reading above zero.", "The battery must rest at least 2 minutes, and at most a day, before a stop starts.", "While the user has not finished, choose “never”, or a rest that is at least 30 minutes and not shorter than the normal rest.",
  "A stop may start only between 10:00 and 17:00, when help can be reached.", "The notice must be at least 48 hours, and at most 30 days.", "A battery with no sensor cannot tell when it is in use. It may be stopped only in a window of at most 4 hours, and never on a Sunday."];
const secs = (t) => { const [a, b] = t.split(":").map(Number); return (a || 0) * 3600 + (b || 0) * 60; }, num = (v) => Math.max(0, Math.min(BLIND - 1, Math.round(Number(v) || 0)));
const read = () => ({
  title: f.title.value.trim(), busyWord: f.busyWord.value.trim(),
  profile: { busyActivity: f.activity.value.trim() ? num(Number(f.activity.value) * 10) : BLIND, busyMa: f.amps.value.trim() ? num(Number(f.amps.value) * 1000) : BLIND, rest: num(f.rest.value * 60), restInUse: num(f.inUse.value * 60), open: secs(f.open.value), close: secs(f.close.value), notice: num(f.notice.value * 3600), workdays: f.workdays.checked, mayLimit: f.limit.value !== "never", onlySlower: f.limit.value === "slow" },
});
function fill(name) {
  const p = PRESETS[name]; f.title.value = name === "A harsh lender's wish" ? "Delivery scooter" : name;
  for (const k of ["busyWord", "activity", "amps", "rest", "inUse", "open", "close", "notice"]) f[k].value = p[k];
  f.workdays.checked = p.workdays; f.limit.value = p.limit;
  for (const b of $("#presets").children) b.setAttribute("aria-pressed", b.textContent === name);
  update();
}
const hour = (s) => { const x = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return `${x % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${x < 12 ? "am" : "pm"}`; };
const long = (s) => (s % 86400 === 0 ? `${s / 86400} day${s === 86400 ? "" : "s"}` : s % 3600 === 0 ? `${s / 3600} hour${s === 3600 ? "" : "s"}` : `${Math.round(s / 60)} minutes`);
let stale = true;
function update() {
  const { title, busyWord, profile: p } = read(), what = p.onlySlower ? "slow-down" : "stop", fault = agent.fault(p), w = 480, x = (s) => 10 + (s / 86400) * (w - 20);
  $("#rules").hidden = !p.mayLimit; $("#name").textContent = title || "Your battery";
  show("#pic", picture("battery", { on: true, moving: false, sealed: true, label: title || "A battery" }));
  show("#band", h("svg", { viewBox: `0 0 ${w} 62`, role: "img", "aria-label": p.mayLimit && !fault ? `A ${what} may start between ${hour(p.open)} and ${hour(p.close)}` : "No stop is possible" }, h("rect", { class: "day", x: 10, y: 6, width: w - 20, height: 26, rx: 3 }), !fault && p.mayLimit && h("rect", { class: "may", x: x(p.open), y: 6, width: x(p.close) - x(p.open), height: 26 }), (fault || !p.mayLimit) && h("text", { class: "none", x: w / 2, y: 24 }, "No stop is possible at any hour"), ...[0, 6, 12, 18, 24].map((t) => h("text", { x: Math.min(w - 24, Math.max(24, x(t * 3600))), y: 52 }, t === 24 ? "12 am" : hour(t * 3600)))));
  $("#plain").textContent = fault ? "Below the safety floor, so the battery would not use these rules. It would never stop at all." : !p.mayLimit ? "This battery has no stop command. Nobody can switch it off from far away, whatever is owed."
    : `${p.onlySlower ? "It keeps working whatever is owed, only slower. A slow-down" : "A stop"} needs two signatures and ${long(p.notice)}' notice. It starts only between ${hour(p.open)} and ${hour(p.close)}${p.workdays ? ", never on a Sunday," : ","} and only after the battery has rested for ${long(p.rest)}. While the user has not finished (${busyWord || "in use"}), ${p.restInUse ? `it must rest ${long(p.restInUse)} first` : "it never starts"}.`;
  $("#start").textContent = `A ${what} may start`; $("#fault").textContent = fault ? WHY[fault] : ""; $("#fault").className = `say ${fault ? "bad" : ""}`;
  $("#add").disabled = $("#save").disabled = $("#run").disabled = !!fault || title.length < 2 || busyWord.length < 2;
  if (!stale) { stale = true; $("#report").hidden = true; $("#verdict").textContent = "The rules changed. Run the test again."; $("#verdict").className = "verdict"; show("#rows"); }
}
show("#presets", ...Object.keys(PRESETS).map((n) => h("button", { type: "button", onclick: () => fill(n) }, n)));
$("#form").oninput = () => { for (const b of $("#presets").children) b.setAttribute("aria-pressed", false); update(); }; $("#form").onsubmit = (e) => e.preventDefault();
$("#save").onclick = () => { const m = read(), a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(m, null, 2)], { type: "application/json" })), download: `${m.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "battery"}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
let fleet = null, last = null;
/** One page a person can read and print. It names what was tested and says what it is not. */
$("#report").onclick = () => {
  const r = last, d = document.implementation.createHTMLDocument(`Self-test report: ${r.title}`), at = r.at.toLocaleString("en-IN"), groups = Object.groupBy(r.rows, (x) => x.group);
  d.head.append(h("meta", { charset: "utf-8" }), h("style", {}, "body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#24105c}h1{margin:0}h2{font-size:19px;margin:24px 0 6px}li{margin:4px 0}.no{color:#b3241d;font-weight:600}pre{background:#f1ecfd;padding:12px;white-space:pre-wrap}"));
  d.body.append(h("h1", {}, `${r.title}: ${r.passed ? "passed" : "failed"}`), h("p", {}, `${r.checks - r.failed} of ${r.checks} checks passed on ${at}. Firmware tested: ${r.firmware}.`), h("p", {}, "This is a self-test report, not a certificate. It shows that this firmware kept to the declared rules in simulated time. It cannot show that the sensors tell the truth, that the radio is safe, or that a law allows the stop."),
    ...Object.entries(groups).flatMap(([g, l]) => [h("h2", {}, g), h("ul", {}, l.map((x) => h("li", { class: x.ok ? "" : "no" }, `${x.ok ? "Passed" : "Failed"}: ${x.what}. ${x.saw}`)))]), h("h2", {}, "Declared rules"), h("pre", {}, JSON.stringify(r.profile, null, 2)));
  const a = h("a", { href: URL.createObjectURL(new Blob([`<!doctype html>${d.documentElement.outerHTML}`], { type: "text/html" })), download: `self-test-${r.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$("#add").onclick = guard("#asay", async () => {
  $("#asay").className = "say"; $("#asay").textContent = "Building it…"; fleet ??= await api("/api/rooms", {});
  const res = await fetch(`/api/rooms/${fleet.room}/machines`, { method: "POST", headers: { "content-type": "application/json", "x-mohar-key": fleet.consoleKey }, body: JSON.stringify(read()) }), j = await res.json();
  if (!res.ok) throw new Error(j.error);
  show("#asay", `${j.id} is running and three days late. `, h("a", { href: `/console#room=${fleet.room}&key=${fleet.consoleKey}&guardian=${fleet.guardianKey}&second=${fleet.secondKey}&pick=${j.id}`, target: "_blank" }, "Open it in the lender console"), " and try to stop it.");
});
$("#fw").onchange = update;
$("#run").onclick = guard("#verdict", async () => {
  const kind = $("#fw").value, groups = {}, { profile } = read(), fault = agent.fault(profile); show("#rows"); $("#verdict").className = "verdict";
  // The battery refuses such rules, so a test against them would fail good firmware.
  if (fault) throw new Error(`Not tested, because the battery would refuse these rules. ${WHY[fault]}`);
  $("#verdict").textContent = "Testing…";
  const r = await conform(profile, kind === "anyone" ? obeysAnyone : () => agent.machine({ careless: kind === "careless" }), (x) => {
    const g = (groups[x.group] ??= (() => { const l = h("ul", { class: "checks" }); $("#rows").append(h("div", {}, h("h3", {}, x.group), l)); return l; })());
    g.append(h("li", { class: x.ok ? "yes" : "no" }, `${x.what}. `, h("span", { class: x.ok ? "soft" : "bad" }, x.saw)));
  });
  stale = false; last = { ...r, title: read().title, firmware: $("#fw").selectedOptions[0].textContent, at: new Date() }; $("#report").hidden = false; $("#verdict").textContent = r.passed ? `Passed all ${r.checks} checks` : `Failed ${r.failed} of ${r.checks} checks`; $("#verdict").className = `verdict ${r.passed ? "ok" : "bad"}`;
});
fill("E-rickshaw");
