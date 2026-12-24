// The key of this phone or of this company. It is made here, and nobody can read it out again, not even this page.
// Inside the Android app the phone's secure chip holds it. In a browser it is a WebCrypto key that cannot be exported.
const enc = new TextEncoder(), sub = globalThis.crypto.subtle, hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha = async (s) => hex(await sub.digest("SHA-256", enc.encode(s)));
export const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

// ---- the Android app ----
const bridge = globalThis.MoharPhone, open = new Map(); let last = 0;
if (bridge) bridge.onmessage = (e) => { const r = JSON.parse(e.data), p = open.get(r.id); open.delete(r.id); if (p) r.ok ? p[0](r.value) : p[1](new Error(r.error)); };
const phone = (what, more = {}) => new Promise((yes, no) => { const id = ++last; open.set(id, [yes, no]); bridge.postMessage(JSON.stringify({ id, do: what, ...more })); });
export const inApp = !!bridge, saveFile = (name, text) => phone("save", { name, text, lang: document.documentElement.lang }), sayAloud = (text, lang) => phone("say", { text, lang }), scanCode = () => phone("scan", { lang: document.documentElement.lang });

// ---- the browser ----
const store = () => new Promise((yes, no) => { const r = indexedDB.open("mohar-keys", 1); r.onupgradeneeded = () => r.result.createObjectStore("keys"); r.onsuccess = () => yes(r.result); r.onerror = () => no(new Error("This browser window cannot keep a key. Leave the private window.")); });
const ask = (db, mode, f) => new Promise((yes, no) => { const t = db.transaction("keys", mode), r = f(t.objectStore("keys")); t.oncomplete = () => yes(r.result); t.onerror = t.onabort = () => no(t.error); });
/** Two tabs can start at once. The first key wins and both use it. */
export async function openKey(name) {
  if (bridge && name === "owner") { const key = await phone("key"); return { key, sign: (text) => phone("sign", { text, lang: document.documentElement.lang }) }; }
  const db = await store(); let k = await ask(db, "readonly", (s) => s.get(name));
  if (!k) {
    const pair = await sub.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), made = { key: hex(await sub.exportKey("raw", pair.publicKey)), own: pair.privateKey };
    await ask(db, "readwrite", (s) => s.add(made, name)).catch(() => {}); k = await ask(db, "readonly", (s) => s.get(name));
  }
  db.close();
  return { key: k.key, sign: async (text) => hex(await sub.sign({ name: "ECDSA", hash: "SHA-256" }, k.own, enc.encode(text))) };
}
/** Signs every call: method, address, time and body. If this device's clock is wrong, the server's answer corrects it once. */
export function caller(base, k, headers = {}) {
  let drift = 0;
  const once = async (method, path, text, type) => { const at = Math.floor(Date.now() / 1000) + drift, signature = await k.sign(`MOHAR-CALL:${method}:${base}${path}:${at}:${await sha(text)}`), r = await fetch(base + path, { method, headers: { ...headers, "mohar-signature": `${at}.${signature}`, ...(text && { "content-type": type }) }, ...(text && { body: text }) }); return { r, j: await r.json().catch(() => ({})) }; };
  return async (method, path, body, type = "application/json") => {
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body); let x = await once(method, path, text, type);
    if (x.r.status === 401 && x.j.now && Math.abs(x.j.now - Date.now() / 1000 - drift) > 60) { drift = x.j.now - Math.floor(Date.now() / 1000); x = await once(method, path, text, type); }
    if (!x.r.ok) throw Object.assign(new Error(x.j.error ?? `Request failed (${x.r.status})`), { status: x.r.status, answer: x.j });
    return x.j;
  };
}
