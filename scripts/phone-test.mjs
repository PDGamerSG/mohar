// Plays an owner on the Android test phone, with camera and finger, while this script plays the companies. Start it with: npm run phone -- test
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { adb, APP, back, camera, finger, install, running, see, screen, shell, tap, unlock, wait } from "./phone.mjs";

const ABC = "abcdefghijkmnpqrstuvwxyz23456789", EV = "DL-ER-0421";
export async function ownerTest(host) {
  const read = async (r) => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j; }, post = (path, body, headers = {}) => fetch(host + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).then(read);
  const began = Date.now(), ok = (what) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s  ok  ${what}`), must = (yes, what) => { if (!yes) throw new Error(`Failed: ${what}`); ok(what); };
  if (!running()) throw new Error("Start the phone first: npm run phone -- start");
  await fetch(`${host}/api/health`).then(read).catch(() => { throw new Error(`No server at ${host}. Start it with: npm run dev`); });

  const f = await post("/api/rooms", {}), base = `/api/v1/connect/${f.room}`, link = (hash) => `${host}/my#room=${f.room}&${hash}`;
  async function company(name, kind, checked) {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }), key = publicKey.export({ format: "der", type: "spki" }).subarray(-65).toString("hex"), signed = (t) => sign("sha256", Buffer.from(t), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("hex");
    const { id } = await post(`${base}/companies`, { name, kind, key, proof: signed(`MOHAR-JOIN:${JSON.stringify([f.room, name, kind, key])}`) }); if (checked) await post(`${base}/companies/${id}/status`, { status: "checked" }, { "x-mohar-key": f.registryKey });
    const call = async (method, path, body) => { const text = body ? JSON.stringify(body) : "", at = Math.floor(Date.now() / 1000), hash = createHash("sha256").update(text).digest("hex"); return read(await fetch(host + base + path, { method, headers: { "mohar-company": id, "mohar-signature": `${at}.${signed(`MOHAR-CALL:${method}:${base}${path}:${at}:${hash}`)}` }, ...(text && { body: text }) })); };
    const ask = async () => { const a = [...randomBytes(8)].map((b) => ABC[b % 32]).join(""), text = JSON.stringify({ kind: "ask", room: f.room, id: a, company: id, needs: ["charge"], wants: ["live"], hours: 24, most: 500_00, why: "Test on the phone", at: (await fetch(host + base).then(read)).now }); await call("POST", "/asks", { ask: text, signature: signed(`MOHAR-ASK:${text}`) }); return a; };
    return { call, ask };
  }
  /** A new phone downloads the scanner first, and the app says so. */
  const scan = async (text) => { camera(text); for (let i = 0; i < 12; i++) { await tap(/^Scan the code$/); await wait(1000); if (!screen().some((n) => /scanner is being downloaded/.test(n.text))) return; if (!i) ok("the app says that the scanner is on its way"); await wait(4500); } }, refused = (p, status) => p.then(() => false, (e) => e.status === status);

  await unlock(); if (host.startsWith("http://localhost")) adb("reverse", `tcp:${new URL(host).port}`, `tcp:${new URL(host).port}`);
  must(install(undefined, host) === "Success", "the app is built and installed"); shell(`pm clear ${APP}`); shell("logcat -b crash -c"); shell(`am start -n ${APP}/.MainActivity`);
  await scan(link(`pack=${EV}&key=${(await post(`/api/rooms/${f.room}/packs/${EV}/driver-link`, {}, { "x-mohar-key": f.consoleKey })).key}`)); await see(new RegExp(`^${EV}$`)); ok("the card is scanned and the EV is here");

  const good = await company("Yamuna Charging", "charging", true), id = await good.ask(); await scan(link(`ask=${id}`));
  const shown = (await see(/^\d{4}$/)).text; must((await good.call("GET", `/asks/${id}/answer`)).number === shown, "phone and company show the same number");
  await tap(/^Yes, the same$/); await tap(/^Allow$/); await see(/^Allow Yamuna Charging\?$/); await finger(2); await wait(1200); must((await good.call("GET", `/asks/${id}/answer`)).state === "opened", "a stranger's finger signs nothing");
  back(); await see(/did not confirm/); ok("cancel signs nothing"); await tap(/^Allow$/); await see(/^Allow Yamuna Charging\?$/); await finger(1); await see(/has a permit until/); ok("the owner's finger signs the permit");
  must((await good.call("POST", `/permits/${id}/charge`, { ref: "bill-1", amount: 120_00 })).left === 380_00, "the company can bill"); must(await refused(good.call("GET", `/permits/${id}/live`), 403), "and nothing that was not allowed");
  await tap(/^Done$/);

  const fake = await company("Fast EV Charge Helpdesk", "charging", false); await scan(link(`ask=${await fake.ask()}`)); await see(/could not prove who it is/); ok("a company that nobody checked is refused");
  back(); await see(/^Companies with a permit$/); ok("the back button leads into the app"); await scan("https://mohar.example/my#room=aaaaaaaaaa&ask=bbbbbbbb"); await see(/not a Mohar code/); ok("a foreign code is refused");
  await tap(/^Yamuna Charging /); await tap(/^End this permit$/); await see(/locked out/); must(await refused(good.call("POST", `/permits/${id}/charge`, { ref: "bill-2", amount: 100_00 }), 403), "an ended permit opens nothing");
  shell(`am force-stop ${APP}`); shell(`am start -n ${APP}/.MainActivity`); await see(new RegExp(`^${EV}$`)); ok("the EV is still here after a restart");
  must(!shell("logcat -d -b crash").includes(APP), "no crash"); must(screen().length > 0, `finished on Android ${shell("getprop ro.build.version.release")}`);
}
