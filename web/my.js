// The owner's app. It holds the key of an EV, checks every company by itself, and signs a permit only after the owner said yes.
import { h, $, show, rupees } from "/app.js";
import { picture } from "/art.js";
import { chargerNumber, checkAsk, fingerprint } from "/checks.js";
import { caller, inApp, openKey, random, scanCode } from "/keys.js";
import { T, WHY } from "/my-words.js";

const keep = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* a private window forgets */ } }, kept = (k, or) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } };
let lang = kept("mohar-my-lang", (navigator.language ?? "en").startsWith("hi") ? "hi" : "en"), t = T[lang], evs = kept("mohar-my-evs", []), at = Math.min(kept("mohar-my-at", 0), Math.max(0, evs.length - 1)), tab = "ev", me = null, s = null, gone = false, busy = false, page = null;
const ev = () => evs[at], base = (room) => `/api/v1/connect/${room}`, when = (x) => new Date(x * 1000).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...(Math.abs(x * 1000 - Date.now()) > 300 * 86_400_000 && { year: "numeric" }) });
const calls = new Map(), call = (e = ev()) => { if (!calls.has(e.room)) calls.set(e.room, caller(base(e.room), me)); return (method, path = "", body) => calls.get(e.room)(method, `/ev/${e.pack}${path}`, body); };
const plain = async (path, body, headers = {}) => { const r = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...headers, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`); return j; };
let hush; const toast = (text, bad = false) => { clearTimeout(hush); $("#toast").textContent = text; $("#toast").className = bad ? "bad" : ""; hush = setTimeout(() => ($("#toast").textContent = ""), bad ? 6000 : 3500); };
/** One press, one action. A button stays off until its answer came. */
const act = (f) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await f(); } catch (x) { toast(x instanceof TypeError ? t.offline("…").split(".")[0] : x.message, true); } finally { b.disabled = false; } };
const wide = (text, f, cls = "") => h("button", { type: "button", class: `wide ${cls}`, onclick: act(f) }, text), box = (...x) => h("section", { class: "box" }, x);

// ---- adding an EV ----
async function claim(room, pack, card, sale) {
  const proof = await me.sign(`MOHAR-CLAIM:${JSON.stringify([room, pack, me.key])}`), r = await plain(`${base(room)}/ev/${pack}/claim`, { key: me.key, proof, ...(sale && { sale }) }, card ? { "x-mohar-key": card } : {});
  const old = evs.findIndex((e) => e.room === room && e.pack === pack), demo = evs.find((e) => e.room === room)?.demo, one = { room, pack, registryKey: r.registryKey, ...(demo && { demo }) };
  if (old < 0) { evs.push(one); at = evs.length - 1; } else { evs[old] = { ...evs[old], ...one }; at = old; }
  save();
}
const save = () => { keep("mohar-my-evs", evs); keep("mohar-my-at", at); };
async function demo() {
  const f = await plain("/api/rooms", {}), pack = "DL-ER-0421", { key } = await plain(`/api/rooms/${f.room}/packs/${pack}/driver-link`, {}, { "x-mohar-key": f.consoleKey });
  await claim(f.room, pack, key); ev().demo = { key: f.consoleKey, registry: f.registryKey }; save(); await load(); draw();
}

// ---- state ----
async function load() {
  if (!ev()) return; const e = ev();
  try { const x = await call(e)("GET"); if (e !== ev()) return; s = x; gone = false; keep(`mohar-my-last-${e.room}-${e.pack}`, x); $("#net").hidden = true; }
  catch (x) { if (e !== ev()) return; s ??= kept(`mohar-my-last-${e.room}-${e.pack}`, null); if (x.status === 401) { gone = true; return; } $("#net").hidden = false; $("#net").textContent = x.status ? x.message : s ? t.offline(when(s.now)) : t.never; }
}
const pickEv = () => evs.length > 1 && h("div", { class: "evs" }, evs.map((e, i) => h("button", { type: "button", "aria-pressed": String(i === at), onclick: async () => { at = i; s = kept(`mohar-my-last-${e.room}-${e.pack}`, null); gone = false; save(); draw(); await load(); draw(); } }, e.pack)));

// ---- screens ----
const VIEWS = {
  ev() {
    const open = s.permits.filter((p) => p.ended === null), past = s.permits.filter((p) => p.ended !== null).slice(0, 5), notice = s.uses.find((u) => u.what === "notice" && u.at > s.now - 30 * 86400);
    return [pickEv(), s.stolen && h("section", { class: "alert red" }, h("b", {}, t.stolen(s.stolen.no))), notice && h("section", { class: "alert" }, h("b", {}, `${t.notices}: ${notice.name}`), h("p", {}, notice.words)),
      h("section", { class: "hero" }, picture(s.machine === "care" ? "care" : "battery", { on: s.on, moving: s.moving, sealed: true, label: ev().pack }), h("p", { class: "state" }, ev().pack), h("p", { class: "meta" }, h("span", {}, s.moving ? t.moving : s.on ? t.on : t.off), h("span", {}, t.charge(s.charge)), h("span", {}, t.temp(s.temperature)))),
      box(h("h2", {}, t.linked), open.length ? open.map(line) : h("p", {}, t.none)),
      linkBox(),
      past.length > 0 && box(h("h2", {}, t.past), past.map(line)),
      lender()];
  },
  uses() { return [pickEv(), box(h("h2", {}, t.usesHead), s.uses.length ? h("ul", { class: "log" }, s.uses.map(used)) : h("p", {}, t.usesNone))]; },
  more() {
    return [pickEv(),
      box(h("h2", {}, t.endAll), h("p", {}, t.endAllWhy), wide(t.endAll, async () => { const r = await call()("POST", "/end-all", {}); toast(t.endedAll(r.ended)); await load(); draw(); }, "danger")),
      box(h("h2", {}, t.sell), h("p", {}, t.sellWhy), wide(t.sell, sell)),
      box(h("h2", {}, t.add), h("p", {}, t.addWhy), inApp && [wide(t.scan, async () => arrive(await scanCode())), h("a", { class: "button wide", href: "/start#choose" }, t.others)]),
      ev().demo && box(h("h2", {}, t.companyPage), h("p", {}, t.companyWhy), h("a", { class: "button wide", target: "_blank", rel: "noopener", href: companyLink() }, t.companyPage)),
      box(h("h2", {}, t.key), h("p", { class: "print", id: "print" }, "…"), h("p", {}, inApp ? t.inChip : t.inBrowser), h("p", {}, t.lost)),
      box(h("p", { class: "soft" }, t.simulated))];
  },
};
const companyLink = () => `/company#room=${ev().room}&key=${ev().demo.key}&registry=${ev().demo.registry}&ev=${ev().pack}`;
const line = (p) => h("button", { type: "button", class: `co ${p.ended === null ? "" : "old"}`, onclick: () => { page = () => one(p.id); draw(true); } }, h("b", {}, p.company.name), h("span", {}, p.ended === null ? `${t.types[p.company.kind]}, ${t.until(when(p.until))}` : t.ended(when(p.ended), lang === "hi" ? WHY[p.why] ?? "" : p.why)), h("i", {}, t.open));
const used = (u) => h("li", {}, h("b", {}, u.name), " ", `${t.did[u.what]}${u.amount ? `, ${rupees(u.amount)}` : ""}${t.times(u.n)}`, h("time", {}, when(u.at)), u.words && h("span", { class: "said" }, `“${u.words}”`));
const things = (l) => h("ul", { class: "can" }, l.map((i) => h("li", {}, t.items[i])));
function one(id) {
  const p = s.permits.find((x) => x.id === id), u = s.uses.filter((x) => x.permit === id); if (!p) return [];
  return [box(h("h2", {}, p.company.name), h("p", {}, t.types[p.company.kind]), things(p.may), p.most > 0 && h("p", {}, t.spent(rupees(p.spent), rupees(p.most))), h("p", {}, p.ended === null ? t.until(when(p.until)) : t.ended(when(p.ended), lang === "hi" ? WHY[p.why] ?? "" : p.why)),
    p.ended === null && wide(t.endNow, async () => { await call()("POST", `/permits/${id}/end`, {}); toast(t.endedNow); await load(); page = null; draw(true); }, "danger"), wide(t.close, () => { page = null; draw(true); })),
    u.length > 0 && box(h("ul", { class: "log" }, u.map(used)))];
}
function linkBox() {
  const code = h("input", { id: "code", maxlength: "8", autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
  return box(h("h2", {}, t.link), h("p", {}, t.linkWhy), inApp && wide(t.scan, async () => arrive(await scanCode()), "main"), h("label", {}, t.code, code), wide(t.look, () => ask(ev().room, code.value.trim().toLowerCase()), inApp ? "" : "main"));
}
function lender() {
  const l = s.lender; if (!l) return box(h("h2", {}, t.lender), h("p", {}, t.free));
  return box(h("h2", {}, t.lender), h("p", {}, l.daysLate > 0 ? t.late(l.daysLate) : t.paidUntil(when(l.paidUntil)), " ", t.left(rupees(l.open))), l.stopAt && h("p", {}, h("b", {}, t.stopAt(when(l.stopAt)))), l.protected && h("p", {}, t.safe), h("p", { class: "soft" }, t.lenderMay),
    h("a", { class: "button wide", href: `/driver#room=${ev().room}&pack=${ev().pack}&key=${s.driverKey}` }, t.payOpen));
}
async function sell() {
  const r = await call()("POST", "/sell", {}), url = location.origin + r.path, svg = await (await fetch("/api/qr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: r.path }) })).text(), qr = h("div", { class: "sale" }); qr.innerHTML = svg; // drawn by our own server from our own link
  page = () => [box(h("h2", {}, t.sell), h("p", {}, t.sellCode), qr, wide(t.copy, async () => { await navigator.clipboard.writeText(url); toast(t.copied); }, "main"), wide(t.close, () => { page = null; draw(true); }))]; draw(true);
}

// ---- a company asks ----
async function ask(room, id) {
  if (!/^[a-z2-9]{8}$/.test(id)) throw new Error(t.code);
  const mine = evs.map((e, i) => [e, i]).filter(([e]) => e.room === room); if (!mine.length) throw new Error(lang === "hi" ? "यह कोड किसी और डेमो का है।" : "This code belongs to another demo.");
  if (ev().room !== room) at = mine[0][1];
  page = () => [box(h("p", { class: "words", role: "status" }, t.checking))]; draw(true);
  try {
    const x = await plain(`${base(room)}/asks/${id}`), r = await checkAsk(x, ev().registryKey, x.now), close = wide(t.close, home, "main");
    if (!r.genuine) { page = () => [box(h("div", {}, h("span", { class: "stamp new bad" }, t.stop)), h("p", {}, t.stopWhy), h("ul", { class: "can" }, r.checks.map((c) => h("li", { class: c.ok ? "" : "no" }, t.checks[c.what]))), close)]; return draw(true); }
    const nonce = random(32), number = await chargerNumber(id, nonce); await call()("POST", `/asks/${id}/open`, { nonce });
    page = () => [box(h("h2", {}, t.compare), h("p", { class: "number" }, number), h("p", {}, t.compareWhy), wide(t.same, () => choose(x, r.ask), "main"), wide(t.differs, async () => { await call()("POST", `/asks/${id}/no`, {}); page = () => [box(h("div", {}, h("span", { class: "stamp new bad" }, t.stop)), h("p", {}, t.wrongPlace), close)]; draw(true); }))]; draw(true);
  } catch (e) { page = null; draw(true); throw e; }
}
const home = () => { page = null; tab = "ev"; draw(true); };
function choose(x, a) {
  const c = x.company, times = [...new Set([1, 24, 168, 720, a.hours])].filter((n) => n <= a.hours).sort((p, q) => p - q), want = new Set(); let hours = a.hours, most = a.most;
  const sums = a.most ? [...new Set([a.most / 4, a.most / 2, a.most].map((n) => Math.max(100, Math.round(n / 1000) * 1000)))].filter((n) => n <= a.most) : [], chips = (list, now, say, set) => { const d = h("div", { class: "days four" }); const paint = (v) => d.replaceChildren(...list.map((n) => h("button", { type: "button", "aria-pressed": String(n === v), onclick: () => { set(n); paint(n); } }, say(n)))); paint(now); return d; };
  const body = [box(h("h2", {}, t.asks(c.name)), h("p", {}, `${t.types[c.kind]}. “${a.why}”`), h("h3", {}, t.needs), things(a.needs),
    a.wants.length > 0 && [h("h3", {}, t.wants), h("ul", { class: "can pick" }, a.wants.map((i) => h("li", {}, h("label", {}, t.items[i], h("input", { type: "checkbox", role: "switch", onchange: (e) => (e.target.checked ? want.add(i) : want.delete(i)) })))))],
    h("h3", {}, t.howLong), chips(times, hours, t.hours, (n) => (hours = n)), sums.length > 0 && [h("h3", {}, t.howMuch), chips(sums, most, rupees, (n) => (most = n))],
    h("p", { class: "soft" }, t.neverGets), wide(t.allow, allow, "main"), wide(t.refuse, async () => { await call()("POST", `/asks/${a.id}/no`, {}); toast(t.refused); home(); }))];
  async function allow() {
    const from = Math.max(x.now, Math.floor(Date.now() / 1000) <= x.now + 600 ? Math.floor(Date.now() / 1000) : 0), until = from + hours * 3600, may = [...a.needs, ...a.wants.filter((i) => want.has(i))];
    const permit = JSON.stringify({ kind: "permit", room: ev().room, pack: ev().pack, id: a.id, company: c.id, name: c.name, companyKey: c.key, may, most: may.includes("charge") ? most : 0, from, until });
    await call()("POST", "/permits", { permit, signature: await me.sign(`MOHAR-PERMIT:${permit}`) }); await load();
    page = () => [box(h("div", {}, h("span", { class: "stamp new ok" }, t.allowed)), h("p", {}, t.allowedText(c.name, when(until))), things(may), wide(t.done, home, "main"))]; draw(true);
  }
  page = () => body; draw(true);
}

// ---- drawing ----
/** A request or a detail is one step into the app, so the phone's back button leads out of it and not out of the app.
 *  In a browser that is a step in its history. The Android app asks here instead. */
let inside = false, leaving = false;
function step() { if (inApp) return; if (page && !inside) { inside = true; history.pushState(null, ""); } else if (!page && inside) { inside = false; leaving = true; history.back(); } }
if (inApp) globalThis.moharBack = () => { if (!page && tab === "ev") return false; page = null; tab = "ev"; draw(true); return true; };
addEventListener("popstate", () => { if (leaving) { leaving = false; return; } if (inside) { inside = false; page = null; draw(true); } });
function draw(top = false) {
  step();
  document.documentElement.lang = lang; $("#lang").textContent = t.other; const v = $("#view");
  if (!evs.length) { $("#tabs").hidden = true; show("#view", page ? page() : [h("div", { class: "start" }, h("img", { src: "/icons/mohar-192.png", alt: "" }), h("h1", {}, t.startHead), h("p", {}, t.startText), wide(t.tryIt, demo, "main"), inApp && [wide(t.scan, async () => arrive(await scanCode())), h("a", { class: "button wide", href: "/start#choose" }, t.others)], h("p", {}, t.card), h("p", { class: "soft" }, t.simulated))]); return; }
  $("#tabs").hidden = !!page; show("#tabs", ["ev", "uses", "more"].map((k) => h("button", { type: "button", ...(k === tab && { "aria-current": "page" }), onclick: () => { tab = k; draw(true); } }, t[k])));
  if (page) v.replaceChildren(...page().flat(Infinity).filter(Boolean));
  else if (gone) show("#view", pickEv(), box(h("h2", {}, ev().pack), h("p", {}, t.gone), wide(t.remove, async () => { keep(`mohar-my-last-${ev().room}-${ev().pack}`); evs.splice(at, 1); at = 0; s = null; gone = false; save(); await load(); draw(true); }, "main")));
  else if (s) show("#view", VIEWS[tab]()); else show("#view", pickEv(), box(h("p", {}, t.checking)));
  if (tab === "more" && $("#print")) fingerprint(me.key).then((x) => { if ($("#print")) $("#print").textContent = x; });
  if (top) scrollTo(0, 0);
}
$("#lang").onclick = () => { lang = lang === "hi" ? "en" : "hi"; t = T[lang]; keep("mohar-my-lang", lang); draw(); };

/** A link or a scanned code: a card, a sale, or a company that asks. Only our own address counts. */
async function arrive(link) {
  const u = new URL(link, location.origin); if (inApp && u.origin === location.origin && u.pathname === "/app" && u.hash) { location.href = u.href; return; } if (u.origin !== location.origin || u.pathname !== "/my") throw new Error(lang === "hi" ? "यह Mohar का कोड नहीं है। इसे न खोलें।" : "This is not a Mohar code. Do not open it.");
  const q = new URLSearchParams(u.hash.slice(1)), room = q.get("room") ?? "", pack = q.get("pack") ?? ""; if (!/^[a-z2-9]{10}$/.test(room)) return;
  if (q.get("ask")) return ask(room, q.get("ask"));
  if (!/^[A-Z0-9-]{4,16}$/.test(pack)) return;
  page = () => [box(h("p", { class: "words", role: "status" }, t.adding))]; draw(true);
  try { await claim(room, pack, q.get("key"), q.get("sale")); if (q.get("company")) { ev().demo = { key: q.get("company"), registry: q.get("registry") }; save(); } s = null; tab = "ev"; await load(); } finally { page = null; draw(true); }
}
if (inApp) try { localStorage.setItem("mohar-app-last", "/my"); } catch { /* it starts with the choice */ }
const link = location.href; if (location.hash) history.replaceState(null, "", "/my"); // a card key does not stay in the address
try { me = await openKey("owner"); draw(); if (link.includes("#")) await arrive(link); } catch (e) { toast(e.message, true); }
s ??= ev() ? kept(`mohar-my-last-${ev().room}-${ev().pack}`, null) : null; if (!page) { await load(); if (!page) draw(); }
// The screen is redrawn only when something changed, and never while somebody types or decides.
setInterval(async () => { if (document.hidden || busy || page || !ev()) return; busy = true; const was = JSON.stringify([s?.permits, s?.uses, s?.on, s?.moving, s?.charge, s?.temperature, s?.stolen, s?.lender, gone]); await load(); busy = false; if (!page && document.activeElement?.id !== "code" && was !== JSON.stringify([s?.permits, s?.uses, s?.on, s?.moving, s?.charge, s?.temperature, s?.stolen, s?.lender, gone])) { const typed = $("#code")?.value; draw(); if (typed && $("#code")) $("#code").value = typed; } }, 3000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/my" }).catch((e) => console.error("offline support:", e.message));
