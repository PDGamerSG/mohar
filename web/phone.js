// The phone app, for the person who uses a battery and for the technician who visits it.
// Without a network it still opens, shows what it last knew and how old that is, holds paid codes and sealed commands,
// and keeps appeals and visit notes in a bag until the network returns.
import { h, $, show, rupees, speak } from "/app.js";
import { picture } from "/art.js";
import { payRent } from "/pay.js";
import { connect } from "/near.js";
import { inApp, scanCode } from "/keys.js";
import { sendAll, weigh } from "/accounts.js";

const T = {
  hi: { machine: "बैटरी", help: "मदद", bag: "थैला", more: "और", work: "काम", on: "चालू है", off: "बंद है", capped: "सीमित है", unknown: "अभी पता नहीं", offline: (t) => `नेटवर्क नहीं है। यह जानकारी ${t} की है।`, never: "नेटवर्क नहीं है। यह फ़ोन अभी इस बैटरी के बारे में कुछ नहीं जानता।",
    pay: "किराया दें", day: (n) => `${n} दिन`, payNow: (r) => `${r} UPI से दें`, simulated: "यह डेमो है। असली पैसे नहीं कटते।", payOffline: "भुगतान के लिए नेटवर्क चाहिए।", spare: "एक दिन का कोड ख़रीदकर रखें", spareWhy: "कोड बिना नेटवर्क के भी बैटरी पर चलता है।", listen: "सुनें", stopAt: (t) => `रोक की योजना: ${t}`, notWhile: "इस्तेमाल के दौरान कभी नहीं रुकेगी।", waits: "रोक का समय हो गया है, पर बैटरी सुरक्षित समय का इंतज़ार कर रही है।", paidUntil: (t) => `${t} तक किराया भरा है`, yours: "पूरा भुगतान हो गया। बैटरी आपकी है।", due: (r) => `${r} बाकी`,
    appeal: "रक्षक से अपील करें", appealWhy: "स्वतंत्र रक्षक फ़ैसला करता है, कंपनी नहीं। अपील खुली रहने तक कोई बैटरी नहीं रोक सकता।", wrong: "क्या गलत है?", own: "अपने शब्दों में", send: "अपील भेजें", sent: "अपील रक्षक के पास है।", kept: "नेटवर्क आते ही भेजी जाएगी।", open: "आपकी अपील रक्षक के पास है।", answered: "कंपनी ने जवाब दिया है। अब रक्षक फ़ैसला करेगा।", won: "रक्षक ने आपके पक्ष में फ़ैसला दिया।", lost: "रक्षक ने कंपनी के पक्ष में फ़ैसला दिया।",
    drive: "चलाएँ", hired: "किराये का चालक", safe: "आप चला सकते हैं", until: (t) => `${t} तक`, noEnd: "अभी कोई रोक तय नहीं है।", askOwner: "यह बैटरी बंद है। मालिक से बात करें।", noChargeNow: "यह चार्ज नहीं होगी। बचे चार्ज पर ही चलेगी।", ownerOnly: "मालिक का हिसाब आपको नहीं दिखता।",
    collect: "वसूली", agentIs: (a) => `एजेंट ${a}`, held: (x) => `आपके पास ${x} नकद है। इसे कार्यालय में जमा करें।`, plan: "कल के लिए सूचना दें", planned: (f, c) => `ग्राहक को सूचना गई। समय: ${f}। आपका कोड ${c} है।`, leave: "इन्होंने रक्षक से मदद माँगी है। अभी न जाएँ।", cashIn: "नकद लिया, रुपये", give: "रसीद दें", gave: (d) => `रसीद बन गई। ${d} दिन जुड़ गए।`, mineTaken: "दी गई रसीदें", see: "रसीद देखें", handed: "जमा हो गया", notHanded: "जमा करना बाकी",
    stuck: "पैसे कट गए, पर जुड़े नहीं", stuckWhy: "UPI ऐप में 12 अंक का नंबर (UTR) देखें। बैंक के जवाब तक, ज़्यादा से ज़्यादा पाँच दिन, कोई रोक नहीं लगेगी।", utr: "बैंक का नंबर, 12 अंक", sum: "रुपये", look: "पैसे खोजें", bank: { waiting: (x) => `${x} बैंक में खोजे जा रहे हैं। दोबारा पैसे न दें।`, arrived: (x) => `${x} मिल गए और जुड़ गए।`, returned: (x) => `${x} बैंक ने आपके खाते में लौटा दिए।`, silent: (x) => `${x} के बारे में बैंक ने जवाब नहीं दिया। अपने बैंक से शिकायत करें।` },
    waitingFor: "मेरी शिकायतें", caseName: { answer: "अपील: कंपनी का जवाब", decision: "अपील: रक्षक का फ़ैसला", repair: "ख़राब बैटरी", payment: "बैंक में अटके पैसे", papers: "आख़िरी भुगतान के बाद के काग़ज़", theft: "चोरी" }, by: (d) => `${d} तक`, lateBy: "देर हो चुकी है",
    theft: "चोरी हो गई", theftWhy: "पहले 112 पर फ़ोन करें। दर्ज करते ही हर स्टेशन और ख़रीदार को चेतावनी मिलती है, और कंपनी को सही जगह दिखती है। चोर का पीछा न करें।", theftNow: "चोरी दर्ज करें", theftOpen: (n) => `चोरी दर्ज है, नंबर ${n}। मिलने पर हमें बताएँ।`, fir: "पुलिस का FIR नंबर", firSave: "नंबर जोड़ें", theftFile: "पुलिस और बीमा के लिए काग़ज़", theftBack: "वापस मिल गई", theftAsked: (n) => `दर्ज हो गया। ${n} दिन न गिने जाएँ, यह रक्षक से पूछा गया है।`, theftDone: "दर्ज हो गया।", seenAt: (x) => `दिखी: ${x}`,
    papers: "मेरे काग़ज़", recordWhy: "अगले क़र्ज़ के लिए अपना भुगतान रिकॉर्ड दिखाएँ। यह आपका है। 30 दिन तक मान्य।", record: "भुगतान रिकॉर्ड बनाएँ", closing: "पूरा भुगतान प्रमाणपत्र", towards: (x) => `${x} अगले दिन के लिए जमा है।`,
    cannot: "मैं काम नहीं कर सकता", cannotWhy: "बैटरी ख़राब हो, गाड़ी ज़ब्त हो या आप बीमार हों, तो उन दिनों का किराया न गिना जाए। रक्षक फ़ैसला करता है। माफ़ी नहीं, समझौता उतने दिन आगे बढ़ता है।", howMany: "कितने दिन?", askDays: "दिन माँगें", granted: (n) => `${n} दिन नहीं गिने जाएँगे।`, away: { fault: "बैटरी ख़राब है", seized: "गाड़ी ज़ब्त हो गई", ill: "मैं बीमार या घायल हूँ", family: "घर में मौत या आपात स्थिति" },
    reasons: { paid: "मैंने पैसे दे दिए हैं", amount: "रक़म गलत है", agreed: "ज़्यादा समय तय हुआ था", broken: "बैटरी काम नहीं करती", other: "कुछ और" }, sos: "4 घंटे आपातकालीन अनलॉक", sosWhy: "30 दिन में एक बार, मुफ़्त। असली बैटरी पर यह बटन बैटरी पर ही होता है और बिना नेटवर्क चलता है।", sosOk: "4 घंटे के लिए चालू।", sosNo: "यह पहले ही इस्तेमाल हो चुका है।", needNet: "इसके लिए नेटवर्क चाहिए।",
    codes: "बिना नेटवर्क के कोड", codesWhy: "बैटरी के कीपैड पर टाइप करें। हर कोड एक दिन देता है।", noCodes: "कोई कोड नहीं।", carry: "बैटरी के लिए सीलबंद संदेश", carryWhy: (n) => `बैटरी पर नेटवर्क नहीं है। यह फ़ोन ${n} संदेश ले जा रहा है। बैटरी के पास जाकर भेजें।`, carryBtn: "ब्लूटूथ से भेजें", carrySim: "इस डेमो में ब्लूटूथ हमारा सर्वर बनता है, इसलिए नेटवर्क चाहिए।", taken: "बैटरी ने मान लिया।", refused: "बैटरी ने मना किया", waiting: "भेजने के लिए रखा है", empty: "थैला खाली है।",
    mine: "इस फ़ोन पर", add: "बैटरी जोड़ने के लिए उसका लिंक या QR कोड खोलें।", remove: "इस फ़ोन से हटाएँ", install: "फ़ोन पर ऐप लगाएँ", installHow: "ब्राउज़र के मेन्यू में “होम स्क्रीन पर जोड़ें” चुनें।", full: "पूरा पेज खोलें", demo: "डेमो बैटरी से आज़माएँ", scan: "कोड स्कैन करें", others: "दूसरे ऐप", badKey: "यह कोड काम नहीं करता। कुछ नहीं बदला गया। कंपनी से नया कोड माँगें।", addThis: "इसे अपने फ़ोन में जोड़ें?", addWhy: "जोड़ने के बाद यहाँ दिया किराया इसी बैटरी का होगा। सिर्फ़ अपनी बैटरी या अपना काम जोड़ें।", yes: "जोड़ें", no: "रद्द करें", foreign: "यह Mohar का कोड नहीं है। इसे न खोलें।", hello: "आपकी बैटरी, आपका हिसाब, आपका हक़", helloWhy: "किराया दें, रोक की वजह जानें, और गलत लगे तो स्वतंत्र रक्षक से अपील करें। नेटवर्क न हो तब भी ऐप खुलता है।",
    near: "बैटरी से जुड़ें", nearWhy: "ब्लूटूथ से सीधे बैटरी से पूछें। सिर्फ़ आपका फ़ोन पढ़ सकता है।", nearOk: "असली बैटरी है। जवाब सिर्फ़ इस फ़ोन के लिए है।", nearBad: "यह आपकी बैटरी नहीं है। इसे चार्ज न करें।", soc: "चार्ज", heat: "तापमान", noWork: "अभी कोई काम नहीं।", job: { fault: "ख़राब बताई गई है", carry: "नेटवर्क नहीं है, संदेश रुके हैं", removed: "अपनी जगह से हटाई गई", hot: "बहुत गरम", sensor: "सेंसर ख़राब", log: "लॉग में गड़बड़ी" }, genuine: "असली है या नहीं, जाँचें", note: "आपने क्या देखा?", inspected: "मैंने बैटरी अपनी आँखों से जाँची", save: "दौरा दर्ज करें", saved: "दौरा दर्ज हो गया।", tech: "टेक्नीशियन" },
  en: { machine: "Battery", help: "Help", bag: "Bag", more: "More", work: "Work", on: "is on", off: "is off", capped: "is limited", unknown: "not known yet", offline: (t) => `No network. This is what your phone knew on ${t}.`, never: "No network, and this phone knows nothing about this battery yet.",
    pay: "Pay rent", day: (n) => `${n} day${n === 1 ? "" : "s"}`, payNow: (r) => `Pay ${r} by UPI`, simulated: "This is a demo. No money moves.", payOffline: "Paying needs a network.", spare: "Buy a one-day code to keep", spareWhy: "A code works on the battery even without a network.", listen: "Listen", stopAt: (t) => `A stop is planned for ${t}`, notWhile: "It never stops while you are using it.", waits: "The stop is due, but the battery is waiting for a safe moment.", paidUntil: (t) => `Rent is paid until ${t}`, yours: "Everything is paid. The battery is yours.", due: (r) => `${r} due`,
    appeal: "Appeal to the guardian", appealWhy: "An independent guardian decides, not the lender. While your appeal is open, nobody can stop the battery.", wrong: "What is wrong?", own: "In your own words", send: "Send the appeal", sent: "Your appeal is with the guardian.", kept: "It will be sent when the network returns.", open: "Your appeal is with the guardian.", answered: "The lender answered. The guardian decides next.", won: "The guardian decided for you.", lost: "The guardian decided for the lender.",
    drive: "Drive", hired: "Hired driver", safe: "You can drive", until: (t) => `until ${t}`, noEnd: "No limit is planned.", askOwner: "This battery is off. Talk to the owner.", noChargeNow: "It will not charge. It runs on the charge that is left.", ownerOnly: "You do not see what the owner owes.",
    collect: "Collect", agentIs: (a) => `Agent ${a}`, held: (x) => `You hold ${x} in cash. Hand it in at the office.`, plan: "Announce a visit for tomorrow", planned: (f, c) => `The customer was told. From ${f}. Your code is ${c}.`, leave: "This person asked the guardian for help. Do not visit now.", cashIn: "Cash taken, in rupees", give: "Give a receipt", gave: (d) => `Receipt made. ${d} day${d === 1 ? "" : "s"} added.`, mineTaken: "Receipts you gave", see: "Show the receipt", handed: "handed in", notHanded: "not handed in yet",
    stuck: "Money left my bank but is not counted", stuckWhy: "Find the 12-digit reference (UTR) in your UPI app. No limit can start while the bank looks for it, for at most five days.", utr: "Bank reference, 12 digits", sum: "Rupees", look: "Look for my money", bank: { waiting: (x) => `We are looking for ${x} at the bank. Do not pay twice.`, arrived: (x) => `${x} arrived and was counted.`, returned: (x) => `The bank sent ${x} back to your account.`, silent: (x) => `The bank did not answer about ${x}. Complain to your bank.` },
    waitingFor: "My cases", caseName: { answer: "Appeal: the lender's answer", decision: "Appeal: the guardian's decision", repair: "Broken battery", payment: "Money stuck at a bank", papers: "Papers after the last payment", theft: "Theft" }, by: (d) => `by ${d}`, lateBy: "late",
    theft: "It was stolen", theftWhy: "Call 112 first. Reporting it here warns every station and buyer, and shows the lender the exact place. Do not follow a thief.", theftNow: "Report the theft", theftOpen: (n) => `Theft reported, case ${n}. Tell us when it is back.`, fir: "Police FIR number", firSave: "Add the number", theftFile: "Paper for police and insurer", theftBack: "I have it back", theftAsked: (n) => `Noted. We asked the guardian not to count ${n} day${n === 1 ? "" : "s"}.`, theftDone: "Noted.", seenAt: (x) => `Seen at ${x}`,
    papers: "My papers", recordWhy: "Show your payment record to the next lender. It belongs to you. Valid for 30 days.", record: "Make my payment record", closing: "Fully paid certificate", towards: (x) => `${x} is saved towards the next day.`,
    cannot: "I cannot work", cannotWhy: "If the battery is broken, the vehicle was seized or you are ill, those days should not count. The guardian decides. Nothing is forgiven: the contract ends that many days later.", howMany: "How many days?", askDays: "Ask for the days", granted: (n) => `${n} day${n === 1 ? "" : "s"} will not count.`, away: { fault: "The battery is broken", seized: "The authorities took my vehicle", ill: "I am ill or injured", family: "A death or an emergency in my family" },
    reasons: { paid: "I have already paid", amount: "The amount is wrong", agreed: "We agreed on more time", broken: "The battery does not work", other: "Something else" }, sos: "Emergency unlock for 4 hours", sosWhy: "Free, once in 30 days. On a real battery this button is on the battery and needs no network.", sosOk: "On for 4 hours.", sosNo: "It was used already.", needNet: "This needs a network.",
    codes: "Codes for no network", codesWhy: "Type one on the battery's keypad. Each gives one day.", noCodes: "No codes.", carry: "Sealed messages for the battery", carryWhy: (n) => `The battery has no network. This phone carries ${n} message${n === 1 ? "" : "s"} for it. Go near the battery and send.`, carryBtn: "Send over Bluetooth", carrySim: "In this demo our server plays the Bluetooth radio, so it needs a network.", taken: "The battery accepted it.", refused: "The battery refused", waiting: "Waiting to be sent", empty: "The bag is empty.",
    mine: "On this phone", add: "To add a battery, open its link or scan its QR code.", remove: "Remove from this phone", install: "Install the app", installHow: "Choose “Add to Home Screen” in your browser's menu.", full: "Open the full page", demo: "Try it with demo batteries", scan: "Scan a code", others: "Other apps", badKey: "This code does not work. Nothing was changed. Ask the lender for a new one.", addThis: "Add this to your phone?", addWhy: "Rent that you pay here would count for this battery. Add only what is yours or your work.", yes: "Add it", no: "Cancel", foreign: "This is not a Mohar code. Do not open it.", hello: "Your battery, your account, your rights", helloWhy: "Pay rent, see why a stop is planned, and appeal to an independent guardian if it is wrong. The app opens without a network too.",
    near: "Connect to the battery", nearWhy: "Ask the battery itself, over Bluetooth. Only your phone can read the answer.", nearOk: "This is the genuine battery. The answer is for this phone only.", nearBad: "This is not your battery. Do not charge it.", soc: "Charge", heat: "Temperature", noWork: "No work right now.", job: { fault: "Reported broken", carry: "No network, messages are waiting", removed: "Removed from its place", hot: "Too hot", sensor: "Sensor is broken", log: "Its log does not add up" }, genuine: "Check that it is genuine", note: "What did you see?", inspected: "I inspected the battery myself", save: "Save the visit", saved: "Visit saved.", tech: "Technician" },
};
const NAME = { hi: { battery: "बैटरी", care: "ई-एम्बुलेंस", custom: "बैटरी" }, en: { battery: "Battery", care: "E-ambulance", custom: "Battery" } };

