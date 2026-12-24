// The Android test phone of this project. One phone for every test, so results can be compared.
//   npm run phone -- setup            create the phone. It says what to download if its system is missing
//   npm run phone -- start [hidden]   start it, with or without a window
//   npm run phone -- lock             give it a PIN (1234) and a fingerprint, once after setup
//   npm run phone -- test [live]      play an owner on it, from the first scan to the end of a permit. With "live" against the real site
//   npm run phone -- crew [live]      play a driver, a hired driver, a technician and a cash agent on it, also without a network
//   npm run phone -- show <text>      hold a QR code with this text in front of its camera, for example a link from /company
//   npm run phone -- install [apk]    build and install the owner's app, or install the file you name
//   npm run phone -- finger [n]       touch the fingerprint sensor. 1 is the owner's finger, 2 is a stranger's
//   npm run phone -- shot <file.png>  take a picture of the screen
//   npm run phone -- stop
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import QRCode from "qrcode";

const NAME = "mohar_test", PORT = 5582, IMAGE = "system-images;android-36.1;google_apis_playstore;arm64-v8a";
const SDK = [process.env.ANDROID_HOME, "/opt/homebrew/share/android-commandlinetools", `${homedir()}/Library/Android/sdk`].find((d) => d && existsSync(`${d}/emulator/emulator`));
if (!SDK) { console.error("No Android SDK with an emulator. Set ANDROID_HOME."); process.exit(1); }
const AVD = `${homedir()}/.android/avd/${NAME}.avd`, CAMERA = `${AVD}/camera.png`, PIN = "1234";
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const adb = (...a) => execFileSync(`${SDK}/platform-tools/adb`, ["-s", `emulator-${PORT}`, ...a], { maxBuffer: 5e7, timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] }), shell = (c) => adb("shell", c).toString().trim();
export const running = () => { try { return shell("getprop sys.boot_completed") === "1"; } catch { return false; } };

/** What the camera sees: one code on a white wall, in the shape of a camera picture. A phone held upright sees only a part of it, and LENS is the middle of that part. It is read again each time an app opens the camera. */
export function camera(text) {
  const W = 1280, H = 960, LENS = 343, { size, data } = QRCode.create(text, { errorCorrectionLevel: "M" }).modules, dot = Math.floor(340 / size), left = LENS - ((size * dot) >> 1), top = (H - size * dot) >> 1;
  const rows = Buffer.alloc(H * (W * 3 + 1), 255);
  for (let y = 0; y < H; y++) {
    rows[y * (W * 3 + 1)] = 0; const v = Math.floor((y - top) / dot); if (v < 0 || v >= size) continue;
    for (let u = 0; u < size; u++) if (data[v * size + u]) rows.fill(0, y * (W * 3 + 1) + 1 + (left + u * dot) * 3, y * (W * 3 + 1) + 1 + (left + (u + 1) * dot) * 3);
  }
  const part = (name, body) => { const b = Buffer.concat([Buffer.from(name), body]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(body.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13);
  head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(CAMERA, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))]));
}

export const APP = "me.pallabdas.mohar";
/** Builds the app for one server and installs it, or installs a file. */
export function install(file, host) {
  const dir = new URL("../android/", import.meta.url);
  if (!file) execFileSync("./gradlew", ["-q", "--console=plain", "assembleDebug", ...(host ? [`-Pmohar.host=${host}`] : [])], { cwd: dir, stdio: "inherit", env: { ...process.env, ANDROID_HOME: SDK } });
  return adb("install", "-r", file ?? fileURLToPath(new URL("app/build/outputs/apk/debug/app-debug.apk", dir))).toString().trim().split("\n").at(-1);
}

// ---- eyes and hands ----
/** Everything on the screen with words or a name, from the same list that a screen reader gets. */
export function screen() {
  try {
    shell("rm -f /sdcard/screen.xml; uiautomator dump /sdcard/screen.xml >/dev/null 2>&1"); // never an old reading, if Android could not make a new one
    return [...shell("cat /sdcard/screen.xml").matchAll(/<node [^>]*>/g)].map(([n]) => { const at = (k) => new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "", b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(at("bounds")).slice(1).map(Number); return { text: at("text") || at("content-desc"), id: at("resource-id"), on: at("enabled") === "true", x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1 }; });
  } catch { return []; }
}
export async function see(what, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) { const n = screen().findLast((x) => what.test(x.text)); if (n) return n; }
  throw new Error(`Not on the screen: ${what}. There is: ${screen().map((x) => x.text).filter(Boolean).join(" | ").slice(0, 400)}`);
}
export const press = (n) => shell(`input tap ${n.x} ${n.y}`), tap = async (what, seconds) => press(await see(what, seconds)), back = () => shell("input keyevent 4");
export async function finger(n = 1) { adb("emu", "finger", "touch", String(n)); await wait(400); adb("emu", "finger", "remove"); }
const locked = () => /isKeyguardShowing=true|mDreamingLockscreen=true/.test(shell("dumpsys window"));
export async function unlock() {
  shell("svc power stayon true");
  for (let i = 0; i < 4 && locked(); i++) { shell("input keyevent 224; input swipe 540 1900 540 500 250"); await wait(1200); shell(`input text ${PIN}; input keyevent 66`); await wait(1500); }
  if (locked()) throw new Error("The phone stays locked.");
}
const enrolled = () => /"count":[1-9]/.test(shell("dumpsys fingerprint"));

