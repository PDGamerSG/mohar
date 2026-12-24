// Small helpers shared by the pages. Text always goes in as text, never as HTML, because strangers name their own devices.
export const h = (tag, props = {}, ...kids) => {
  const svg = ["svg", "circle", "text", "g", "path", "rect", "line"].includes(tag), e = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x != null && x !== false && x !== ""));
  return e;
};
export const $ = (s) => document.querySelector(s);
export const show = (sel, ...kids) => $(sel).replaceChildren(...kids.flat(Infinity).filter(Boolean));
const frag = new URLSearchParams(location.hash.slice(1)); // keys stay after the #, so they never reach a server log
export const room = frag.get("room"), pack = frag.get("pack"), key = frag.get("key"), staff = frag.get("staff");
/** The part of an address that opens the next page as the same person. A member of staff has no key in it: that stays in this browser. */
export const pass = staff ? `staff=${staff}` : `key=${key}`;
let signer = null;
const signed = () => (signer ??= import("/keys.js").then(async ({ caller, openKey }) => caller("", await openKey(`staff:${room}:${staff}`), { "mohar-staff": staff })));
/** This lender has moved on from the shared link. */
const moved = (message) => { if (location.pathname !== "/staff" && /uses staff accounts now/.test(message)) location.replace(`/staff#room=${room}`); };
export async function api(path, body, type) {
  if (staff) return (await signed())(body === undefined ? "GET" : "POST", path, body, type);
  const form = body instanceof FormData;
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { ...(key && { "x-mohar-key": key }), ...(body !== undefined && !form && { "content-type": type ?? "application/json" }) }, body: body === undefined ? undefined : form || type ? body : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { moved(j.error); throw Object.assign(new Error(j.error ?? `Request failed (${res.status})`), { answer: j }); }
  return j;
}
export const time = (t) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const rupees = (p) => `₹${(p / 100).toLocaleString("en-IN")}`;
export const guard = (say, f) => async (ev) => {
  const b = ev?.currentTarget; if (b) b.disabled = true;
  try { await f(ev); } catch (e) { $(say).textContent = e.message; $(say).className = "say bad"; } finally { if (b) b.disabled = false; }
};
export async function speak(text, lang, speech) {
  if (speech) { await new Audio(`data:${speech.mime};base64,${speech.audio}`).play(); return `Spoken by ${speech.by}.`; }
  if (globalThis.MoharPhone) { await (await import("/keys.js")).sayAloud(text, lang); return "Spoken by this phone."; } // a page inside the Android app has no voice
  const u = new SpeechSynthesisUtterance(text); u.lang = lang === "hi" ? "hi-IN" : "en-IN"; speechSynthesis.cancel(); speechSynthesis.speak(u);
  return "Spoken by your browser. No speech service answered.";
}
// Links differ only after the "#". Without this, a second link opened in the same tab would keep the first battery on screen.
addEventListener("hashchange", () => location.reload());
// On a lender's page the bar says who is working here.
if (staff) { const bar = document.querySelector(".desk-bar"); if (bar) api(`/api/rooms/${room}/staff`).then(({ me }) => bar.append(h("a", { href: `/staff#room=${room}&${pass}` }, `${me.name}, ${me.role}`))).catch((e) => { if (/not signed in/.test(e.message)) location.replace(`/staff#room=${room}`); }); }
