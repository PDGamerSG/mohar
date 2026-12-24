// The people at a lender: turning accounts on, inviting, signing in, and who did what.
// The key of a person is made in their own browser and cannot be read out. This page never sees a password, because there is none.
import { h, $, show, api, guard, room, key, staff, time, rupees } from "/app.js";
import { openKey } from "/keys.js";

if (!room) location.replace("/business");
const S = `/api/rooms/${room}/staff`, KEEP = `mohar-staff-${room}`, q = new URLSearchParams(location.hash.slice(1)), ROLES = ["officer", "approver", "reader", "manager"];
const plain = async (path, body) => { const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...(key && { "x-mohar-key": key }) }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`); return j; };
/** Who signed in on this browser. Only names: the keys stay where no page can read them. */
const here = () => { try { return JSON.parse(localStorage.getItem(KEEP)) ?? []; } catch { return []; } }, keep = (p) => { try { localStorage.setItem(KEEP, JSON.stringify([...here().filter((x) => x.id !== p.id), { id: p.id, name: p.name, role: p.role }])); } catch { /* a private window */ } };
const enter = (id) => { history.replaceState(null, "", `/staff#room=${room}&staff=${id}`); location.reload(); };
const done = (text) => { $("#say").textContent = text; $("#say").className = "say ok"; };
const prove = async (keyName, id) => { const k = await openKey(keyName); return { k, body: { key: k.key, proof: await k.sign(`MOHAR-STAFF:${JSON.stringify([room, id, k.key])}`) } }; };
const keys = () => new Promise((yes, no) => { const r = indexedDB.open("mohar-keys", 1); r.onupgradeneeded = () => r.result.createObjectStore("keys"); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
const FIRST = `staff:${room}:first`;
/** Turns accounts on. If the answer gets lost, the same key asks again on the next visit and gets the same account. */
async function begin(name) { const p = await prove(FIRST, "first"), me = await plain(`${S}/start`, { name, ...p.body }); keep(me); await rename(FIRST, `staff:${room}:${me.id}`); enter(me.id); }
const begun = async () => { const db = await keys(), n = await new Promise((yes, no) => { const g = db.transaction("keys").objectStore("keys").count(FIRST); g.onsuccess = () => yes(g.result); g.onerror = () => no(g.error); }); db.close(); return n > 0; };
/** The first person has no number yet, so the key moves to its number right after the server gave one. */
async function rename(from, to) { const db = await keys(); await new Promise((yes, no) => { const t = db.transaction("keys", "readwrite"), s = t.objectStore("keys"), g = s.get(from); g.onsuccess = () => { s.put(g.result, to); s.delete(from); }; t.oncomplete = yes; t.onerror = () => no(t.error); }); db.close(); }

// ---- before anybody signed in ----
function turnOn() {
  $("#head").textContent = "Who did what?"; $("#lede").textContent = "Today everybody at this lender shares one link, so the log cannot say who asked for a stop. With staff accounts each person signs in on their own device.";
  show("#view", h("section", {}, h("h2", {}, "Turn on staff accounts"), h("p", {}, "You become the first manager. The shared link of this lender then stops for good, so keep this browser, and add a second manager soon."),
    h("form", { onsubmit: (e) => { e.preventDefault(); const name = new FormData(e.target).get("name"); guard("#say", async () => { await begin(name); })({ currentTarget: e.submitter }); } },
      h("label", {}, "Your name", h("input", { name: "name", required: true, minlength: 3, maxlength: 40, autocomplete: "name", placeholder: "Meera Joshi" })), h("button", { class: "main" }, "Turn on and sign in"))));
}
// ---- an invitation ----
async function invited(id, code) {
  $("#head").textContent = "Sign in on this device"; $("#lede").textContent = "This device makes a key of its own. There is no password to remember, and nothing to type next time.";
  const p = await plain(`${S}/${id}/open`, { code });
  show("#view", h("section", {}, h("h2", {}, `Are you ${p.name}?`), h("p", {}, `You were invited as ${p.role}. Everything you do for this lender will be written down under your name.`),
    h("div", { class: "row" }, h("button", { class: "main", onclick: guard("#say", async () => { const { body } = await prove(`staff:${room}:${id}`, id); keep(await plain(`${S}/${id}/join`, { code, ...body })); enter(id); }) }, "Yes, sign me in"), h("p", { class: "soft" }, "If not, close this page. The invitation is for one person."))));
}
/** Accounts are on, but nobody is signed in with this link. */
function outside() {
  const l = here(); $("#head").textContent = "Sign in with your own account"; $("#lede").textContent = "This lender uses staff accounts, so a shared link opens nothing any more.";
  show("#view", h("section", {}, h("h2", {}, l.length ? "Who are you?" : "This browser has no account here"), l.length ? h("ul", { class: "here" }, l.map((p) => h("li", {}, h("button", { onclick: () => enter(p.id) }, `${p.name}, ${p.role}`)))) : h("p", {}, "Ask a manager of this lender for an invitation, and open it on this device.")));
}

// ---- signed in ----
const link = (id, code) => `/staff#room=${room}&invite=${id}&code=${code}`;
async function hand(p, code, again) {
  const path = link(p.id, code), r = await fetch("/api/qr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }), svg = r.ok && new DOMParser().parseFromString(await r.text(), "image/svg+xml").documentElement, box = $("#code");
  show("#code", h("h2", {}, again ? `A new device for ${p.name}` : `Invitation for ${p.name}`), h("p", {}, again ? "The old device stopped working just now." : "It works once, for one day."), svg && h("div", { class: "qr" }, document.importNode(svg, true)), h("p", {}, `${p.name} scans this with their own phone, or opens the link on their computer. Nobody else should see it.`),
    h("div", { class: "row" }, h("button", { class: "main", onclick: guard("#say", async () => { await navigator.clipboard.writeText(location.origin + path); done("The link is copied."); box.close(); }) }, "Copy the link"), h("a", { class: "button", href: path, target: "_blank" }, `Play ${p.name.split(" ")[0]} here`), h("button", { onclick: () => box.close() }, "Close")));
  box.showModal();
}
const seen = (p) => { if (p.status === "ended") return "Account ended"; if (p.status === "invited") return "Invited, not signed in"; const m = Math.floor((Date.now() / 1000 - p.seen) / 60); return m < 2 ? "Here now" : m < 60 ? `Here ${m} minutes ago` : m < 1440 ? `Here ${Math.floor(m / 60)} hours ago` : `Last here ${time(p.seen)}`; };
let list, one = "";
function people({ me, people: all }) {
  const boss = me.role === "manager", alone = all.filter((p) => p.role === "manager" && p.status === "active").length === 1;
  const change = (p, what, body, text) => guard("#say", async () => { const r = await api(`${S}/${p.id}/${what}`, body); await refresh(); r.code ? await hand(p, r.code, true) : done(text + (r.links ? " Technicians and cash agents need new links, because this person had one." : "")); });
  const end = (p) => { let sure = false; return (e) => { if (!sure) { sure = true; e.currentTarget.textContent = `Really end it for ${p.name.split(" ")[0]}?`; return; } change(p, "end", {}, `${p.name} is signed out for good. The log keeps the name.`)(e); }; };
  return h("section", {}, h("h2", {}, "People"), boss && alone && h("p", { class: "warn" }, "You are the only manager. If you lose this device, nobody can get in. Add a second manager."),
    h("table", { class: "people" }, h("thead", {}, h("tr", {}, ...["Name", "Role", "Device", boss && ""].filter((x) => x !== false).map((x) => h("th", {}, x)))), h("tbody", {}, all.map((p) => h("tr", { class: p.status === "ended" ? "ended" : "" }, h("td", {}, h("b", {}, p.name + (p.id === me.id ? " (you)" : "")), h("span", { class: "num" }, p.id)),
      h("td", {}, boss && p.status !== "ended" ? h("select", { "aria-label": `Role of ${p.name}`, onchange: (e) => change(p, "role", { role: e.target.value }, `${p.name} is ${e.target.value} now.`)(e).then(refresh) }, ROLES.map((r) => h("option", { value: r, selected: r === p.role }, r))) : p.role), h("td", {}, seen(p)),
      boss && h("td", {}, p.status !== "ended" && h("div", { class: "row" }, h("button", { onclick: change(p, "device", {}) }, p.status === "invited" ? "New invitation" : "Lost device"), h("button", { onclick: end(p) }, "End account"))))))),
    boss && h("form", { class: "add", onsubmit: (e) => { e.preventDefault(); const f = e.target, d = new FormData(f), name = d.get("name").trim(); guard("#say", async () => { const r = await api(S, { name, role: d.get("role") }); await refresh(); await hand({ id: r.id, name }, r.code, false); })({ currentTarget: e.submitter }); } },
      h("label", {}, "Add a person", h("input", { name: "name", required: true, minlength: 3, maxlength: 40, autocomplete: "off", placeholder: "Asha Verma" })), h("label", {}, "Role", h("select", { name: "role" }, ROLES.map((r) => h("option", {}, r)))), h("button", { class: "main" }, "Invite")));
}
const LIMIT = { SCHEDULE_PAUSE: "a stop", LIMP: "a speed cap", NO_CHARGE: "a charging block", CANCEL_PAUSE: "lifting the limits", ADD_CREDIT: "more paid days", SET_CREDIT: "a new paid date", RELEASE: "the end of lender control", CLEAR_TAMPER: "the end of a removal alarm", ROTATE_KEY: "a new key", OFFER_FIRMWARE: "new firmware" };
const what = (a) => LIMIT[a] ?? String(a ?? "an order").toLowerCase().replaceAll("_", " ");
const WORDS = {
  "staff.started": () => "Turned on staff accounts", "staff.invited": (d, n) => `Invited ${d.name} as ${d.role}`, "staff.joined": () => "Signed in on a new device", "staff.role": (d, n) => `Changed ${n(d.id)} from ${d.from} to ${d.to}`, "staff.new-device": (d, n) => `Gave ${n(d.id)} a new invitation`, "staff.ended": (d, n) => `Ended the account of ${n(d.id)}`,
  "decision.allowed": (d) => `Asked for ${what(d.action)}. The rules allowed it`, "decision.refused": (d) => `Asked for ${what(d.action)}. The rules refused it`, sealed: (d) => `The order for ${what(d.action)} was sealed`,
  "finance.applied": (d) => `Wrote down a loan application of ${rupees(d.principal)}, ${d.id}`, "finance.approved": (d) => `Approved the loan application ${d.id}`, "finance.refused": (d) => `Refused the loan application ${d.id}`, "loans.imported": () => "Loaded a list of loans", "loan.paid": () => "Entered a payment",
  "fleet.frozen": () => "Took every planned stop back", "fleet.unfrozen": () => "Allowed new stops again", "appeal.answered": () => "Answered a driver's objection", "location.exact": () => "Saw the exact place", "phone.replaced": () => "Gave the driver a new phone link", "cash.settled": () => "Took cash from an agent", "papers.given": () => "Gave back the papers", "theft.file": () => "Made a file for the police", "rollout.started": () => "Started new battery software", "shared.invited": () => "Invited a lender to the shared register", "shared.joined": () => "Joined a shared register", "machine.declared": () => "Added a battery type", "device.added": () => "Added a separate device", "link.given": (d) => `Took the link for the ${{ technician: "technicians' phones", collector: "cash agents' phones", driver: "driver's phone", hired: "hired driver's phone" }[d.to]}`, "links.renewed": () => "The links of technicians and cash agents were renewed",
};
async function log() {
  const { rows } = await api(`${S}/log${one ? `?who=${one}` : ""}`), name = (id) => list.people.find((p) => p.id === id)?.name ?? id;
  show("#did", rows.length ? rows.map((r) => h("li", {}, h("time", {}, time(r.at)), h("b", {}, r.name ?? r.who), h("span", {}, `${(WORDS[r.kind] ?? (() => { const t = r.kind.replace(/[.-]/g, " "); return t[0].toUpperCase() + t.slice(1); }))(r.data ?? {}, name)}${r.pack ? `, battery ${r.pack}` : ""}.`))) : h("li", {}, "Nothing yet."));
}
async function refresh() {
  list = await api(S); const { me } = list; keep(me); $("#head").textContent = "Who did what?"; $("#lede").textContent = `You are ${me.name}, ${me.role}. ${me.role === "reader" ? "You can look at everything and change nothing." : "What you do here is written down under your name."}`;
  show("#view", h("section", {}, h("div", { class: "row" }, h("a", { class: "button main", href: `/console#room=${room}&staff=${staff}` }, "Open the lender console"), h("a", { class: "button", href: `/finance#room=${room}&staff=${staff}` }, "Open financing day"), here().length > 1 && h("a", { class: "button", href: `/staff#room=${room}` }, "Change person"))), people(list),
    h("section", {}, h("h2", {}, "What people did"), h("label", {}, "Show ", h("select", { onchange: (e) => { one = e.target.value; log().catch((x) => { $("#say").textContent = x.message; }); } }, h("option", { value: "" }, "everybody"), [...list.people, { id: "API", name: "Lender's software" }].map((p) => h("option", { value: p.id, selected: p.id === one }, p.name)))), h("ul", { class: "did", id: "did" })));
  await log();
}

await guard("#say", async () => {
  if (q.get("invite")) return invited(q.get("invite"), q.get("code") ?? "");
  if (staff) return refresh().catch((e) => { if (/not signed in|not signed with/.test(e.message)) return outside(); throw e; });
  if (key) { try { await api(S); return turnOn(); } catch (e) { if (!/staff accounts/.test(e.message)) throw e; if (await begun()) return begin("The same person"); } }
  outside();
})();
