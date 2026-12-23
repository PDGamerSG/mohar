// The phone app, for the person who uses a machine and for the technician who visits it.
// Without a network it still opens, shows what it last knew and how old that is, holds paid codes and sealed commands,
// and keeps appeals and visit notes in a bag until the network returns.
import { h, $, show, rupees, speak } from "/app.js";
import { picture } from "/art.js";
import { payRent } from "/pay.js";
import { connect } from "/near.js";

const T = {
  hi: { machine: "मशीन", help: "मदद", bag: "थैला", more: "और", work: "काम", on: "चालू है", off: "बंद है", capped: "सीमित है", unknown: "अभी पता नहीं", offline: (t) => `नेटवर्क नहीं है। यह जानकारी ${t} की है।`, never: "नेटवर्क नहीं है। यह फ़ोन अभी इस मशीन के बारे में कुछ नहीं जानता।",
    pay: "किराया दें", day: (n) => `${n} दिन`, payNow: (r) => `${r} UPI से दें`, simulated: "यह डेमो है। असली पैसे नहीं कटते।", payOffline: "भुगतान के लिए नेटवर्क चाहिए।", spare: "एक दिन का कोड ख़रीदकर रखें", spareWhy: "कोड बिना नेटवर्क के भी मशीन पर चलता है।", listen: "सुनें", stopAt: (t) => `रोक की योजना: ${t}`, notWhile: "इस्तेमाल के दौरान कभी नहीं रुकेगी।", waits: "रोक का समय हो गया है, पर मशीन सुरक्षित समय का इंतज़ार कर रही है।", paidUntil: (t) => `${t} तक किराया भरा है`, yours: "पूरा भुगतान हो गया। मशीन आपकी है।", due: (r) => `${r} बाकी`,
    appeal: "रक्षक से अपील करें", appealWhy: "स्वतंत्र रक्षक फ़ैसला करता है, कंपनी नहीं। अपील खुली रहने तक कोई मशीन नहीं रोक सकता।", wrong: "क्या गलत है?", own: "अपने शब्दों में", send: "अपील भेजें", sent: "अपील रक्षक के पास है।", kept: "नेटवर्क आते ही भेजी जाएगी।", open: "आपकी अपील रक्षक के पास है।", answered: "कंपनी ने जवाब दिया है। अब रक्षक फ़ैसला करेगा।", won: "रक्षक ने आपके पक्ष में फ़ैसला दिया।", lost: "रक्षक ने कंपनी के पक्ष में फ़ैसला दिया।",
    cannot: "मैं काम नहीं कर सकता", cannotWhy: "मशीन ख़राब हो, गाड़ी ज़ब्त हो या आप बीमार हों, तो उन दिनों का किराया न गिना जाए। रक्षक फ़ैसला करता है। माफ़ी नहीं, समझौता उतने दिन आगे बढ़ता है।", howMany: "कितने दिन?", askDays: "दिन माँगें", granted: (n) => `${n} दिन नहीं गिने जाएँगे।`, away: { fault: "मशीन ख़राब है", seized: "गाड़ी ज़ब्त हो गई", ill: "मैं बीमार या घायल हूँ", family: "घर में मौत या आपात स्थिति" },
    reasons: { paid: "मैंने पैसे दे दिए हैं", amount: "रक़म गलत है", agreed: "ज़्यादा समय तय हुआ था", broken: "मशीन काम नहीं करती", other: "कुछ और" }, sos: "4 घंटे आपातकालीन अनलॉक", sosWhy: "30 दिन में एक बार, मुफ़्त। असली मशीन पर यह बटन मशीन पर ही होता है और बिना नेटवर्क चलता है।", sosOk: "4 घंटे के लिए चालू।", sosNo: "यह पहले ही इस्तेमाल हो चुका है।", needNet: "इसके लिए नेटवर्क चाहिए।",
    codes: "बिना नेटवर्क के कोड", codesWhy: "मशीन के कीपैड पर टाइप करें। हर कोड एक दिन देता है।", noCodes: "कोई कोड नहीं।", carry: "मशीन के लिए सीलबंद संदेश", carryWhy: (n) => `मशीन पर नेटवर्क नहीं है। यह फ़ोन ${n} संदेश ले जा रहा है। मशीन के पास जाकर भेजें।`, carryBtn: "ब्लूटूथ से भेजें", carrySim: "इस डेमो में ब्लूटूथ हमारा सर्वर बनता है, इसलिए नेटवर्क चाहिए।", taken: "मशीन ने मान लिया।", refused: "मशीन ने मना किया", waiting: "भेजने के लिए रखा है", empty: "थैला खाली है।",
    mine: "मेरी मशीनें", add: "मशीन जोड़ने के लिए उसका लिंक या QR कोड खोलें।", remove: "इस फ़ोन से हटाएँ", install: "फ़ोन पर ऐप लगाएँ", installHow: "ब्राउज़र के मेन्यू में “होम स्क्रीन पर जोड़ें” चुनें।", full: "पूरा पेज खोलें", demo: "डेमो मशीन से आज़माएँ", hello: "आपकी मशीन, आपका हिसाब, आपका हक़", helloWhy: "किराया दें, रोक की वजह जानें, और गलत लगे तो स्वतंत्र रक्षक से अपील करें। नेटवर्क न हो तब भी ऐप खुलता है।",
    near: "बैटरी से जुड़ें", nearWhy: "ब्लूटूथ से सीधे बैटरी से पूछें। सिर्फ़ आपका फ़ोन पढ़ सकता है।", nearOk: "असली बैटरी है। जवाब सिर्फ़ इस फ़ोन के लिए है।", nearBad: "यह आपकी बैटरी नहीं है। इसे चार्ज न करें।", soc: "चार्ज", heat: "तापमान", noWork: "अभी कोई काम नहीं।", job: { fault: "ख़राब बताई गई है", carry: "नेटवर्क नहीं है, संदेश रुके हैं", removed: "अपनी जगह से हटाई गई", hot: "बहुत गरम", sensor: "सेंसर ख़राब", log: "लॉग में गड़बड़ी" }, genuine: "असली है या नहीं, जाँचें", note: "आपने क्या देखा?", inspected: "मैंने मशीन अपनी आँखों से जाँची", save: "दौरा दर्ज करें", saved: "दौरा दर्ज हो गया।", tech: "टेक्नीशियन" },
  en: { machine: "Machine", help: "Help", bag: "Bag", more: "More", work: "Work", on: "is on", off: "is off", capped: "is limited", unknown: "not known yet", offline: (t) => `No network. This is what your phone knew on ${t}.`, never: "No network, and this phone knows nothing about this machine yet.",
    pay: "Pay rent", day: (n) => `${n} day${n === 1 ? "" : "s"}`, payNow: (r) => `Pay ${r} by UPI`, simulated: "This is a demo. No money moves.", payOffline: "Paying needs a network.", spare: "Buy a one-day code to keep", spareWhy: "A code works on the machine even without a network.", listen: "Listen", stopAt: (t) => `A stop is planned for ${t}`, notWhile: "It never stops while you are using it.", waits: "The stop is due, but the machine is waiting for a safe moment.", paidUntil: (t) => `Rent is paid until ${t}`, yours: "Everything is paid. The machine is yours.", due: (r) => `${r} due`,
    appeal: "Appeal to the guardian", appealWhy: "An independent guardian decides, not the lender. While your appeal is open, nobody can stop the machine.", wrong: "What is wrong?", own: "In your own words", send: "Send the appeal", sent: "Your appeal is with the guardian.", kept: "It will be sent when the network returns.", open: "Your appeal is with the guardian.", answered: "The lender answered. The guardian decides next.", won: "The guardian decided for you.", lost: "The guardian decided for the lender.",
    cannot: "I cannot work", cannotWhy: "If the machine is broken, the vehicle was seized or you are ill, those days should not count. The guardian decides. Nothing is forgiven: the contract ends that many days later.", howMany: "How many days?", askDays: "Ask for the days", granted: (n) => `${n} day${n === 1 ? "" : "s"} will not count.`, away: { fault: "The machine is broken", seized: "The authorities took my vehicle", ill: "I am ill or injured", family: "A death or an emergency in my family" },
    reasons: { paid: "I have already paid", amount: "The amount is wrong", agreed: "We agreed on more time", broken: "The machine does not work", other: "Something else" }, sos: "Emergency unlock for 4 hours", sosWhy: "Free, once in 30 days. On a real machine this button is on the machine and needs no network.", sosOk: "On for 4 hours.", sosNo: "It was used already.", needNet: "This needs a network.",
    codes: "Codes for no network", codesWhy: "Type one on the machine's keypad. Each gives one day.", noCodes: "No codes.", carry: "Sealed messages for the machine", carryWhy: (n) => `The machine has no network. This phone carries ${n} message${n === 1 ? "" : "s"} for it. Go near the machine and send.`, carryBtn: "Send over Bluetooth", carrySim: "In this demo our server plays the Bluetooth radio, so it needs a network.", taken: "The machine accepted it.", refused: "The machine refused", waiting: "Waiting to be sent", empty: "The bag is empty.",
    mine: "My machines", add: "To add a machine, open its link or scan its QR code.", remove: "Remove from this phone", install: "Install the app", installHow: "Choose “Add to Home Screen” in your browser's menu.", full: "Open the full page", demo: "Try it with demo machines", hello: "Your machine, your account, your rights", helloWhy: "Pay rent, see why a stop is planned, and appeal to an independent guardian if it is wrong. The app opens without a network too.",
    near: "Connect to the battery", nearWhy: "Ask the battery itself, over Bluetooth. Only your phone can read the answer.", nearOk: "This is the genuine battery. The answer is for this phone only.", nearBad: "This is not your battery. Do not charge it.", soc: "Charge", heat: "Temperature", noWork: "No work right now.", job: { fault: "Reported broken", carry: "No network, messages are waiting", removed: "Removed from its place", hot: "Too hot", sensor: "Sensor is broken", log: "Its log does not add up" }, genuine: "Check that it is genuine", note: "What did you see?", inspected: "I inspected the machine myself", save: "Save the visit", saved: "Visit saved.", tech: "Technician" },
};
const NAME = { hi: { battery: "बैटरी", pump: "पंप", meter: "बिजली मीटर", care: "ऑक्सीजन मशीन", custom: "मशीन" }, en: { battery: "Battery", pump: "Water pump", meter: "Electricity meter", care: "Oxygen machine", custom: "Machine" } };

