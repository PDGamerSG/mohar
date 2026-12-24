// What a company's own server does: make a key, join, ask an owner, wait for the yes, check the permit and use it.
// Run: node scripts/company.mjs [https://mohar.pallabdas.me]     It starts an invented fleet and prints a link that plays the owner.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { checkPermit } from "../web/checks.js";

const HOST = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, ""), EV = "DL-ER-0421", ABC = "abcdefghijkmnpqrstuvwxyz23456789";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }); // keep the private key on your server, and send only the public one
const key = publicKey.export({ format: "der", type: "spki" }).subarray(-65).toString("hex"), signed = (text) => sign("sha256", Buffer.from(text), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("hex");
const read = async (r) => { const j = await r.json(); if (!r.ok) throw new Error(`${r.status} ${j.error}`); return j; }, post = (path, body, headers = {}) => fetch(HOST + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).then(read);

const demo = await post("/api/rooms", {}), base = `/api/v1/connect/${demo.room}`;
const name = "Yamuna Charging", kind = "charging", me = await post(`${base}/companies`, { name, kind, key, proof: signed(`MOHAR-JOIN:${JSON.stringify([demo.room, name, kind, key])}`) });
console.log(`Joined as ${me.id}: ${me.status}.`);
await post(`${base}/companies/${me.id}/status`, { status: "checked" }, { "x-mohar-key": demo.registryKey }); // the registry does this, never the company

/** Every call carries the time and a signature over the method, the address, the time and the body. */
async function call(method, path, body) {
  const text = body ? JSON.stringify(body) : "", at = Math.floor(Date.now() / 1000), hash = createHash("sha256").update(text).digest("hex");
  return read(await fetch(HOST + base + path, { method, headers: { "mohar-company": me.id, "mohar-signature": `${at}.${signed(`MOHAR-CALL:${method}:${base}${path}:${at}:${hash}`)}`, ...(text && { "content-type": "application/json" }) }, ...(text && { body: text }) }));
}
const id = [...randomBytes(8)].map((b) => ABC[b % 32]).join(""), ask = JSON.stringify({ kind: "ask", room: demo.room, id, company: me.id, needs: ["charge"], wants: ["live"], hours: 24, most: 500_00, why: "Charging at Laxmi Nagar, plug 2", at: (await fetch(HOST + base).then(read)).now });
await call("POST", "/asks", { ask, signature: signed(`MOHAR-ASK:${ask}`) });
const card = await post(`/api/rooms/${demo.room}/packs/${EV}/driver-link`, {}, { "x-mohar-key": demo.consoleKey });
console.log(`\nPlay the owner. Open this first:\n  ${HOST}/my#room=${demo.room}&pack=${EV}&key=${card.key}\nThen type this code in the app: ${id}\n`);

for (let shown = "", until = Date.now() + 600_000; Date.now() < until; await new Promise((r) => setTimeout(r, 1500))) {
  const a = await call("GET", `/asks/${id}/answer`);
  if (a.number && a.number !== shown) console.log(`Show this number to the owner: ${(shown = a.number)}`);
  if (a.state === "declined" || a.state === "too old") { console.log(`The answer: ${a.state}.`); break; }
  if (a.state !== "allowed") continue;
  const p = await checkPermit(a.permit, demo.room, a.now); for (const c of p.checks) console.log(`${c.ok ? "yes" : "NO "}  ${c.what}`);
  if (p.genuine) console.log("Billed ₹120:", await call("POST", `/permits/${id}/charge`, { ref: "bill-0001", amount: 120_00 }));
  break;
}
