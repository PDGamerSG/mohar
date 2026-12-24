// The only file that touches signing keys. Keys are derived from one master secret and never stored or returned.
import { createECDH, createHmac, createPrivateKey, createPublicKey, hkdfSync, sign, timingSafeEqual, type KeyObject } from "node:crypto";
import { ACTION, isDecision, type Action, type Decision, type Role } from "./policy.ts";

export const ROLE: Record<Role, number> = { payments: 0, lender: 1, service: 2, root: 3, guardian: 4 };
/** The 40 bytes every signature covers. */
export function bodyOf(pack: string, role: Role, action: Action, value: number, o: { counter: number; issued: number; expires: number }) {
  const body = Buffer.alloc(40);
  body.write("MHR1", 0);
  body.write(pack, 4, 16, "utf8");
  body[20] = ROLE[role]; body[21] = ACTION[action];
  body.writeUInt32LE(o.counter, 24); body.writeUInt32LE(o.issued, 28); body.writeUInt32LE(o.expires, 32); body.writeUInt32LE(value, 36);
  return body;
}
export const privateKey = (seed: Buffer) => createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: "der", type: "pkcs8" });
export const publicKey = (k: KeyObject) => raw(k);
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const raw = (k: KeyObject) => createPublicKey(k).export({ format: "der", type: "spki" }).subarray(-32);

export class Vault {
  readonly #master: Buffer;
  constructor(master: string) {
    if (Buffer.byteLength(master) < 32) throw new Error("MOHAR_MASTER_KEY needs at least 32 characters");
    this.#master = Buffer.from(master);
  }
  #derive(label: string) { return Buffer.from(hkdfSync("sha256", this.#master, "mohar-v1", label, 32)); }
  #key(label: string) { return createPrivateKey({ key: Buffer.concat([PKCS8, this.#derive(label)]), format: "der", type: "pkcs8" }); }
  #issuer(room: string, role: Role, generation: number) { return this.#key(`${room}/issuer/${role}/${generation}`); }

