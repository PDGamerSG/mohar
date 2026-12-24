// Keeps the phone app usable without a network. It stores the app's own files only. Answers about batteries are never stored here:
// the app keeps the last one itself, so it can say how old it is.
const CACHE = "mohar-phone-12", SHELL = ["/accounts.js", "/start", "/start.js", "/fleet-links.js", "/app", "/my", "/my.js", "/my.css", "/my-words.js", "/my.webmanifest", "/keys.js", "/checks.js", "/phone.js", "/phone.css", "/app.js", "/pay.js", "/near.js", "/agent.wasm", "/art.js", "/art.css", "/style.css", "/app.webmanifest", "/icons/mohar-192.png", "/fonts/anek-latin.woff2", "/fonts/anek-devanagari.woff2"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith("mohar-phone-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !SHELL.includes(u.pathname)) return;
  // The newest version when there is a network, the stored one when there is not, or when the network is too slow.
  const kept = () => caches.open(CACHE).then((c) => c.match(u.pathname)), fresh = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(u.pathname, copy))); } return r; });
  e.respondWith(Promise.race([fresh.catch(kept), new Promise((r) => setTimeout(r, 3000)).then(kept).then((r) => r ?? fresh)]).then((r) => r ?? Response.error()));
});
