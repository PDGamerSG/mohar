// The phone's side of the login before battery data. The same C code as in the battery does the cryptography, as WebAssembly.
// The phone makes its own key and keeps it. The lender's server only signs a pass for the public half.
const bytes = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16)), hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
let loaded = null;
const agent = () => (loaded ??= fetch("/agent.wasm").then((r) => r.arrayBuffer()).then((b) => WebAssembly.instantiate(b)).then(({ instance: { exports: x } }) => {
  x._initialize();
  const put = (...parts) => { let at = x.io(); for (const p of parts) { new Uint8Array(x.memory.buffer, at, p.length).set(p); at += p.length; } }, get = (n) => new Uint8Array(x.memory.buffer, x.io(), n).slice();
  return { x, put, get };
}).catch((e) => { loaded = null; throw e; }));
function seed() {
  let s = null; try { s = localStorage.getItem("mohar-phone-key"); } catch { /* private window: a new key each time */ }
  if (!/^[0-9a-f]{64}$/.test(s ?? "")) { s = hex(crypto.getRandomValues(new Uint8Array(32))); try { localStorage.setItem("mohar-phone-key", s); } catch { /* as above */ } }
  return bytes(s);
}
/** call = how to reach the server, driver = this driver's address there, radio = the battery's open radio. */
export async function connect(call, driver, radio) {
  const { x, put, get } = await agent(), mine = seed();
  put(mine); x.phone_key(); const phone = hex(get(32));
  const { pass, battery } = await call(`${driver}/phone-pass`, { phone }), { challenge } = await call(`${radio}/challenge`, {});
  put(bytes(pass), mine, crypto.getRandomValues(new Uint8Array(32)), bytes(challenge));
  if (x.phone_hello()) throw new Error("This phone could not make a login.");
  const r = await call(`${radio}/login`, { hello: hex(get(216)) });
  if (!r.ok) throw new Error(`The battery refused the login: ${r.result}.`);
  put(bytes(battery), bytes(r.proof));
  if (x.phone_check()) return { genuine: false };
  const { sealed } = await call(`${radio}/data`); if (!sealed) throw new Error("The battery gave no data.");
  put(bytes(sealed)); if (x.phone_open()) return { genuine: false };
  const v = new DataView(get(32).buffer), n = (i) => v.getInt32(4 * i, true);
  return { genuine: true, at: n(0), temperature: n(1) / 10, charge: n(2), speed: n(3) / 10, on: !!n(4), charging: !!n(5), deliveredMah: n(6) };
}
