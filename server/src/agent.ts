// The simulated fleet runs the real battery agent: the C code in firmware/, compiled to WebAssembly.
// This file only moves bytes in and out. It decides nothing.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url)));
type Fn = (...n: number[]) => number;
const x = new WebAssembly.Instance(wasm).exports as unknown as Record<
  "_initialize" | "io" | "slots" | "state_size" | "state_ptr" | "init" | "receive" | "code" | "emergency" | "tamper" | "tick" | "view" | "event" | "attest", Fn
> & { memory: WebAssembly.Memory };
x._initialize();
const IO = x.io(), SIZE = x.state_size();
const io = () => new Uint8Array(x.memory.buffer, IO, 512);

export const RESULTS = ["accepted", "not a sealed command", "bad seal", "sealed for another pack", "expired", "replayed", "role not allowed",
  "less than 48 hours' notice", "older than the latest payment", "value not allowed", "loan already closed", "wrong code", "keypad locked",
  "emergency unlock already used"] as const;
export const EVENTS = ["", "command", "backup code", "emergency unlock", "power off", "power on", "tamper alarm", "speed cap on", "speed cap off"] as const;

export type View = {
  on: boolean; moving: boolean; released: boolean; tamperedAt: number; creditUntil: number; pauseAt: number; stopAt: number;
  emergencyUntil: number; emergencyNext: number; keypadLockedUntil: number; stoppedAt: number; codeIndex: number; logSeq: number;
  clock: number; limpAt: number; limited: boolean; logHead: string;
};
export type PackEvent = { seq: number; at: number; kind: number; detail: number; result: number };

const free = Array.from({ length: x.slots() }, (_, i) => x.slots() - 1 - i);
const idBytes = (id: string) => { const b = Buffer.alloc(16); b.write(id, "utf8"); return b; };

export class PackAgent {
  readonly slot: number;
  /** Power state after the last call, kept here so the simulation can read it without copying the whole view. */
  powered = true;
  constructor() {
    const s = free.pop();
    if (s === undefined) throw new Error("no free pack slots");
    this.slot = s;
  }
  init(o: { id: string; keys: Uint8Array[]; secret: Uint8Array; deviceSeed: Uint8Array; now: number; creditUntil: number; grace: number }) {
    io().set(Buffer.concat([idBytes(o.id), ...o.keys, o.secret, o.deviceSeed]));
    x.init(this.slot, o.now, o.creditUntil, o.grace);
    this.powered = true;
    return this;
  }
  receive(token: Uint8Array, now: number) {
    const size = Math.min(token.length, 256);
    io().fill(0, 0, 256);
    io().set(token.subarray(0, size));
    return this.#after(x.receive(this.slot, size, now));
  }
  code(code: number, now: number) { return this.#after(x.code(this.slot, code, now)); }
  emergency(now: number) { return this.#after(x.emergency(this.slot, now)); }
  #after(result: number) { this.powered = this.view().on; return result; }
  tamper(now: number) { x.tamper(this.slot, now); }
  tick(speedKmh: number, currentMa: number, sensorsOk: boolean, now: number) {
    const r = x.tick(this.slot, Math.round(speedKmh * 10), currentMa, sensorsOk ? 1 : 0, now);
    this.powered = r > 0;
    return r;
  }
  view(): View {
    x.view(this.slot);
    const b = Buffer.from(io().slice(0, 96)), u = (i: number) => b.readUInt32LE(i * 4);
    return {
      on: !!u(0), moving: !!u(1), released: !!u(2), tamperedAt: u(3), creditUntil: u(4), pauseAt: u(5), stopAt: u(6), emergencyUntil: u(7),
      emergencyNext: u(8), keypadLockedUntil: u(9), stoppedAt: u(10), codeIndex: u(11), logSeq: u(12), clock: u(13), limpAt: u(14),
      limited: !!u(15), logHead: b.subarray(64, 96).toString("hex"),
    };
  }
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
    this.powered = this.view().on;
    return this;
  }
  dispose() { free.push(this.slot); }
}

/** Recomputes the pack's keyed log chain. A missing, edited or reordered event changes the head. */
export function chain(head: string, events: PackEvent[], secret: Uint8Array) {
  let h = Buffer.from(head, "hex");
  for (const e of events) {
    const m = Buffer.alloc(44);
    h.copy(m); m.writeUInt32LE(e.seq, 32); m.writeUInt32LE(e.at, 36); m[40] = e.kind; m[41] = e.detail; m[42] = e.result;
    h = createHmac("sha512", secret).update(m).digest().subarray(0, 32);
  }
  return h.toString("hex");
}
export const ZERO_HEAD = "0".repeat(64);
