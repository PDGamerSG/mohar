// The company's side. The key is made in this browser. The registry and the companies are played here; the signatures are real.
import { h, $, show, rupees, time } from "/app.js";
import { checkPassport, checkPermit } from "/checks.js";
import { caller, openKey, random } from "/keys.js";
import { T } from "/my-words.js";

const words = T.en, ABC = "abcdefghijkmnpqrstuvwxyz23456789", newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ABC[b % 32]).join("");
const EXAMPLES = [
  { name: "Yamuna Charging", kind: "charging", ask: { needs: ["charge"], wants: ["live"], hours: 24, most: 500_00, why: "Charging at Laxmi Nagar, plug 2" } },
  { name: "Okhla EV Garage", kind: "service", ask: { needs: ["live", "history"], wants: ["service"], hours: 24, most: 0, why: "Weak battery, brought in today" } },
  { name: "Neem Tree Motor Cover", kind: "insurance", ask: { needs: ["history", "theft"], wants: [], hours: 8760, most: 0, why: "New cover for one year" } },
  { name: "Naya Pahiya Loans", kind: "lender", ask: { needs: ["loan"], wants: ["history"], hours: 720, most: 0, why: "Offer to take over your loan" } },
  { name: "Lalten Motors", kind: "maker", ask: { needs: ["notice"], wants: ["history"], hours: 8760, most: 0, why: "Safety notices for this model" } },
  { name: "Fast EV Charge Helpdesk", kind: "charging", fake: true, ask: { needs: ["charge"], wants: [], hours: 24, most: 2000_00, why: "Pay now to keep your charger account" } },
];
const q = new URLSearchParams(location.hash.slice(1)); let f = { room: q.get("room"), key: q.get("key"), registry: q.get("registry"), ev: q.get("ev") ?? "DL-ER-0421" }, base, now, own = [], who = null, asked = null, permit = null, round = 0;
const send = async (path, body, headers = {}) => { const r = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...headers, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`); return j; };
const tell = (id, text = "", bad = false) => { $(id).textContent = text; $(id).className = `say ${bad ? "bad" : ""}`; }, act = (f, id = "#say") => async (e) => { e?.preventDefault?.(); const b = e?.submitter ?? e?.currentTarget; if (b) b.disabled = true; tell(id); try { await f(e); } catch (x) { tell(id, x.message, true); } finally { if (b) b.disabled = false; } };
const qr = async (at, path) => { const r = await fetch("/api/qr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }); if (!r.ok) throw new Error("The code could not be drawn."); $(at).innerHTML = await r.text(); $(at).classList.remove("old"); }; // drawn by our own server from our own link

/** Joins once. A company that is here already keeps its key and its entry. */
async function company(x) {
  if (x.call) return x;
  const k = await openKey(`company/${f.room}/${x.name}`), proof = await k.sign(`MOHAR-JOIN:${JSON.stringify([f.room, x.name, x.kind, k.key])}`); let c = await send(`${base}/companies`, { name: x.name, kind: x.kind, key: k.key, proof });
  if (!x.fake && !x.waits && c.status === "waiting") c = await check(c.id);
  return Object.assign(x, { k, id: c.id, status: c.status, call: caller(base, k, { "mohar-company": c.id }) });
}
const check = (id, status = "checked") => send(`${base}/companies/${id}/status`, { status }, { "x-mohar-key": f.registry });
function drawWho() {
  show("#who", [...EXAMPLES, ...own].map((x) => h("label", {}, h("input", { type: "radio", name: "who", value: x.name, ...(x === who && { checked: true }), onchange: act(() => choose(x)) }), x.name)));
  const w = who.status; show("#about", w === "checked" ? `${words.types[who.kind]}. The registry has checked it.` : who.fake ? "Nobody has checked this one. Show its code to the owner and see what the phone says." : `${words.types[who.kind]}. ${w === "waiting" ? "It has a key, and it waits for the registry." : `The registry has ${w} it.`}`, " ",
    !who.fake && h("button", { type: "button", onclick: act(async () => { who.status = (await check(who.id, w === "checked" ? "suspended" : "checked")).status; drawWho(); }) }, w === "checked" ? "Play the registry: suspend it" : "Play the registry: check it"));
}
async function choose(x) { round++; who = await company(x); asked = permit = null; drawWho(); drawAsk(); $("#s4").hidden = true; show("#qr", h("p", {}, "The code appears here.")); $("#number").textContent = "----"; tell("#state"); }
function drawAsk() { const a = who.ask, row = (i, note) => h("li", {}, words.items[i], h("small", {}, note)); show("#ask", h("p", {}, `“${a.why}”`), h("ul", { class: "can" }, a.needs.map((i) => row(i, "needed")), a.wants.map((i) => row(i, "optional"))), h("p", {}, `For ${words.hours(a.hours)}${a.most ? `, up to ${rupees(a.most)}` : ""}.`)); }

$("#make").onclick = act(async () => {
  const mine = ++round; now = (await send(base)).now; const a = { kind: "ask", room: f.room, id: newId(), company: who.id, ...who.ask, at: now }, text = JSON.stringify(a); await who.call("POST", "/asks", { ask: text, signature: await who.k.sign(`MOHAR-ASK:${text}`) });
  asked = a; permit = null; $("#s4").hidden = true; $("#number").textContent = "----"; await qr("#qr", `/my#room=${f.room}&ask=${a.id}`); show("#state", "Scan it with the owner's phone, or type ", h("b", { class: "code-big" }, a.id), " in the app."); void wait(mine);
}, "#state");
async function wait(mine) {
  const by = who; let said = "";
  while (mine === round) {
    let r; try { r = await by.call("GET", `/asks/${asked.id}/answer`); } catch (e) { if (mine === round) tell("#state", e.message, true); await new Promise((y) => setTimeout(y, 3000)); continue; }
    if (mine !== round) return; $("#number").textContent = r.number ?? "----";
    if (r.state !== said && r.state !== "waiting") { said = r.state; tell("#state", { opened: "A phone opened it. The owner compares the number now.", declined: "The owner said no.", "too old": "This code is too old. Make a new one.", allowed: "The owner allowed it." }[r.state], r.state === "declined" || r.state === "too old"); }
    if (r.state === "allowed") { $("#qr").classList.add("old"); permit = r.permit; return usePermit(r.now); }
    if (r.state === "declined" || r.state === "too old") return $("#qr").classList.add("old");
    await new Promise((y) => setTimeout(y, 1200));
  }
}

