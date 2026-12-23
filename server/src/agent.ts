// The simulated fleet runs the real battery agent: the C code in firmware/, compiled to WebAssembly.
// This file only moves bytes in and out. It decides nothing.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url)));
type Fn = (...n: number[]) => number;
const x = new WebAssembly.Instance(wasm).exports as unknown as Record<
  "_initialize" | "io" | "slots" | "state_size" | "state_ptr" | "init" | "receive" | "code" | "emergency" | "tamper" | "tick" | "view" | "event" | "attest" |
  "health" | "update_data" | "update_end" | "update_due" | "update_started" | "update_healthy" | "passport" | "prove" | "log_seq" | "status" | "device_key" | "declare" | "profile_fault" | "profile" | "login_reset" | "login_start" | "login" | "read", Fn
> & { memory: WebAssembly.Memory };
x._initialize();
const IO = x.io(), SIZE = x.state_size();
const io = () => new Uint8Array(x.memory.buffer, IO, 1024);

export const RESULTS = ["accepted", "not a sealed command", "bad seal", "sealed for another pack", "expired", "replayed", "role not allowed",
  "less than 48 hours' notice", "older than the latest payment", "value not allowed", "loan already closed", "wrong code", "keypad locked",
  "emergency unlock already used", "firmware is not newer", "image does not match its seal", "new firmware failed its trial",
  "this time is already paid for", "second signature missing", "the guardian protects this user", "this machine may never be stopped", "this machine may be slowed, never stopped", "log in first"] as const;
/** What an agent can guard. Fixed when the machine is built. "custom" is a maker's own machine, with a profile it declared. */
export const KINDS = ["battery", "pump", "meter", "care", "custom"] as const;
export type Kind = (typeof KINDS)[number];
/** When one machine may be limited. The C code holds a floor under every profile, so a maker can be kinder than ours and never harsher. */
export type Profile = {
  /** The reading that means "working", in tenths: 0.1 km/h, 0.1 litre a second, 0.1 of whatever the maker measures. */
  busyActivity: number;
  busyMa: number; rest: number; /** 0 = never while in use */ restInUse: number; open: number; close: number; notice: number; workdays: boolean; mayLimit: boolean;
  /** the milder limit is allowed, a full stop is not */ onlySlower: boolean;
};
/** As a threshold: the machine has no such sensor. */
export const BLIND = 0x7fff_ffff;
export const FAULTS = ["", "The \"working\" reading must be more than zero.", "It must rest at least 2 minutes, and at most a day, before a limit starts.",
  "While it is still in use, choose \"never\", or a rest of at least 30 minutes.", "A limit may start only between 10:00 and 17:00, when help can be reached.",
  "The notice must be at least 48 hours and at most 30 days.", "A machine that cannot sense use may be limited only on working days, in a window of at most 4 hours.",
  "This machine already lives by other rules."] as const;
const words = (p: Profile) => [p.busyActivity, p.busyMa, p.rest, p.restInUse, p.open, p.close, p.notice, p.workdays ? 1 : 0, p.mayLimit ? 1 : 0, p.onlySlower ? 1 : 0];
const putProfile = (p: Profile) => new Uint32Array(x.memory.buffer, IO, 10).set(words(p));
/** Asks the C code. 0 = the profile is good, otherwise a number in FAULTS. */
export const profileFault = (p: Profile) => { putProfile(p); return x.profile_fault(); };
/** Why a planned limit has not started yet, in the machine's own words. */
export const WAITS = ["", "the notice period is still running", "it is in use", "it is outside the allowed hours", "the guardian protects this user", "this machine has no stop command", "the emergency unlock is running"] as const;
export const EVENTS = ["", "command", "backup code", "emergency unlock", "power off", "power on", "tamper alarm", "speed cap on", "speed cap off",
  "firmware", "heat alarm", "heat alarm over", "charging refused", "charging allowed"] as const;
export const UPDATE_STEP = ["", "image checked", "started, on trial", "confirmed", "undone"] as const;

export type View = {
  on: boolean; moving: boolean; released: boolean; tamperedAt: number; creditUntil: number; pauseAt: number; stopAt: number;
  emergencyUntil: number; emergencyNext: number; keypadLockedUntil: number; stoppedAt: number; codeIndex: number; logSeq: number;
  clock: number; limpAt: number; limited: boolean;
  fwVersion: number; fwState: number; fwNext: number; fwTrialUntil: number; temp: number; hotAt: number; chargeOk: boolean;
  usedMah: number; ratedMah: number; warmSeconds: number; heatAlarms: number; tampers: number;
  capAt: number; protectedUntil: number; kind: number; waits: number; inUse: boolean; /** when charging will be refused, 0 = not planned */ chargeAt: number; noCharge: boolean; logHead: string;
};
/** The agent's view is 35 numbers in this order, the same over WebAssembly and over MQTT. temp is in 0.1 C and can be negative. */
export const viewOf = (n: number[], logHead: string): View => ({
  on: !!n[0], moving: !!n[1], released: !!n[2], tamperedAt: n[3]!, creditUntil: n[4]!, pauseAt: n[5]!, stopAt: n[6]!, emergencyUntil: n[7]!,
  emergencyNext: n[8]!, keypadLockedUntil: n[9]!, stoppedAt: n[10]!, codeIndex: n[11]!, logSeq: n[12]!, clock: n[13]!, limpAt: n[14]!, limited: !!n[15],
  fwVersion: n[16]!, fwState: n[17]!, fwNext: n[18]!, fwTrialUntil: n[19]!, temp: n[20]! | 0, hotAt: n[21]!, chargeOk: !!n[22],
  usedMah: n[23]!, ratedMah: n[24]!, warmSeconds: n[25]!, heatAlarms: n[26]!, tampers: n[27]!,
  capAt: n[28]!, protectedUntil: n[29]!, kind: n[30]!, waits: n[31]!, inUse: !!n[32], chargeAt: n[33]!, noCharge: !!n[34], logHead,
});
export const VIEW_SIZE = 35;
export type PackEvent = { seq: number; at: number; kind: number; detail: number; result: number };