// ---- what this phone remembers ----
let near = null; // the last direct answer from a battery, for the battery on screen
const KEY = "mohar-phone", own = () => { try { return JSON.parse(localStorage.getItem("mohar-my-lang")); } catch { return null; } }, blank = { lang: !inApp ? "hi" : own() ?? ((navigator.language ?? "en").startsWith("hi") ? "hi" : "en"), machines: [], current: null, known: {}, outbox: [] };
const mem = (() => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { ...blank }; } })();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { toast("This phone's storage is full.", true); } };
const t = () => T[mem.lang], idOf = (m) => `${m.room}/${m.role === "user" ? m.pack : m.role === "hired" ? `hired-${m.pack}` : m.role}`, me = () => mem.machines.find((m) => idOf(m) === mem.current) ?? mem.machines[0];
const when = (s) => new Date(s * 1000).toLocaleString(mem.lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", numberingSystem: "latn" });
const nameOf = (p) => p.custom?.title ?? p.title ?? NAME[mem.lang][p.machine];
function remember(m) { const i = mem.machines.findIndex((x) => idOf(x) === idOf(m)); if (i < 0) mem.machines.push(m); else mem.machines[i] = m; mem.current = idOf(m); keep(); }
/** What a link says. Nothing is believed yet. */
function fromLink(hash) {
  const q = new URLSearchParams(hash.slice(1)), room = q.get("room"), key = q.get("key"), pack = q.get("pack"), role = { tech: "tech", collect: "collect", hired: "hired" }[q.get("role")];
  if (!/^[a-z2-9]{10}$/.test(room ?? "") || !key || (!pack && !role)) return null;
  return role ? { room, key, role, ...(role === "hired" && { pack }) } : { room, key, pack, role: "user" };
}
/** A question that fills the screen until somebody answers it. */
let question = null;
const askFirst = (m, name) => new Promise((done) => { const L = t(), end = (x) => () => { question = null; draw(true); done(x); }; question = () => h("section", { class: "box" }, h("h2", {}, L.addThis), h("p", { class: "words" }, h("b", {}, name)), h("p", {}, L.addWhy), btn(L.yes, end(true), true), btn(L.no, end(false))); draw(true); scrollTo(0, 0); });
/** Adds an account from a link or a code. The key is tried first, so a forged code cannot take the place of a good key. On a phone that has accounts already, the person decides. */
async function add(m) {
  const had = mem.machines.find((x) => idOf(x) === idOf(m)); if (had?.key !== m.key) {
    const { verdict, state } = await weigh(() => call(base(m), undefined, m)); if (verdict !== "good") throw new Error(verdict === "refused" ? t().badKey : t().needNet);
    const name = m.role === "tech" ? t().tech : m.role === "collect" ? t().agentIs("A-7") : m.role === "hired" ? `${t().hired}, ${m.pack}` : `${state.pack.driver}, ${m.pack}`; if (!had && mem.machines.length && !(await askFirst(m, name))) return;
  }
  remember(m); tab = HOME[m.role]; draw(true); flush(); await refresh();
}
/** A code from the scanner. An owner's card opens the owner's app, everything that is not ours opens nothing. */
async function arrive(link) {
  let u; try { u = new URL(link); } catch { throw new Error(t().foreign); } if (u.origin !== location.origin || !["/app", "/my"].includes(u.pathname)) throw new Error(t().foreign);
  if (u.pathname === "/my") { location.href = u.href; return; } const m = fromLink(u.hash); if (!m) throw new Error(t().foreign); await add(m);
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
const base = (m = me()) => (m.role === "tech" ? `/api/rooms/${m.room}/technician` : m.role === "collect" ? `/api/rooms/${m.room}/collector` : m.role === "hired" ? `/api/rooms/${m.room}/hired/${m.pack}` : `/api/rooms/${m.room}/driver/${m.pack}`);
function setOffline(v) { if (v !== offline) { offline = v; banner(); if (!v) flush(); } }
function banner() { const k = me() && mem.known[mem.current]; $("#net").hidden = !offline; $("#net").textContent = offline ? (k ? t().offline(when(k.at)) : t().never) : ""; }
function toast(text, bad = false) { clearTimeout(toastTimer); $("#toast").textContent = text; $("#toast").className = bad ? "bad" : ""; toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 6000); }
const doing = (f) => async (ev) => { ev?.preventDefault?.(); const b = ev?.submitter ?? ev?.currentTarget; if (b) b.disabled = true; try { await f(ev); } catch (e) { toast(e.message, true); } finally { if (b) b.disabled = false; } };

let loading = false;
async function refresh() {
  const m = me(); if (!m || loading) return; loading = true;
  try { const s = await call(m.role !== "user" ? base() : `${base()}?lang=${mem.lang}`); if (idOf(m) !== mem.current) return; mem.known[idOf(m)] = { at: Math.floor(Date.now() / 1000), s, lang: mem.lang }; keep(); draw(); }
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
    const sent = mem.outbox.slice(), { left, told } = await sendAll(sent, async (o) => { const m = mem.machines.find((x) => idOf(x) === o.to); if (m) await call(o.path, o.body, m); });
    // Something new can have been put into the bag while these were on their way.
    mem.outbox = [...left, ...mem.outbox.filter((o) => !sent.includes(o))]; keep(); const last = told.at(-1); if (last) toast(last.error ? `${last.item.label}: ${last.error.message}` : `${last.item.label} ✓`, !!last.error);
  } finally { flushing = false; draw(true); refresh(); }
}