// ---- what this phone remembers ----
let near = null; // the last direct answer from a battery, for the machine on screen
const KEY = "mohar-phone", blank = { lang: "hi", machines: [], current: null, known: {}, outbox: [] };
const mem = (() => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { ...blank }; } })();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { toast("This phone's storage is full.", true); } };
const t = () => T[mem.lang], idOf = (m) => `${m.room}/${m.role === "tech" ? "tech" : m.pack}`, me = () => mem.machines.find((m) => idOf(m) === mem.current) ?? mem.machines[0];
const when = (s) => new Date(s * 1000).toLocaleString(mem.lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", numberingSystem: "latn" });
const nameOf = (p) => p.custom?.title ?? p.title ?? NAME[mem.lang][p.machine];
function remember(m) { const i = mem.machines.findIndex((x) => idOf(x) === idOf(m)); if (i < 0) mem.machines.push(m); else mem.machines[i] = m; mem.current = idOf(m); keep(); }
/** A link adds a machine. The key is taken out of the address bar at once. */
function takeLink() {
  const q = new URLSearchParams(location.hash.slice(1)), room = q.get("room"), key = q.get("key"), pack = q.get("pack"), tech = q.get("role") === "tech";
  if (!room || !key || (!pack && !tech)) return;
  remember(tech ? { room, key, role: "tech" } : { room, key, pack, role: "user" }); history.replaceState(null, "", "/app");
}

// ---- talking to the server ----
let offline = !navigator.onLine, tab = "machine", toastTimer = 0;
class NoNetwork extends Error {}
async function call(path, body, m = me()) {
  let res;
  try { res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { "x-mohar-key": m?.key ?? "", ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) }); }
  catch { setOffline(true); throw new NoNetwork(t().needNet); }
  setOffline(false);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error ?? `Request failed (${res.status})`), { status: res.status });
  return j;
}
const base = (m = me()) => (m.role === "tech" ? `/api/rooms/${m.room}/technician` : `/api/rooms/${m.room}/driver/${m.pack}`);
function setOffline(v) { if (v !== offline) { offline = v; banner(); if (!v) flush(); } }
function banner() { const k = me() && mem.known[mem.current]; $("#net").hidden = !offline; $("#net").textContent = offline ? (k ? t().offline(when(k.at)) : t().never) : ""; }
function toast(text, bad = false) { clearTimeout(toastTimer); $("#toast").textContent = text; $("#toast").className = bad ? "bad" : ""; toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 6000); }
const doing = (f) => async (ev) => { ev?.preventDefault?.(); const b = ev?.submitter ?? ev?.currentTarget; if (b) b.disabled = true; try { await f(ev); } catch (e) { toast(e.message, true); } finally { if (b) b.disabled = false; } };

