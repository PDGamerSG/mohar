// Separate devices over MQTT. The broker may be public and is not trusted: commands are sealed for the battery,
// and time messages and reports carry a MAC made with the per-battery secret.
import { createHmac, timingSafeEqual } from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";
import { VIEW_SIZE, viewOf, type PackEvent, type View } from "./agent.ts";

export const topic = (room: string, pack: string, end: "cmd" | "time" | "up") => `mohar-v1/${room}/${pack}/${end}`;
export const mac = (secret: Uint8Array, purpose: "TIME" | "UP", text: string) => createHmac("sha512", secret).update(purpose).update(text).digest("hex").slice(0, 32);
export const wrap = (secret: Uint8Array, purpose: "TIME" | "UP", text: string) => `${text}|${mac(secret, purpose, text)}`;
export function unwrap(secret: Uint8Array, purpose: "TIME" | "UP", msg: string): string | null {
  const cut = msg.lastIndexOf("|"), text = msg.slice(0, cut), a = Buffer.from(msg.slice(cut + 1)), b = Buffer.from(mac(secret, purpose, text));
  return cut > 0 && a.length === b.length && timingSafeEqual(a, b) ? text : null;
}
/** Compact report from a device: v = the numbers of View in the agent's order, h = log head, e = new events, s = speed in km/h.
 *  k = the public key the device made for itself; st and at = its signed status and log position, each as [report, signature] in hex. */
export type Report = { v: number[]; h: string; e: [number, number, number, number, number][]; s: number; k?: string; st?: [string, string]; at?: [string, string] };
export type Proof = { key: string; status: [string, string]; attest: [string, string] };
const pair = (x: unknown, bytes: number): x is [string, string] => Array.isArray(x) && x.length === 2 && /^[0-9a-f]+$/.test(x[0]) && x[0].length === bytes * 2 && /^[0-9a-f]{128}$/.test(x[1]);
export const packView = ({ logHead: _, ...v }: View) => Object.values(v).map(Number);
function unpackView(n: number[], logHead: string): View {
  if (!Array.isArray(n) || n.length !== VIEW_SIZE || !n.every(Number.isInteger) || !/^[0-9a-f]{64}$/.test(logHead)) throw new Error("bad report");
  return viewOf(n, logHead);
}

export class MqttLink {
  #c: MqttClient; #secret: (room: string, pack: string) => Uint8Array;
  onReport: (room: string, pack: string, v: View, events: PackEvent[], speed: number, proof: Proof | null) => void = () => {};
  readonly url: string;
  constructor(url: string, secret: (room: string, pack: string) => Uint8Array) {
    this.url = url; this.#secret = secret;
    this.#c = mqtt.connect(url, { reconnectPeriod: 5000, connectTimeout: 10_000 });
    this.#c.on("error", (e) => console.error("mqtt:", e.message));
    this.#c.on("message", (t, m) => {
      const [, room, pack] = t.split("/");
      if (!room || !pack || m.length > 6000) return;
      const text = unwrap(this.#secret(room, pack), "UP", m.toString());
      if (!text) return;
      try {
        const r = JSON.parse(text) as Report;
        this.onReport(room, pack, unpackView(r.v, r.h), r.e.map(([seq, at, kind, detail, result]) => ({ seq, at, kind, detail, result })), Number(r.s) || 0,
          /^[0-9a-f]{64}$/.test(r.k ?? "") && pair(r.st, 94) && pair(r.at, 62) ? { key: r.k!, status: r.st, attest: r.at } : null);
      } catch (e) { console.error("mqtt report:", (e as Error).message); }
    });
  }
  get connected() { return this.#c.connected; }
  watch(room: string, pack: string) { this.#c.subscribe(topic(room, pack, "up"), { qos: 1 }); }
  send(room: string, pack: string, token: Buffer) {
    if (!this.#c.connected) return false;
    this.#c.publish(topic(room, pack, "cmd"), token.toString("base64"), { qos: 1 });
    return true;
  }
  time(room: string, pack: string, now: number) { this.#c.publish(topic(room, pack, "time"), wrap(this.#secret(room, pack), "TIME", String(now))); }
  close() { return this.#c.endAsync(true); }
}