const DO = {
  setup() {
    if (!existsSync(`${SDK}/${IMAGE.replaceAll(";", "/")}/package.xml`)) throw new Error(`The phone's system is missing. Run:\n  "${SDK}/cmdline-tools/latest/bin/sdkmanager" "${IMAGE}"`);
    if (existsSync(AVD)) throw new Error(`${NAME} exists already.`);
    execFileSync(`${SDK}/cmdline-tools/latest/bin/avdmanager`, ["create", "avd", "-n", NAME, "-k", IMAGE, "-d", "pixel_8"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, ANDROID_HOME: SDK } });
    const want = { "hw.ramSize": "4096M", "hw.cpu.ncore": "4", "hw.gpu.enabled": "yes", "hw.gpu.mode": "auto", "hw.keyboard": "yes", "hw.camera.back": "emulated", "hw.camera.front": "emulated", "disk.dataPartition.size": "8G", "PlayStore.enabled": "yes" };
    const kept = readFileSync(`${AVD}/config.ini`, "utf8").split("\n").filter((l) => l && !(l.split("=")[0].trim() in want));
    writeFileSync(`${AVD}/config.ini`, [...kept, ...Object.entries(want).map(([k, v]) => `${k}=${v}`)].join("\n") + "\n"); console.log(`${NAME} is ready. Now: npm run phone -- start`);
  },
  async start(how) {
    if (running()) return console.log("It is running already.");
    if (!existsSync(AVD)) throw new Error("Create the phone first: npm run phone -- setup");
    if (!existsSync(CAMERA)) camera("Mohar");
    // Without a front camera, or from a stored state, the picture stays black.
    spawn(`${SDK}/emulator/emulator`, ["-avd", NAME, "-port", String(PORT), "-camera-back", `imagefile:${CAMERA}`, "-camera-front", "emulated", "-no-snapshot", "-no-boot-anim", "-no-audio", ...(how === "hidden" ? ["-no-window"] : [])], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 90 && !running(); i++) await wait(2000);
    if (!running()) throw new Error("The phone did not start within three minutes.");
    console.log(`Running as emulator-${PORT}, Android ${shell("getprop ro.build.version.release")}.`);
  },
  async lock() {
    if (enrolled()) return console.log("It has a PIN and a fingerprint already.");
    if (shell("locksettings get-disabled") === "true" || !shell("dumpsys lock_settings").includes("CredentialType: PIN")) shell(`locksettings set-pin ${PIN}`);
    await unlock(); shell("am start -a android.settings.FINGERPRINT_ENROLL");
    for (const end = Date.now() + 60_000; Date.now() < end && !enrolled(); await wait(700)) {
      const all = screen(), go = all.find((n) => n.on && /^(i agree|agree|start|more|next|continue)$/i.test(n.text));
      if (all.some((n) => /password_entry|lockPassword/i.test(n.id))) shell(`input text ${PIN}; input keyevent 66`); else if (go) press(go); else await finger();
    }
    if (!enrolled()) throw new Error("The fingerprint was not taken."); shell("input keyevent 3"); console.log(`PIN ${PIN} and finger 1 are set.`);
  },
  async test(where) { const { ownerTest } = await import("./phone-test.mjs"); await ownerTest(where === "live" ? "https://mohar.pallabdas.me" : where ?? "http://localhost:8787"); },
  async crew(where) { const { crewTest } = await import("./phone-crew-test.mjs"); await crewTest(where === "live" ? "https://mohar.pallabdas.me" : where ?? "http://localhost:8787"); },
  async show(text) { if (!text) throw new Error("Say what the code should hold."); camera(text); console.log("The code is in front of the camera."); },
  install(file) { console.log(install(file)); shell(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`); },
  async finger(n = "1") { await finger(n); console.log(`Finger ${n}.`); },
  shot(file) { if (!file) throw new Error("Name a file."); writeFileSync(file, adb("exec-out", "screencap", "-p")); console.log(file); },
  stop() { adb("emu", "kill"); console.log("Stopped."); },
};
if (import.meta.main) {
  const [what, ...rest] = process.argv.slice(2);
  if (!Object.hasOwn(DO, what ?? "")) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("// ") && !l.startsWith("// ----")).map((l) => l.slice(3)).join("\n")); process.exit(what ? 1 : 0); }
  // No "await" here: the test imports this file, and would wait for itself.
  (async () => DO[what](...rest))().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
}