// ---- after the owner said yes ----
const line = (c) => h("li", { class: c.ok ? "yes" : "no" }, c.what), out = (x) => { $("#out").textContent = typeof x === "string" ? x : JSON.stringify(x, null, 2); };
async function usePermit(at) {
  const p = await checkPermit(permit, f.room, at), nonce = random(32), pass = await checkPassport(await send(`/api/passport/${f.room}/${p.permit.pack}?nonce=${nonce}`), nonce).catch((e) => ({ genuine: false, why: e.message })), x = p.permit, P = `/permits/${x.id}`, by = who;
  const CALLS = { live: ["Read charge and temperature", "GET", "/live"], history: ["Read the battery record", "GET", "/history"], theft: ["Look for theft reports", "GET", "/theft"], loan: ["Look at the loan", "GET", "/loan"], charge: ["Bill ₹120 for charging", "POST", "/charge", () => ({ ref: `bill-${newId()}`, amount: 120_00 })], service: ["Add a repair", "POST", "/service", () => ({ ref: `job-${newId()}`, words: "Cleaned and tightened the battery terminals" })], notice: ["Send a safety notice", "POST", "/notice", () => ({ ref: `note-${newId()}`, words: "Please have the charging cable checked before your next long trip." })] };
  const press = (i) => { const [name, method, path, body] = CALLS[i]; return h("button", { type: "button", onclick: act(async () => { try { const r = await by.call(method, P + path, body?.()); out(r); } catch (e) { out(`${e.status ?? ""} ${e.message}`.trim()); } }) }, name); };
  $("#s4").hidden = false; out("The answer appears here.");
  show("#permit", h("ol", { class: "line" }, p.checks.map(line), line({ ok: pass.genuine, what: pass.genuine ? `The EV ${x.pack} signed with its own key, so it is not a copy` : `The EV could not be checked. ${pass.why ?? ""}` })), h("p", {}, `Runs until ${time(x.until)}${x.until - x.from > 300 * 86400 ? ` ${new Date(x.until * 1000).getFullYear()}` : ""}${x.most ? `, up to ${rupees(x.most)}` : ""}. Your browser checked all of this by itself.`));
  const rest = Object.keys(CALLS).filter((i) => !x.may.includes(i)); show("#uses", h("div", {}, h("h3", {}, "The owner allowed"), x.may.map(press)), h("div", {}, h("h3", {}, "Not allowed. Try it anyway"), rest.map(press))); $("#s4").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

$("#join").onsubmit = act(async (e) => { const d = new FormData(e.target), kind = d.get("kind"), x = { name: d.get("name").trim(), kind, waits: true, ask: { ...EXAMPLES.find((y) => y.kind === kind).ask } }; await company(x); if (!own.some((y) => y.name === x.name)) own.push(x); await choose(x); e.target.reset(); e.target.closest("details").open = false; });

await act(async () => {
  if (!f.room) { const r = await send("/api/rooms", {}); f = { ...f, room: r.room, key: r.consoleKey, registry: r.registryKey }; history.replaceState(null, "", `/company#room=${f.room}&key=${f.key}&registry=${f.registry}&ev=${f.ev}`); }
  base = `/api/v1/connect/${f.room}`; $("#ev").textContent = f.ev;
  const { key } = await send(`/api/rooms/${f.room}/packs/${f.ev}/driver-link`, {}, { "x-mohar-key": f.key }), card = `/my#room=${f.room}&pack=${f.ev}&key=${key}`; $("#tab").href = card; await qr("#card", card);
  // Companies that joined under their own name in this demo come back after a reload.
  const seen = await send(base); own = seen.companies.filter((c) => !EXAMPLES.some((x) => x.name === c.name)).map((c) => ({ name: c.name, kind: c.kind, waits: true, ask: { ...EXAMPLES.find((y) => y.kind === c.kind).ask } }));
  await choose(EXAMPLES[0]);
})();