let loading = false;
async function refresh() {
  const m = me(); if (!m || loading) return; loading = true;
  try { const s = await call(m.role === "tech" ? base() : `${base()}?lang=${mem.lang}`); if (idOf(m) !== mem.current) return; mem.known[idOf(m)] = { at: Math.floor(Date.now() / 1000), s, lang: mem.lang }; keep(); draw(); }
  catch (e) { if (!(e instanceof NoNetwork)) toast(e.message, true); banner(); } finally { loading = false; }
}
/** Sends now, or keeps it in the bag. Everything that can wait here may safely arrive twice. */
async function sendOrKeep(path, body, label) {
  try { await call(path, body); return true; }
  catch (e) { if (!(e instanceof NoNetwork)) throw e; mem.outbox.push({ id: crypto.randomUUID(), to: mem.current, path, body, label, at: Math.floor(Date.now() / 1000) }); keep(); draw(true); return false; }
}
let flushing = false;
async function flush() {
  if (flushing) return; flushing = true;
  try {
    while (mem.outbox.length) {
      const o = mem.outbox[0], m = mem.machines.find((x) => idOf(x) === o.to);
      if (m) try { await call(o.path, o.body, m); toast(`${o.label} ✓`); } catch (e) { if (e instanceof NoNetwork || e.status >= 500 || e.status === 429) return; toast(`${o.label}: ${e.message}`, true); }
      mem.outbox.shift(); keep();
    }
  } finally { flushing = false; draw(true); refresh(); }
}