  issuerPublic(room: string, role: Role, generation = 0) { return raw(this.#issuer(room, role, generation)); }
  packSecret(room: string, pack: string) { return this.#derive(`${room}/pack/${pack}`); }
  /** Simulation only: a real pack makes this key itself and the cloud sees just the public half. */
  simulatedDeviceSeed(room: string, pack: string) { return this.#derive(`${room}/device/${pack}`); }
  simulatedDevicePublic(room: string, pack: string) { return raw(this.#key(`${room}/device/${pack}`)); }

  /** Seals a rules-engine decision for one battery. A limit, a key change and an update are still useless without the guardian's signature. */
  seal(room: string, d: Decision, o: { counter: number; issued: number; expires: number; generation?: number }) {
    if (!isDecision(d)) throw new Error("the vault seals only decisions made by the rules engine");
    const body = bodyOf(d.pack, d.role, d.action, d.value, o), m = d.extra ? Buffer.concat([body, d.extra]) : body;
    return Buffer.concat([m, sign(null, m, this.#issuer(room, d.role, o.generation ?? 0))]);
  }
  /** Break-in drill only: what a thief who owns this whole server can sign. The rules engine is not asked. */
  sealAsThief(room: string, pack: string, action: Action, value: number, o: { counter: number; issued: number; expires: number; generation?: number }) {
    const body = bodyOf(pack, "lender", action, value, o);
    return Buffer.concat([body, sign(null, body, this.#issuer(room, "lender", o.generation ?? 0))]);
  }
  /** A pass that lets one phone read one battery until a date. It opens data, never a command. */
  phonePass(room: string, pack: string, phoneKey: Buffer, until: number, generation = 0) {
    const m = Buffer.alloc(56); m.write("MHP1", 0); m.write(pack, 4, 16, "utf8"); m.writeUInt32LE(until, 20); phoneKey.copy(m, 24, 0, 32);
    return Buffer.concat([m, sign(null, m, this.#issuer(room, "service", generation))]);
  }
  shortCode(room: string, pack: string, index: number) {
    const m = Buffer.alloc(24);
    m.write("CODE", 0); m.write(pack, 4, 16, "utf8"); m.writeUInt32LE(index, 20);
    const v = createHmac("sha512", this.packSecret(room, pack)).update(m).digest().readBigUInt64BE();
    return String(v % 1_000_000_000n).padStart(9, "0");
  }
  auditPublic(room: string) { return raw(this.#key(`${room}/audit`)); }
  /** count = how many entries concern this battery, facts = digest of the summary shown with them. Both are signed, so neither can be trimmed later. */
  signAudit(room: string, head: string, pack: string, count: number, facts: string) { return sign(null, Buffer.from(`MOHAR-AUDIT:${room}:${head}:${pack}:${count}:${facts}`), this.#key(`${room}/audit`)); }

  /** Receipts, closing certificates and payment records: signed once, checkable by anybody, for ever. */
  signPaper(room: string, text: string) { return sign(null, Buffer.from(`MOHAR-PAPER:${text}`), this.#key(`${room}/audit`)); }
  signFeed(room: string, text: string) { return sign(null, Buffer.from(text), this.#key(`${room}/audit`)); }

  /** The registry's word that this public key belongs to this battery. Made once, when the battery is built. */
  certifyDevice(room: string, pack: string, own?: string) {
    const key = own ?? this.simulatedDevicePublic(room, pack).toString("hex");
    return { devicePublicKey: key, certificate: sign(null, Buffer.from(`MOHAR-DEVICE:${room}:${pack}:${key}`), this.#key(`${room}/audit`)).toString("hex") };
  }

  /** The registry's word on a charging point: its key, its name and who gets the money. A new sticker cannot change any of them. */
  certifyCharger(room: string, c: { id: string; name: string; payee: string }) {
    const chargerKey = raw(this.#key(`${room}/charger/${c.id}`)).toString("hex");
    return { chargerKey, certificate: sign(null, Buffer.from(`MOHAR-CHARGER:${JSON.stringify([room, c.id, c.name, c.payee, chargerKey])}`), this.#key(`${room}/audit`)).toString("hex") };
  }
  /** Simulation only: a real charger keeps this key inside itself. */
  signOffer(room: string, id: string, offer: string) { return sign(null, Buffer.from(`MOHAR-OFFER:${offer}`), this.#key(`${room}/charger/${id}`)); }

  /** The registry's second key, for companies and owners' phones. It is a P-256 key, because the secure chip in a phone makes that kind. */
  #registry(room: string) {
    const d = this.#derive(`${room}/registry-p256`), e = createECDH("prime256v1"); e.setPrivateKey(d);
    const pub = e.getPublicKey(), b = (x: Buffer) => x.toString("base64url");
    return { pub, key: createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: b(d), x: b(pub.subarray(1, 33)), y: b(pub.subarray(33)) } }) };
  }
  registryPublic(room: string) { return this.#registry(room).pub.toString("hex"); }
  /** The registry's word on a company or on an owner's phone. `text` starts with what it is about, so one can never pass for the other. */
  signRegistry(room: string, text: `MOHAR-COMPANY:${string}` | `MOHAR-OWNER:${string}`) { return sign("sha256", Buffer.from(text), { key: this.#registry(room).key, dsaEncoding: "ieee-p1363" }).toString("hex"); }

  /** Link keys for the console and for each driver. */
  linkKey(room: string, who: string) { return createHmac("sha256", this.#derive("links")).update(`${room}/${who}`).digest("base64url").slice(0, 24); }
  checkLink(room: string, who: string, given: string | undefined) {
    const a = Buffer.from(this.linkKey(room, who)), b = Buffer.from(given ?? "");
    return a.length === b.length && timingSafeEqual(a, b);
  }
  paymentTag(ref: string) { return createHmac("sha256", this.#derive("simulated-payments")).update(ref).digest("hex"); }
}