// ---- screens ----
const btn = (text, f, main = false) => h("button", { type: "button", class: `wide ${main ? "main" : ""}`, onclick: doing(f) }, text);
let days = 1;
function machineView(k) {
  const s = k.s, p = s.pack, a = p.agent, L = t(), late = a.creditUntil <= s.now;
  const pay = async (channel) => { if (inApp && s.provider !== "simulated") { location.href = `/driver-pay#room=${me().room}&pack=${me().pack}&key=${me().key}`; return; } // real money moves in the browser, because its window is not ours
    const r = await payRent(base(), { days: channel === "code" ? 1 : days, channel, razorpayKey: s.razorpayKey, pack: p.id, call: (u, b) => call(u, b) }); if (!r.already) toast(r.receipt); await refresh(); };
  return [
    h("section", { class: "hero" }, picture(p.machine, { on: p.on, moving: p.on && p.speed > 0, sealed: true, label: `${nameOf(p)} ${p.on ? "on" : "off"}` }),
      h("h1", { class: `state ${p.on ? "" : "bad"}` }, `${nameOf(p)} ${!p.on ? L.off : a.limited ? L.capped : L.on}`),
      h("p", { class: "words" }, a.released ? L.yours : late ? h("b", { class: "bad" }, L.due(rupees(p.due))) : L.paidUntil(when(a.creditUntil))),
      p.loan.carry && !a.released ? h("p", { class: "words" }, L.towards(rupees(p.loan.carry))) : null, p.visit ? h("p", { class: "words" }, (k.s.notices.find((n) => n.what === "visit") ?? {})[mem.lang === "en" ? "en" : "text"] ?? "") : null,
      a.pauseAt && p.on ? h("p", { class: "words" }, a.pauseAt > s.now ? `${L.stopAt(when(a.pauseAt))}. ${L.notWhile}` : L.waits) : null,
      h("p", { class: "words", lang: k.lang }, k.lang === mem.lang ? s.explain.text : mem.lang === "en" ? s.explain.en : s.explain.text),
      h("p", { class: "words" }, h("button", { type: "button", onclick: doing(() => speak(s.explain.text, s.explain.lang)) }, L.listen))),
    p.machine !== "battery" ? null : h("section", { class: "box" }, h("h2", {}, L.near), near?.id === mem.current ? [h("p", { class: near.genuine ? "ok" : "bad" }, near.genuine ? L.nearOk : L.nearBad), near.genuine ? h("p", { class: "words" }, `${L.soc} ${near.charge}%, ${L.heat} ${near.temperature} °C`) : null] : h("p", {}, L.nearWhy),
      btn(L.near, async () => { const id = mem.current; near = { id, ...(await connect(call, base(), `/api/rooms/${me().room}/radio/${me().pack}`)) }; draw(true); }), h("p", { class: "soft" }, L.carrySim)),
    a.released ? null : h("section", { class: "box" }, h("h2", {}, L.pay), offline ? h("p", {}, L.payOffline) : [
      h("div", { class: "days", role: "group", "aria-label": L.pay }, [1, 2, 7].map((n) => h("button", { type: "button", "aria-pressed": String(days === n), onclick: () => { days = n; draw(true); } }, L.day(n)))),
      btn(L.payNow(rupees(p.loan.dailyRent * days)), () => pay("app"), true), btn(L.spare, () => pay("code")), h("p", { class: "soft" }, `${L.spareWhy} ${s.provider === "simulated" ? L.simulated : ""}`)]),
    a.released ? null : h("section", { class: "box" }, h("h2", {}, L.stuck), p.stuck ? h("p", { class: { waiting: "warn", arrived: "ok" }[p.stuck.state] ?? "words" }, L.bank[p.stuck.state](rupees(p.stuck.amount))) : null, mem.outbox.some((o) => o.to === mem.current && o.path.endsWith("/stuck")) ? h("p", { class: "warn" }, L.kept) : p.stuck?.state === "waiting" ? null : [h("p", {}, L.stuckWhy),
      h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/stuck`, { ref: d.get("ref"), rupees: Number(d.get("r")) }, L.stuck); toast(now ? `${L.look} ✓` : L.kept); e.target.reset(); await refresh(); draw(true); }) },
        h("label", {}, L.utr, h("input", { name: "ref", inputmode: "numeric", pattern: "[0-9]{12}", maxlength: 12, required: true })), h("label", {}, L.sum, h("input", { name: "r", type: "number", min: 1, max: 100000, required: true })), h("button", { class: "wide" }, L.look))]),
  ];
}
function helpView(k) {
  const p = k.s.pack, a = p.appeal, L = t(), queued = mem.outbox.some((o) => o.to === mem.current && o.path.endsWith("/dispute"));
  return [
    p.waiting?.length ? h("section", { class: "box" }, h("h2", {}, L.waitingFor), p.waiting.map((c) => h("p", { class: "words" }, h("b", {}, L.caseName[c.kind] ?? c.name), `, ${c.no}${c.due ? `, ${L.by(when(c.due))}` : ""}`, c.late ? h("span", { class: "bad" }, `, ${L.lateBy}`) : null))) : null,
    h("section", { class: "box" }, h("h2", {}, L.appeal), a && h("p", { class: "words" }, a.ruling ? `${a.ruling.days ? L.granted(a.ruling.days) : a.ruling.favour === "user" ? L.won : L.lost} “${a.ruling.why}”` : a.answer ? L.answered : L.open), queued && h("p", { class: "warn" }, L.kept),
      (!a || a.ruling) && !queued && h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/dispute`, { reason: d.get("reason"), words: d.get("words") }, L.appeal); toast(now ? L.sent : L.kept); await refresh(); }) },
        h("p", {}, L.appealWhy), h("label", {}, L.wrong, h("select", { name: "reason" }, Object.entries(L.reasons).map(([v, x]) => h("option", { value: v }, x)))), h("label", {}, L.own, h("textarea", { name: "words", maxlength: 600 })), h("button", { class: "wide main" }, L.send))),
    (!a || a.ruling) && !queued ? h("section", { class: "box" }, h("h2", {}, L.cannot), h("p", {}, L.cannotWhy), h("form", { onsubmit: doing(async (e) => { const d = new FormData(e.target), now = await sendOrKeep(`${base()}/dispute`, { reason: d.get("reason"), words: d.get("words"), days: Number(d.get("days")) }, L.cannot); toast(now ? L.sent : L.kept); await refresh(); }) },
      h("label", {}, L.wrong, h("select", { name: "reason" }, Object.entries(L.away).map(([v, x]) => h("option", { value: v }, x)))), h("label", {}, L.howMany, h("input", { name: "days", type: "number", min: 1, max: 31, value: 3, required: true })), h("label", {}, L.own, h("textarea", { name: "words", maxlength: 600 })), h("button", { class: "wide" }, L.askDays))) : null,
    h("section", { class: "box" }, h("h2", {}, L.theft), p.theft ? [h("p", { class: "bad" }, L.theftOpen(p.theft.no)), p.theft.seen.map((x) => h("p", { class: "words" }, `${L.seenAt(x.station)}, ${when(x.at)}`)), p.theft.fir ? h("p", { class: "words" }, `${L.fir}: ${p.theft.fir}`) : null,
      h("form", { onsubmit: doing(async (e) => { await call(`${base()}/stolen/police`, { fir: new FormData(e.target).get("fir") }); await refresh(); draw(true); }) }, h("label", {}, L.fir, h("input", { name: "fir", maxlength: 40, required: true })), h("button", { class: "wide" }, L.firSave)),
      btn(L.theftFile, paper("theft-file")), btn(L.theftBack, async () => { const r = await call(`${base()}/stolen/back`, {}); toast(r.asked ? L.theftAsked(r.days) : L.theftDone); await refresh(); draw(true); }, true)]
      : mem.outbox.some((o) => o.to === mem.current && o.path.endsWith("/stolen")) ? h("p", { class: "warn" }, L.kept) : [h("p", {}, L.theftWhy), h("form", { onsubmit: doing(async (e) => { const now = await sendOrKeep(`${base()}/stolen`, { words: new FormData(e.target).get("words") }, L.theft); toast(now ? L.theftDone : L.kept); await refresh(); draw(true); }) }, h("label", {}, L.own, h("textarea", { name: "words", maxlength: 600 })), h("button", { class: "wide" }, L.theftNow))]),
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
/** A hired driver needs one answer: can I drive today? */
function hiredView(k) {
  const s = k.s, L = t();
  return [h("section", { class: "hero" }, picture(s.machine, { on: s.on, moving: s.moving, sealed: true, label: `${nameOf(s)} ${s.on ? "on" : "off"}` }), h("h1", { class: `state ${s.on ? "" : "bad"}` }, s.on ? `${L.safe}${s.safeUntil ? ` ${L.until(when(s.safeUntil))}` : ""}` : L.askOwner), h("p", { class: "words" }, !s.on ? "" : s.waiting ? L.waits : s.safeUntil ? L.notWhile : L.noEnd), s.noCharge ? h("p", { class: "words" }, h("b", { class: "bad" }, L.noChargeNow)) : null, h("p", { class: "words" }, L.ownerOnly)),
    s.emergency ? h("section", { class: "box" }, h("h2", {}, L.sos), h("p", {}, L.sosWhy), btn(L.sos, async () => { const r = await call(`${base()}/emergency`, {}); toast(r.accepted ? L.sosOk : L.sosNo, !r.accepted); await refresh(); draw(true); })) : null];
}
/** The agent's list. A receipt needs a network, because the driver must be credited at the same moment. */
function collectView(k) {
  const L = t(), s = k.s;
  return [s.held ? h("section", { class: "box" }, h("p", { class: "words" }, L.held(rupees(s.held)))) : null,
    h("section", { class: "box" }, s.list.length ? s.list.map((c) => h("div", { class: "item" }, h("h3", {}, `${c.user}, ${nameOf(c)} ${c.pack}`), h("p", {}, `${c.area}. ${L.due(rupees(c.due))}.`), c.leave ? h("p", { class: "warn" }, L.leave) : c.visit ? h("p", { class: "ok" }, L.planned(when(c.visit.from), c.visit.code)) : btn(L.plan, async () => { await call(`${base()}/visits`, { pack: c.pack }); await refresh(); draw(true); }),
      h("form", { onsubmit: doing(async (e) => { const f = e.target; f.dataset.id ||= crypto.randomUUID(); const r = await call(`${base()}/cash`, { id: f.dataset.id, pack: c.pack, rupees: Number(new FormData(f).get("r")) }); delete f.dataset.id; toast(L.gave(r.days)); await refresh(); draw(true); }) }, h("label", {}, L.cashIn, h("input", { name: "r", type: "number", min: 1, max: 20000, inputmode: "numeric", required: true })), h("button", { class: "wide main", disabled: offline }, L.give)))) : h("p", { class: "words" }, L.noWork)),
    s.taken.length ? h("section", { class: "box" }, h("h2", {}, L.mineTaken), s.taken.map((c) => h("div", { class: "item" }, h("h3", {}, `${c.no}, ${rupees(c.amount)}`), h("p", {}, `${c.pack}, ${when(c.at)}, ${c.settledAt ? L.handed : L.notHanded}.`), h("a", { class: "button", href: c.paper, target: "_blank" }, L.see)))) : null];
}
/** Papers open in their own page, which checks the signature. The window opens first, or a phone would block it. */
const paper = (what) => async () => { if (inApp) { location.href = (await call(`${base()}/${what}`)).path; return; } const w = open("about:blank", "_blank"); try { const { path } = await call(`${base()}/${what}`); if (w) w.location.href = path; else location.href = path; } catch (e) { w?.close(); throw e; } };
let askInstall = null;
function moreView() {
  const L = t(), m = me();
  return [h("section", { class: "box" }, h("h2", {}, L.mine), mem.machines.map((x) => { const k = mem.known[idOf(x)]?.s.pack, on = idOf(x) === mem.current; return h("div", { class: "item" }, h("button", { type: "button", class: `wide ${on ? "main" : ""}`, onclick: () => { mem.current = idOf(x); keep(); tab = HOME[x.role]; draw(true); refresh(); } }, x.role === "tech" ? L.tech : x.role === "collect" ? L.agentIs("A-7") : x.role === "hired" ? `${L.hired} ${x.pack}` : `${k ? nameOf(k) : ""} ${x.pack}`)); }), inApp ? [btn(L.scan, async () => arrive(await scanCode()), true), h("a", { class: "button wide", href: "/start#choose" }, L.others)] : h("p", { class: "soft" }, L.add)),
    m.role === "user" ? h("section", { class: "box" }, h("h2", {}, L.papers), h("p", {}, L.recordWhy), btn(L.record, paper("record")), mem.known[idOf(m)]?.s.pack.agent?.released ? btn(L.closing, paper("closing"), true) : null) : null,
    h("section", { class: "box" }, askInstall ? btn(L.install, async () => { await askInstall.prompt(); askInstall = null; draw(true); }, true) : inApp ? null : h("p", {}, L.installHow), m.role === "user" ? h("a", { class: "button wide", href: `/driver#room=${m.room}&pack=${m.pack}&key=${m.key}`, target: "_blank" }, L.full) : null,
      btn(L.remove, () => { const id = mem.current; mem.machines = mem.machines.filter((x) => idOf(x) !== id); delete mem.known[id]; mem.outbox = mem.outbox.filter((o) => o.to !== id); mem.current = mem.machines[0] ? idOf(mem.machines[0]) : null; tab = HOME[me()?.role ?? "user"]; keep(); draw(true); refresh(); }))];
}
function startView() {
  const L = t();
  return h("section", { class: "start" }, h("img", { src: "/icons/mohar-192.png", alt: "" }), h("h1", {}, L.hello), h("p", {}, L.helloWhy), btn(L.demo, async () => {
    const f = await call("/api/rooms", {}, null), lender = { key: f.consoleKey }, link = async (pack, what) => (await call(`/api/rooms/${f.room}/packs/${pack}/${what}-link`, {}, lender)).key;
    remember({ room: f.room, role: "tech", key: await link("DL-ER-0412", "technician") }); remember({ room: f.room, role: "collect", key: await link("DL-ER-0412", "collector") });
    for (const pack of ["DL-ER-0421", "DL-ER-0415", "DL-ER-0412"]) remember({ room: f.room, pack, role: "user", key: await link(pack, "driver") });
    tab = "machine"; draw(true); await refresh();
  }, !inApp), inApp ? [btn(L.scan, async () => arrive(await scanCode()), true), h("a", { class: "button wide", href: "/start#choose" }, L.others)] : h("p", { class: "soft" }, L.add));
}
let drawn = "";
function draw(force = false) {
  const m = me(), k = m && mem.known[idOf(m)], L = t(), tabs = m?.role === "tech" ? ["work", "bag", "more"] : m?.role === "collect" ? ["collect", "more"] : m?.role === "hired" ? ["drive", "more"] : ["machine", "help", "bag", "more"]; if (m && !tabs.includes(tab)) tab = tabs[0];
  document.documentElement.lang = mem.lang; $("#lang").textContent = mem.lang === "hi" ? "English" : "हिंदी"; $("#title").textContent = !m ? "Mohar" : m.role === "tech" ? L.tech : m.role === "collect" ? L.agentIs("A-7") : m.role === "hired" ? `${L.hired}, ${m.pack}` : k ? `${k.s.pack.driver}, ${m.pack}` : m.pack; banner();
  const sig = JSON.stringify([m, tab, mem.lang, offline, mem.outbox.length, k?.s.jobs ?? k?.s.list ?? (m?.role === "hired" ? k?.s && { ...k.s, now: 0 } : null) ?? [k?.s.pack && { ...k.s.pack, lat: 0, lng: 0, soc: 0, temp: 0, agent: { ...k.s.pack.agent, clock: 0, stoppedAt: 0, usedMah: 0, temp: 0, logSeq: 0, logHead: 0, warmSeconds: 0 } }, k?.s.codes, k?.s.explain.text]]);
  // While somebody is typing, a background refresh must not take the words away.
  if (!force && (sig === drawn || document.activeElement?.closest?.("form"))) return; drawn = sig;
  if (question) { $("#tabs").hidden = true; show("#view", question()); return; }
  $("#tabs").hidden = !m; show("#tabs", !m ? null : tabs.map((x) => h("button", { type: "button", ...(x === tab && { "aria-current": "page" }), onclick: () => { tab = x; draw(true); scrollTo(0, 0); } }, `${L[x]}${x === "bag" && bagCount(k) ? ` (${bagCount(k)})` : ""}`)));
  show("#view", !m ? startView() : tab === "more" ? moreView() : tab === "bag" ? bagView(k) : !k ? h("section", { class: "box" }, h("p", { class: "words" }, L.unknown)) : tab === "work" ? workView(k) : tab === "collect" ? collectView(k) : tab === "drive" ? hiredView(k) : tab === "help" ? helpView(k) : machineView(k));
}
const HOME = { hired: "drive", user: "machine", tech: "work", collect: "collect" };
const bagCount = (k) => mem.outbox.length + (k?.s.codes?.length ?? 0) + (k?.s.pack?.pending?.length ?? 0);

$("#lang").onclick = () => { mem.lang = mem.lang === "hi" ? "en" : "hi"; keep(); draw(true); refresh(); };
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); askInstall = e; draw(tab === "more"); });
addEventListener("offline", () => { setOffline(true); draw(true); }); addEventListener("online", () => { flush(); refresh(); });
if (inApp) { try { localStorage.setItem("mohar-app-last", "/app"); } catch { /* it starts with the choice */ } globalThis.moharBack = () => { const first = HOME[me()?.role ?? "user"]; if (!me() || tab === first) return false; tab = first; draw(true); scrollTo(0, 0); return true; }; }
const link = fromLink(location.hash); if (location.hash) history.replaceState(null, "", "/app"); // a key does not stay in the address
draw(true); flush(); refresh(); if (link) add(link).catch((e) => toast(e.message, true)); setInterval(() => { if (!document.hidden) refresh(); }, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { flush(); refresh(); } });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/app" }).catch((e) => console.error("offline support:", e.message));