// ---- screens ----
const btn = (text, f, main = false) => h("button", { type: "button", class: `wide ${main ? "main" : ""}`, onclick: doing(f) }, text);
let days = 1;
function machineView(k) {
  const s = k.s, p = s.pack, a = p.agent, L = t(), late = a.creditUntil <= s.now;
  const pay = async (channel) => { const r = await payRent(base(), { days: channel === "code" ? 1 : days, channel, razorpayKey: s.razorpayKey, pack: p.id, call: (u, b) => call(u, b) }); if (!r.already) toast(r.receipt); await refresh(); };
  return [
    h("section", { class: "hero" }, picture(p.machine, { on: p.on, moving: p.on && p.speed > 0, sealed: true, label: `${nameOf(p)} ${p.on ? "on" : "off"}` }),
      h("h1", { class: `state ${p.on ? "" : "bad"}` }, `${nameOf(p)} ${!p.on ? L.off : a.limited ? L.capped : L.on}`),
      h("p", { class: "words" }, a.released ? L.yours : late ? h("b", { class: "bad" }, L.due(rupees(p.due))) : L.paidUntil(when(a.creditUntil))),
      a.pauseAt && p.on ? h("p", { class: "words" }, a.pauseAt > s.now ? `${L.stopAt(when(a.pauseAt))}. ${L.notWhile}` : L.waits) : null,
      h("p", { class: "words", lang: k.lang }, k.lang === mem.lang ? s.explain.text : mem.lang === "en" ? s.explain.en : s.explain.text),
      h("p", { class: "words" }, h("button", { type: "button", onclick: doing(() => speak(s.explain.text, s.explain.lang)) }, L.listen))),
    p.machine !== "battery" ? null : h("section", { class: "box" }, h("h2", {}, L.near), near?.id === mem.current ? [h("p", { class: near.genuine ? "ok" : "bad" }, near.genuine ? L.nearOk : L.nearBad), near.genuine ? h("p", { class: "words" }, `${L.soc} ${near.charge}%, ${L.heat} ${near.temperature} °C`) : null] : h("p", {}, L.nearWhy),
      btn(L.near, async () => { const id = mem.current; near = { id, ...(await connect(call, base(), `/api/rooms/${me().room}/radio/${me().pack}`)) }; draw(true); }), h("p", { class: "soft" }, L.carrySim)),
    a.released ? null : h("section", { class: "box" }, h("h2", {}, L.pay), offline ? h("p", {}, L.payOffline) : [
      h("div", { class: "days", role: "group", "aria-label": L.pay }, [1, 2, 7].map((n) => h("button", { type: "button", "aria-pressed": String(days === n), onclick: () => { days = n; draw(true); } }, L.day(n)))),
      btn(L.payNow(rupees(p.loan.dailyRent * days)), () => pay("app"), true), btn(L.spare, () => pay("code")), h("p", { class: "soft" }, `${L.spareWhy} ${s.provider === "simulated" ? L.simulated : ""}`)]),
  ];
}
function helpView(k) {
  const p = k.s.pack, a = p.appeal, L = t(), queued = mem.outbox.some((o) => o.to === mem.current && o.path.endsWith("/dispute"));
  return [
    h("section", { class: "box" }, h("h2", {}, L.appeal), a && h("p", { class: "words" }, a.ruling ? `${a.ruling.days ? L.granted(a.ruling.days) : a.ruling.favour === "user" ? L.won : L.lost} “${a.ruling.why}”` : a.answer ? L.answered : L.open), queued && h("p", { class: "warn" }, L.kept),
      (!a || a.ruling) && !queued && h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/dispute`, { reason: d.get("reason"), words: d.get("words") }, L.appeal); toast(now ? L.sent : L.kept); await refresh(); }) },
        h("p", {}, L.appealWhy), h("label", {}, L.wrong, h("select", { name: "reason" }, Object.entries(L.reasons).map(([v, x]) => h("option", { value: v }, x)))), h("label", {}, L.own, h("textarea", { name: "words", maxlength: 600 })), h("button", { class: "wide main" }, L.send))),
    (!a || a.ruling) && !queued ? h("section", { class: "box" }, h("h2", {}, L.cannot), h("p", {}, L.cannotWhy), h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/dispute`, { reason: d.get("reason"), words: d.get("words"), days: Number(d.get("days")) }, L.cannot); toast(now ? L.sent : L.kept); await refresh(); }) },
      h("label", {}, L.wrong, h("select", { name: "reason" }, Object.entries(L.away).map(([v, x]) => h("option", { value: v }, x)))), h("label", {}, L.howMany, h("input", { name: "days", type: "number", min: 1, max: 31, value: 3, required: true })), h("label", {}, L.own, h("textarea", { name: "words", maxlength: 600 })), h("button", { class: "wide" }, L.askDays))) : null,
    p.machine === "care" ? null : h("section", { class: "box" }, h("h2", {}, L.sos), h("p", {}, L.sosWhy), btn(L.sos, async () => { const r = await call(`${base()}/emergency`, {}); toast(r.accepted ? L.sosOk : L.sosNo, !r.accepted); await refresh(); })),
  ];
}
const carry = (pack, tokens, who) => async () => { let r; for (const x of tokens) r = await call(`/api/rooms/${me().room}/radio/${pack}`, { token: x, device: who }); toast(r.accepted ? t().taken : `${t().refused}: ${r.result}`, !r.accepted); await refresh(); };
function bagView(k) {
  const L = t(), codes = k?.s.codes ?? [], wait = k?.s.pack?.pending ?? [], mine = mem.outbox;
  return [h("section", { class: "box" }, wait.length ? h("div", { class: "item" }, h("h3", {}, L.carry), h("p", {}, L.carryWhy(wait.length)), btn(L.carryBtn, carry(me().pack, wait.map((x) => x.token), "driver phone"), true), h("p", { class: "soft" }, L.carrySim)) : null,
    codes.length ? h("div", { class: "item" }, h("h3", {}, L.codes), codes.map((c) => h("p", { class: "digits" }, c.replace(/(...)(...)(...)/, "$1 $2 $3"))), h("p", {}, L.codesWhy)) : null,
    mine.map((o) => h("div", { class: "item" }, h("h3", {}, o.label), h("p", { class: "warn" }, `${L.waiting}, ${when(o.at)}`))), !wait.length && !codes.length && !mine.length ? h("p", {}, L.empty) : null)];
}
function workView(k) {
  const L = t();
  return [h("section", { class: "box" }, k.s.jobs.length ? k.s.jobs.map((j) => h("div", { class: "item" }, h("h3", {}, `${nameOf(j)} ${j.pack}`), h("p", {}, h("b", { class: "bad" }, L.job[j.what]), `. ${j.user}, ${j.area}.`),
    h("p", {}, h("a", { class: "button", href: `/battery#room=${me().room}&pack=${j.pack}`, target: "_blank" }, L.genuine)), j.tokens.length ? [btn(L.carryBtn, carry(j.pack, j.tokens, "technician's phone"), true), h("p", { class: "soft" }, L.carrySim)] : null,
    h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/visits`, { id: crypto.randomUUID(), pack: j.pack, inspected: d.get("ok") === "on", note: d.get("note"), at: Math.floor(Date.now() / 1000) }, `${L.save}: ${j.pack}`); toast(now ? L.saved : L.kept); e.target.reset(); await refresh(); }) },
      h("label", {}, L.note, h("textarea", { name: "note", maxlength: 600 })), h("label", { class: "tick" }, h("input", { type: "checkbox", name: "ok" }), ` ${L.inspected}`), h("button", { class: "wide" }, L.save)))) : h("p", { class: "words" }, L.noWork))];
}
let askInstall = null;
function moreView() {
  const L = t(), m = me();
  return [h("section", { class: "box" }, h("h2", {}, L.mine), mem.machines.map((x) => { const k = mem.known[idOf(x)]?.s.pack, on = idOf(x) === mem.current; return h("div", { class: "item" }, h("button", { type: "button", class: `wide ${on ? "main" : ""}`, onclick: () => { mem.current = idOf(x); keep(); tab = x.role === "tech" ? "work" : "machine"; draw(true); refresh(); } }, x.role === "tech" ? L.tech : `${k ? nameOf(k) : ""} ${x.pack}`)); }), h("p", { class: "soft" }, L.add)),
    h("section", { class: "box" }, askInstall ? btn(L.install, async () => { await askInstall.prompt(); askInstall = null; draw(true); }, true) : h("p", {}, L.installHow), m.role === "user" ? h("a", { class: "button wide", href: `/driver#room=${m.room}&pack=${m.pack}&key=${m.key}`, target: "_blank" }, L.full) : null,
      btn(L.remove, () => { const id = mem.current; mem.machines = mem.machines.filter((x) => idOf(x) !== id); delete mem.known[id]; mem.outbox = mem.outbox.filter((o) => o.to !== id); mem.current = mem.machines[0] ? idOf(mem.machines[0]) : null; tab = me()?.role === "tech" ? "work" : "machine"; keep(); draw(true); refresh(); }))];
}
function startView() {
  const L = t();
  return h("section", { class: "start" }, h("img", { src: "/icons/mohar-192.png", alt: "" }), h("h1", {}, L.hello), h("p", {}, L.helloWhy), btn(L.demo, async () => {
    const f = await call("/api/rooms", {}, null), lender = { key: f.consoleKey }, link = async (pack, what) => (await call(`/api/rooms/${f.room}/packs/${pack}/${what}-link`, {}, lender)).key;
    remember({ room: f.room, role: "tech", key: await link("DL-ER-0412", "technician") });
    for (const pack of ["PUMP-0101", "DL-ER-0415", "DL-ER-0412"]) remember({ room: f.room, pack, role: "user", key: await link(pack, "driver") });
    tab = "machine"; draw(true); await refresh();
  }, true), h("p", { class: "soft" }, L.add));
}
let drawn = "";
function draw(force = false) {
  const m = me(), k = m && mem.known[idOf(m)], L = t(), tabs = m?.role === "tech" ? ["work", "bag", "more"] : ["machine", "help", "bag", "more"]; if (m && !tabs.includes(tab)) tab = tabs[0];
  document.documentElement.lang = mem.lang; $("#lang").textContent = mem.lang === "hi" ? "English" : "हिंदी"; $("#title").textContent = !m ? "Mohar" : m.role === "tech" ? L.tech : k ? `${k.s.pack.driver}, ${m.pack}` : m.pack; banner();
  const sig = JSON.stringify([m, tab, mem.lang, offline, mem.outbox.length, k?.s.jobs ?? [k?.s.pack && { ...k.s.pack, lat: 0, lng: 0, soc: 0, temp: 0, agent: { ...k.s.pack.agent, clock: 0, stoppedAt: 0, usedMah: 0, temp: 0, logSeq: 0, logHead: 0, warmSeconds: 0 } }, k?.s.codes, k?.s.explain.text]]);
  // While somebody is typing, a background refresh must not take the words away.
  if (!force && (sig === drawn || document.activeElement?.closest?.("form"))) return; drawn = sig;
  $("#tabs").hidden = !m; show("#tabs", !m ? null : tabs.map((x) => h("button", { type: "button", ...(x === tab && { "aria-current": "page" }), onclick: () => { tab = x; draw(true); scrollTo(0, 0); } }, `${L[x]}${x === "bag" && bagCount(k) ? ` (${bagCount(k)})` : ""}`)));
  show("#view", !m ? startView() : tab === "more" ? moreView() : tab === "bag" ? bagView(k) : !k ? h("section", { class: "box" }, h("p", { class: "words" }, L.unknown)) : tab === "work" ? workView(k) : tab === "help" ? helpView(k) : machineView(k));
}
const bagCount = (k) => mem.outbox.length + (k?.s.codes?.length ?? 0) + (k?.s.pack?.pending?.length ?? 0);

$("#lang").onclick = () => { mem.lang = mem.lang === "hi" ? "en" : "hi"; keep(); draw(true); refresh(); };
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); askInstall = e; draw(tab === "more"); });
addEventListener("offline", () => { setOffline(true); draw(true); }); addEventListener("online", () => { flush(); refresh(); });
takeLink(); draw(true); flush(); refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { flush(); refresh(); } });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/app" }).catch((e) => console.error("offline support:", e.message));
