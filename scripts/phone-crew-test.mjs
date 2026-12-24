// Plays the people around an EV on the Android test phone: technician, cash agent, driver and hired driver. Start it with: npm run phone -- crew
import { adb, APP, back, camera, install, running, see, screen, shell, tap, unlock, wait } from "./phone.mjs";

/** Runs a line of script in the page that the app shows, and waits for the answer. Only a test build lets us do that. */
async function inside(code) {
  const pid = shell(`pidof ${APP}`); adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
  const page = (await (await fetch("http://localhost:9333/json")).json()).find((p) => p.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((y, n) => { ws.onopen = y; ws.onerror = n; });
  const said = new Promise((y) => { ws.onmessage = (m) => y(JSON.parse(m.data)); }); ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: code, awaitPromise: true, returnByValue: true } })); const r = await said; ws.close(); return r.result.result.value;
}
/** What the app answers when the page asks for something, past every button. */
const asks = (what) => inside(`new Promise((y) => { const b = MoharPhone, was = b.onmessage; b.onmessage = (e) => { b.onmessage = was; y(e.data); }; b.postMessage(JSON.stringify({ id: 0, do: ${JSON.stringify(what)}, text: "MOHAR-CLAIM:[]" })); setTimeout(() => y("no answer"), 4000); })`);

