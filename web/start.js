// The first page of the Android app. The code that somebody was given says who they are, so there is nothing to choose if they have one.
import { h, $, show } from "/app.js";
import { inApp, scanCode } from "/keys.js";
import { appLink } from "/fleet-links.js";

const kept = (k, or) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } }, last = () => { try { return localStorage.getItem("mohar-app-last"); } catch { return null; } };
const T = {
  hi: { other: "English", head: "आपका Mohar", why: "मालिक, चालक, टेक्नीशियन या एजेंट: जो कोड आपको मिला है, वही बताता है कि आप कौन हैं।", scan: "कोड स्कैन करें", here: "इस फ़ोन पर", owner: "मालिक का ऐप", crew: "चालक और काम के ऐप", tryIt: "बिना कोड के आज़माएँ", tryWhy: "यह डेमो है। गाड़ियाँ और लोग काल्पनिक हैं, और असली पैसे नहीं कटते।", foreign: "यह Mohar का कोड नहीं है। इसे न खोलें।", net: "इसके लिए नेटवर्क चाहिए।",
    who: { my: "मेरी अपनी EV है", phone: "मैं किस्त पर चलाता हूँ", hired: "मैं किसी और की गाड़ी चलाता हूँ", technician: "मैं टेक्नीशियन हूँ", collector: "मैं नकद लेता हूँ" } },
  en: { other: "हिंदी", head: "Your Mohar", why: "Owner, driver, technician or cash agent: the code that you were given says who you are.", scan: "Scan the code", here: "On this phone", owner: "Owner's app", crew: "Driver and work apps", tryIt: "Try it without a code", tryWhy: "This is a demo. The vehicles and people are invented, and no money moves.", foreign: "This is not a Mohar code. Do not open it.", net: "This needs a network.",
    who: { my: "I own an EV", phone: "I drive one and pay it off", hired: "I drive somebody else's", technician: "I am a technician", collector: "I collect cash" } },
};
const evs = kept("mohar-my-evs", []), crew = kept("mohar-phone", {}).machines ?? [];
let lang = kept("mohar-my-lang", null) ?? kept("mohar-phone", {}).lang ?? ((navigator.language ?? "en").startsWith("hi") ? "hi" : "en"), hush = 0;
const toast = (text) => { clearTimeout(hush); $("#toast").textContent = text; $("#toast").className = "bad"; hush = setTimeout(() => { $("#toast").textContent = ""; }, 6000); };
const wide = (text, f, main = false) => h("button", { type: "button", class: `wide ${main ? "main" : ""}`, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await f(); } catch (x) { toast(x instanceof TypeError ? T[lang].net : x.message); } finally { b.disabled = false; } } }, text);
/** The address itself says which app it is for. Only our own two count. */
function go(link) { let u; try { u = new URL(link); } catch { throw new Error(T[lang].foreign); } if (u.origin !== location.origin || !["/my", "/app"].includes(u.pathname) || !u.hash) throw new Error(T[lang].foreign); location.href = u.href; }
/** All five demo apps share one invented fleet, also after the app was closed, as long as the server still has it. */
async function demo(name) {
  const had = kept("mohar-demo", null), room = had && /room=([a-z2-9]{10})/.exec(had.my)?.[1];
  if (had?.[name] && (await fetch(`/api/rooms/${room}/public`)).ok) return void (location.href = had[name]);
  const all = {}; for (const k of Object.keys(T.en.who)) all[k] = await appLink(k); try { localStorage.setItem("mohar-demo", JSON.stringify(all)); } catch { /* a new fleet next time */ } location.href = all[name];
}
function draw() {
  const t = T[lang]; document.documentElement.lang = lang; $("#lang").textContent = t.other;
  show("#view", h("section", { class: "start" }, h("img", { src: "/icons/mohar-192.png", alt: "" }), h("h1", {}, t.head), h("p", {}, t.why), wide(t.scan, async () => go(await scanCode()), true)),
    (evs.length > 0 || crew.length > 0) && h("section", { class: "box" }, h("h2", {}, t.here), evs.length > 0 && h("a", { class: "button wide", href: "/my" }, `${t.owner} (${evs.length})`), crew.length > 0 && h("a", { class: "button wide", href: "/app" }, `${t.crew} (${crew.length})`)),
    h("section", { class: "box" }, h("h2", {}, t.tryIt), Object.entries(t.who).map(([k, words]) => wide(words, () => demo(k))), h("p", { class: "soft" }, t.tryWhy)));
}
$("#lang").onclick = () => { lang = lang === "hi" ? "en" : "hi"; try { localStorage.setItem("mohar-my-lang", JSON.stringify(lang)); const p = kept("mohar-phone", null); if (p) localStorage.setItem("mohar-phone", JSON.stringify({ ...p, lang })); } catch { /* this time only */ } draw(); };

// In a browser every app has its own address already. In the Android app the last one opens again, unless somebody asked for the choice.
if (!inApp) location.replace("/apps");
else if (location.hash !== "#choose" && last() === "/my" && evs.length) location.replace("/my");
else if (location.hash !== "#choose" && last() === "/app" && crew.length) location.replace("/app");
else { history.replaceState(null, "", "/start#choose"); draw(); } // so that Back from an app leads here, and not into the same app again
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/start" }).catch((e) => console.error("offline support:", e.message));