const free = Array.from({ length: x.slots() }, (_, i) => x.slots() - 1 - i);
const idBytes = (id: string) => { const b = Buffer.alloc(16); b.write(id, "utf8"); return b; };

export class PackAgent {
  readonly slot: number;
  /** Power state after the last call, kept here so the simulation can read it without copying the whole view. */
  powered = true;
  /** The milder limit is on: a speed cap, less water, less load. */
  capped = false;
  /** The answer of the last temperature check. */
  chargeOk = false;
  constructor() {
    const s = free.pop();
    if (s === undefined) throw new Error("no free pack slots");
    this.slot = s;
  }
  init(o: { id: string; keys: Uint8Array[]; secret: Uint8Array; deviceSeed: Uint8Array; now: number; creditUntil: number; grace: number; ratedMah?: number; kind?: Kind; profile?: Profile }) {
    io().set(Buffer.concat([idBytes(o.id), ...o.keys, o.secret, o.deviceSeed]));
    x.login_reset(this.slot); x.init(this.slot, o.now, o.creditUntil, o.grace, o.ratedMah ?? 100_000, KINDS.indexOf(o.kind ?? "battery"));
    this.powered = true; this.capped = false; this.#seen = null;
    if (o.profile) { putProfile(o.profile); const fault = x.declare(this.slot); if (fault) throw new Error(FAULTS[fault]); }
    return this;
  }
  /** The rules this machine lives by, as it holds them, and the hash it signs. */
  profile(): { profile: Profile; hash: string } {
    x.profile(this.slot);
    const [busyActivity, busyMa, rest, restInUse, open, close, notice, workdays, mayLimit, onlySlower] = new Uint32Array(x.memory.buffer, IO, 10) as unknown as number[];
    return { profile: { busyActivity: busyActivity!, busyMa: busyMa!, rest: rest!, restInUse: restInUse!, open: open!, close: close!, notice: notice!, workdays: !!workdays, mayLimit: !!mayLimit, onlySlower: !!onlySlower }, hash: Buffer.from(io().slice(40, 72)).toString("hex") };
  }
  receive(token: Uint8Array, now: number) {
    const size = Math.min(token.length, 256);
    io().fill(0, 0, 256);
    io().set(token.subarray(0, size));
    return this.#after(x.receive(this.slot, size, now));
  }
  code(code: number, now: number) { return this.#after(x.code(this.slot, code, now)); }
  emergency(now: number) { return this.#after(x.emergency(this.slot, now)); }
  #after(result: number) { const v = this.view(); this.powered = v.on; this.capped = v.limited; return result; }
  tamper(now: number) { x.tamper(this.slot, now); }
  /** activity: km/h for a vehicle, litres a second for a pump. inUse: the key is on, or a watering turn is running. */
  tick(activity: number, currentMa: number, inUse: boolean, sensorsOk: boolean, now: number) {
    const r = x.tick(this.slot, Math.round(activity * 10), currentMa, inUse ? 1 : 0, sensorsOk ? 1 : 0, now);
    this.powered = r > 0; this.capped = r === 2;
    return r;
  }
  view(): View {
    x.view(this.slot);
    return viewOf(Array.from(new Uint32Array(x.memory.buffer, IO, VIEW_SIZE)), Buffer.from(x.memory.buffer, IO + VIEW_SIZE * 4, 32).toString("hex"));
  }
  #seen: View | null = null;
  /** The last view, read again only if the battery logged something since. Every change of credit, limits, power, alarms and
   *  firmware is logged, so those are current. The clock, temperature and motion in it may be old. */
  brief(): View { return this.#seen?.logSeq === x.log_seq(this.slot) >>> 0 ? this.#seen : (this.#seen = this.view()); }
  /** Events after `seq` that the pack still holds (it keeps the last 32). */
  eventsAfter(seq: number, last: number): PackEvent[] {
    const out: PackEvent[] = [];
    for (let s = Math.max(seq + 1, last - 31); s <= last; s++) {
      if (!x.event(this.slot, s)) continue;
      const b = Buffer.from(io().slice(0, 8));
      out.push({ seq: s, at: b.readUInt32LE(0), kind: b[4]!, detail: b[5]!, result: b[6]! });
    }
    return out;
  }
  /** Returns whether charging is allowed. */
  health(tempC: number, currentMa: number, sensorOk: boolean, now: number) { return (this.chargeOk = x.health(this.slot, Math.round(tempC * 10), Math.round(currentMa), sensorOk ? 1 : 0, now) === 1); }
  updateData(image: Uint8Array) {
    for (let i = 0; i < image.length; i += 1024) { const part = image.subarray(i, i + 1024); io().set(part); const r = x.update_data(this.slot, part.length); if (r) return r; }
    return 0;
  }
  updateEnd(now: number) { return x.update_end(this.slot, now); }
  updateDue() { return x.update_due(this.slot) === 1; }
  updateStarted(now: number) { return x.update_started(this.slot, now); }
  updateHealthy(now: number) { return x.update_healthy(this.slot, now); }
  passport() { x.passport(this.slot); return { report: Buffer.from(io().slice(0, 98)), signature: Buffer.from(io().slice(98, 162)) }; }
  /** Where this machine stands, signed by its own key. The guardian believes this and not the lender. */
  status() { x.status(this.slot); return { report: Buffer.from(io().slice(0, 94)), signature: Buffer.from(io().slice(94, 158)) }; }
  /** Login before data. The challenge is good for one try. */
  loginStart(random: Uint8Array) { io().set(random.subarray(0, 32)); x.login_start(this.slot); return Buffer.from(io().slice(0, 32)); }
  endLogin() { x.login_reset(this.slot); }
  login(hello: Uint8Array, now: number) { if (hello.length !== 216) return { result: 22, proof: null }; io().set(hello); const result = x.login(this.slot, now); return { result, proof: result ? null : Buffer.from(io().slice(0, 64)) }; }
  /** Eight numbers, encrypted for the phone that logged in, or null when nobody is logged in. */
  read(data: number[], now: number) { io().set(new Uint8Array(new Uint32Array(8).map((_, i) => data[i] ?? 0).buffer)); return x.read(this.slot, now) ? null : Buffer.from(io().slice(0, 72)); }
  deviceKey() { x.device_key(this.slot); return Buffer.from(io().slice(0, 32)); }
  prove(nonce: Uint8Array) { if (nonce.length !== 32) throw new Error("nonce must be 32 bytes"); io().set(nonce); x.prove(this.slot); return Buffer.from(io().slice(0, 64)); }
  attest() {
    x.attest(this.slot);
    return { report: Buffer.from(io().slice(0, 62)), signature: Buffer.from(io().slice(62, 126)) };
  }
  /** Raw state, the equivalent of the pack's flash memory. */
  save() { return Buffer.from(new Uint8Array(x.memory.buffer, x.state_ptr(this.slot), SIZE)).toString("base64"); }
  load(b64: string) {
    const b = Buffer.from(b64, "base64");
    if (b.length !== SIZE) throw new Error("saved pack state has another layout");
    new Uint8Array(x.memory.buffer, x.state_ptr(this.slot), SIZE).set(b);
    const v = (this.#seen = this.view());
    this.powered = v.on; this.capped = v.limited; this.chargeOk = v.chargeOk;
    return this;
  }
  dispose() { x.login_reset(this.slot); free.push(this.slot); }
}

/** The built-in profiles, read from the C code so there is one copy of them. */
export const PROFILES = (() => {
  const a = new PackAgent(), blank = new Uint8Array(32), of = (kind: Kind) => a.init({ id: "", keys: Array(5).fill(blank), secret: blank, deviceSeed: blank, now: 1, creditUntil: 1, grace: 0, kind }).profile().profile;
  const all = { battery: of("battery"), pump: of("pump"), meter: of("meter"), care: of("care") };
  a.dispose();
  return all;
})();
/** The same hash the machine signs in its status and passport. */
export function profileHash(p: Profile) {
  const b = Buffer.alloc(38);
  b.write("MHRPRF", 0);
  words(p).slice(0, 7).forEach((v, i) => b.writeUInt32LE(v, 6 + 4 * i));
  b[34] = p.workdays ? 1 : 0; b[35] = p.mayLimit ? 1 : 0; b[36] = p.onlySlower ? 1 : 0;
  return createHash("sha512").update(b).digest("hex").slice(0, 64);
}

/** Recomputes the machine's log chain. A missing, edited or reordered event changes the head, and the machine signs the head. */
export function chain(head: string, events: PackEvent[]) {
  let h = Buffer.from(head, "hex");
  for (const e of events) {
    const m = Buffer.alloc(44);
    h.copy(m); m.writeUInt32LE(e.seq, 32); m.writeUInt32LE(e.at, 36); m[40] = e.kind; m[41] = e.detail; m[42] = e.result;
    h = createHash("sha512").update(m).digest().subarray(0, 32);
  }
  return h.toString("hex");
}
export const ZERO_HEAD = "0".repeat(64);