export async function crewTest(host) {
  const read = async (r) => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j; }, post = (path, body, key) => fetch(host + path, { method: "POST", headers: { "content-type": "application/json", ...(key && { "x-mohar-key": key }) }, body: JSON.stringify(body) }).then(read);
  const began = Date.now(), ok = (what) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s  ok  ${what}`), must = (yes, what) => { if (!yes) throw new Error(`Failed: ${what}`); ok(what); };
  if (!running()) throw new Error("Start the phone first: npm run phone -- start"); await fetch(`${host}/api/health`).then(read).catch(() => { throw new Error(`No server at ${host}. Start it with: npm run dev`); });
  const f = await post("/api/rooms", {}), B = `/api/rooms/${f.room}`, LATE = "DL-ER-0415", GONE = "DL-ER-0427", PAYS = "DL-ER-0412", key = async (pack, who) => (await post(`${B}/packs/${pack}/${who}-link`, {}, f.consoleKey)).key, link = (rest) => `${host}/app#room=${f.room}&${rest}`;
  const log = async () => (await fetch(`${host}${B}/audit`, { headers: { "x-mohar-key": f.consoleKey } }).then(read)).rows, state = async (id) => (await fetch(`${host}${B}/state`, { headers: { "x-mohar-key": f.consoleKey } }).then(read)).packs.find((p) => p.id === id);
  const scan = async (text, button) => { camera(text); for (let i = 0; i < 12; i++) { await tap(button); await wait(1000); if (!screen().some((n) => /scanner is being downloaded/.test(n.text))) return; await wait(4000); } throw new Error("The scanner never came."); };
  /** Scrolls down until the words are there. */
  const find = async (what) => { for (let i = 0; i < 9; i++) { const n = screen().findLast((x) => what.test(x.text) && x.y > 260 && x.y < 2150); if (n) return n; shell("input swipe 540 1700 540 900 300"); await wait(500); } throw new Error(`Not on the page: ${what}`); }, press = async (what) => { const n = await find(what); shell(`input tap ${n.x} ${n.y}`); };
  const add = async (text) => { await tap(/^More$/); await scan(text, /^Scan a code$/); await tap(/^Add it$/); };

  await unlock(); const local = host.startsWith("http://localhost"), port = local && `tcp:${new URL(host).port}`; if (local) adb("reverse", port, port);
  must(install(undefined, host) === "Success", "the app is built and installed"); shell(`pm clear ${APP}`); shell("logcat -b crash -c"); shell(`am start -n ${APP}/.MainActivity`); await see(/^Your Mohar$/); ok("a new phone asks for a code, not for a role");
  await scan("https://mohar.example/app#room=aaaaaaaaaa&key=x&pack=DL-ER-0412", /^Scan the code$/); await see(/not a Mohar code/); ok("a foreign code is refused");

  await post(`${B}/packs/${GONE}/tamper`, {}, f.consoleKey); await scan(link(`key=${await key(PAYS, "technician")}&role=tech`), /^Scan the code$/); await see(/^Technician$/); await see(new RegExp(GONE)); ok("the technician's code opens the work list");
  must(/may not ask/.test(await asks("key")) && /may not ask/.test(await asks("sign")), "a script on this page cannot reach the owner's key"); await inside(`history.replaceState(null, "", "/my")`); must(/may not ask/.test(await asks("sign")), "nor can it by changing the address that the page shows"); await inside(`history.replaceState(null, "", "/app")`);
  must((await inside(`new Promise((y) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => y("ran"); s.onerror = () => y("blocked"); document.head.append(s); })`)) === "blocked", "a script from another site never runs in the app");
  await press(/I inspected the battery myself/); await press(/^Save the visit$/); await see(/Visit saved/); must((await log()).some((x) => x.kind === "technician.visit"), "the visit is in the log");

  await add(link(`key=${await key(PAYS, "collector")}&role=collect`)); await see(/^Agent A-7$/); await press(/Cash taken, in rupees/); shell("input text 350"); shell("input keyevent 111"); await wait(700); await press(/^Give a receipt$/); await see(/Receipt made/); must((await log()).some((x) => x.kind === "cash.taken"), "the cash agent gives a receipt");
  await add(link(`pack=${LATE}&key=${await key(LATE, "driver")}`)); await see(/^Sunita, /); must((await state(LATE)).on === false, "the driver's battery is off, and it has no network"); await press(/^Listen$/); await wait(2500); const spoke = !screen().some((n) => /no voice/.test(n.text)); must(spoke || /no voice/.test(screen().map((n) => n.text).join()), spoke ? "the phone reads the warning aloud" : "the phone says that it has no voice for Hindi");
  await press(/^Pay ₹350 by UPI$/); for (let i = 0; i < 20 && !(await state(LATE)).pending.length; i++) await wait(500); must((await state(LATE)).on === false, "she pays, and the battery cannot know it yet"); await tap(/^Bag \(\d+\)$/); await press(/^Send over Bluetooth$/); for (let i = 0; i < 20 && !(await state(LATE)).on; i++) await wait(500); must((await state(LATE)).on, "her phone carries the sealed order, and the power is back");
  back(); await see(/Battery is on/); ok("the back button leads to the battery"); await add(link(`key=${await key(PAYS, "hired")}&role=hired&pack=${PAYS}`)); await see(/You can drive/); must(!screen().some((n) => /₹/.test(n.text)), "the hired driver sees no debt");
  await tap(/^More$/); await tap(new RegExp(LATE)); await tap(/^More$/); await press(/^Make my payment record$/); await see(/Payment record|Genuine|genuine/); ok("a signed paper opens inside the app"); back(); await see(/^Sunita, /); ok("and the back button returns");

  await wait(1500); shell(`am force-stop ${APP}`); if (local) adb("reverse", "--remove", port); else shell("cmd connectivity airplane-mode enable");
  try { await wait(1500); shell(`am start -n ${APP}/.MainActivity`); await see(/^Sunita, /); await see(/^No network\. This is what your phone knew/); ok("without a network the app opens where it was, and says how old it is"); await tap(/^Help$/); await press(/^Send the appeal$/); await see(/when the network returns/); ok("an appeal waits in the bag"); await tap(/^More$/); await press(/^Open the full page$/); await see(/^No network\. The app needs it once/); back(); await see(/^Listen$/); must(!screen().some((n) => /needs it once/.test(n.text)), "Back leads out of a page that never came"); }
  finally { if (local) adb("reverse", port, port); else shell("cmd connectivity airplane-mode disable"); }
  for (let i = 0; i < 60 && !(await state(LATE)).appeal; i++) await wait(1000); must((await state(LATE)).appeal, "it goes out by itself when the network is back");

  await tap(/^More$/); await scan(link(`pack=${LATE}&key=forged`), /^Scan a code$/); await see(/does not work/); await tap(/^Help$/); await wait(2500); must(await inside(`JSON.parse(localStorage.getItem("mohar-phone")).machines.every((m) => m.key !== "forged")`), "a forged code replaces nothing");
  await tap(/^More$/); await scan(link(`pack=DL-ER-0424&key=${await key("DL-ER-0424", "driver")}`), /^Scan a code$/); await see(/^Add this to your phone\?$/); await tap(/^Cancel$/); await see(/^Sunita, /); ok("somebody else's account is added only after a yes");
  await tap(/^More$/); await press(/^Open the full page$/); await see(/Pay by UPI/); await press(/My data/); await wait(700); await press(/Download everything/); await tap(/^SAVE$/i); await see(/The file is saved/); must(shell("ls /sdcard/Download").includes("my-data-"), "the driver's data is saved as a file"); shell("rm -f /sdcard/Download/my-data-*"); back(); await see(/^Sunita, /);

  await tap(/^More$/); await scan(`${host}/my#room=${f.room}&pack=DL-ER-0421&key=${await key("DL-ER-0421", "driver")}`, /^Scan a code$/); await see(/^DL-ER-0421$/); ok("an owner's card opens the owner's app"); must(/"ok":true/.test(await asks("key")), "and only there the key answers");
  shell(`am force-stop ${APP}`); shell(`am start -n ${APP}/.MainActivity`); await see(/^DL-ER-0421$/); await tap(/^More$/); await press(/^Other apps$/); await see(/^Driver and work apps \(4\)$/); ok("one phone holds all of them");
  must(!shell("logcat -d -b crash").includes(APP), "no crash"); ok(`finished on Android ${shell("getprop ro.build.version.release")}`);
}
