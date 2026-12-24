// One demo room: a small fleet, its own clock, its own keys and its own audit log.
// Vehicles and radio are simulated. Seals, rules, the battery agent and the logs are the real thing.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { BLIND, chain, EVENTS, FAULTS, KINDS, PackAgent, profileFault, PROFILES, RESULTS, UPDATE_STEP, WAITS, ZERO_HEAD, type Kind, type PackEvent, type Profile, type View } from "./agent.ts";
import { ACTION, backupCode, cancel, clearTamper, compensation, DAY, daytime, excuse, FOREVER, fleetCap, GRACE, HOUR, payment, promise, release, restrict, rotate, TWO_KEYS, update, warningsDue, type Action, type Check, type Decision, type Limit, type Loan, type Refusal, type Role } from "./policy.ts";
import { findCampaigns, type Attempt, type Campaign, type Graph } from "./graph.ts";
import { CANNOT_WORK, newBook, RULING, type Appeal, type Book, type Guardian, type Shield, type Signed } from "./guardian.ts";
import type { Proof } from "./link.ts";
import type { readSms } from "./sms.ts";
import { AuditLog, sha256, type Store } from "./store.ts";
import { who } from "./who.ts";
import { CASES, register } from "./cases.ts";
import { bankSaid, claimed, dataNotice, due, heat, medical, NOTICE_VERSION, promised, receipt, cashTaken, SMS, status, visiting, warning, type Lang } from "./words.ts";
import type { Vault } from "./vault.ts";

/** Everything a room trusts. The guardian has its own keys; nothing in this file can reach them. */
export type Trust = { vault: Vault; guardian: Guardian; graph: Graph };
const STEP = 5, LAYOUT = 7, ROLES = ["payments", "lender", "service", "root"] as const;
export const AREAS: Record<string, [number, number]> = {
  "Laxmi Nagar": [28.6304, 77.2773], "Karol Bagh": [28.6514, 77.1907], "Chandni Chowk": [28.6506, 77.2303],
  "Najafgarh": [28.6090, 77.012], "Dwarka": [28.5921, 77.046], "Rohini": [28.7495, 77.0565], "Okhla": [28.5355, 77.2756],
};
export const STATIONS = ["Akshardham swap point", "Pusa Road swap point", "Red Fort charger", "Okhla swap point"];
const NAMES = ["Ramesh", "Sunita", "Imran", "Gurpreet", "Lakshmi", "Bablu", "Farida", "Mukesh", "Anil", "Kavita", "Salim", "Deepak", "Rekha", "Harish", "Naseem", "Pooja", "Vikram", "Shanti", "Yusuf", "Meena", "Rajesh", "Tara", "Om", "Jyoti"];

/** drive = working (riding, watering). park = resting. jam = standing still with the key on. */
type Mode = "auto" | "drive" | "park" | "jam";
type Pending = { token: string; action: string; at: number; until: number };
/** What a maker declared: the safety profile, and what to call things on screen. */
export type Custom = { title: string; busyWord: string; profile: Profile };
type PackData = {
  id: string; kind: "mohar" | "legacy" | "remote"; machine: Kind; /** only for a maker's own battery */ custom: Custom | null; driver: string; lang: Lang; area: string; lat: number; lng: number; heading: number;
  mode: Mode; speed: number; leg: number; online: boolean; reachable: boolean; sensorsOk: boolean; removed: boolean; loan: Loan;
  counters: number[]; generations: number[]; codesIssued: number; pending: Pending[]; logHead: string; logSeq: number; logOk: boolean;
  legacyOn: boolean; strandedAt: number | null; paidWhileOff: number | null; paidByCode: boolean; remoteView: View | null; remoteSeen: number;
  // simulated cells
  temp: number; soc: number; charging: boolean; overheat: boolean; badFirmware: boolean;
  offSince: number | null; disputedSeconds: number; compensation: number; heatSeen: number; exactSeen: number;
  medicalAt: number | null; /** reported broken, not repaired yet */ faultAt?: number | null; repairedAt?: number | null; /** an agent's visit, told to the driver a day before */ visit?: { agent: string; code: string; from: number; until: number } | null; /** counts replaced phones, so old links stop */ linkGen?: number; closedAt?: number | null; papersAt?: number | null; proof: Proof | null;
  consents: { location: boolean; voice: boolean }; consentLog: { at: number; item: string; on: boolean; notice: string }[];
};
/** Cash taken by a collection agent. settledAt = when the agent handed it over. The driver is credited at `at`, whatever happens later. */
export type Cash = { id: string; no: string; pack: string; agent: string; amount: number; at: number; settledAt: number | null; planned: boolean; late: boolean };
/** Money that left the user's bank and has not reached us. until = the day by which the bank should have answered. */
export type Stuck = { id: string; pack: string; ref: string; amount: number; at: number; until: number; protects: boolean; state: "waiting" | "arrived" | "returned" | "silent"; endedAt: number | null };
/** RBI, 20 September 2019: an unconfirmed payment to a merchant is settled within five days. */
export const BANK_DAYS = CASES.payment.days;
/** A stolen machine: one case for the driver, the police, the insurer and the lender. backAt = when it was found. */
export type Theft = { id: string; no: string; pack: string; at: number; words: string; fir: string | null; place: [number, number]; placeAt: number; seen: { at: number; station: string }[]; backAt: number | null };
/** A battery somebody wants to finance. No money moves before all four proofs are there and a second person agreed. */
export type Application = {
  id: string; pack: string; driver: string; area: string; principal: number; dailyRent: number; at: number; code: string;
  proved: number | null; agreed: number | null; fitted: number | null; note: string; wrong?: number; decided: { at: number; ok: boolean; why: string } | null;
  /** the lender's number and terms, if the loan was in the loan book already */ loan?: string; terms?: string; /** the member of staff who wrote it down */ by?: string;
};
/** Batteries on the dealer's shelf. The maker's registry knows their keys. */
export const STOCK = ["DL-ER-0601", "DL-ER-0602", "DL-ER-0603", "DL-ER-0604", "DL-ER-0605", "DL-ER-0606"];
export const AGENT = { id: "A-7", name: "Vikas" };
export type Rollout = { version: number; kind: "good" | "crashes" | "tampered"; stage: number; waves: string[][]; state: "running" | "halted" | "done"; note: string; startedAt: number };
const IMAGE = readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url));
/** The "firmware image" of the simulated fleet: the real agent binary with a version mark. Nothing executes it here. */
const imageFor = (version: number) => Buffer.concat([IMAGE, Buffer.from(`MOHAR-FW ${version}`)]);
const DEVICE_SPKI = Buffer.from("302a300506032b6570032100", "hex");
export const noticeHash = (lang: Lang) => sha256(NOTICE_VERSION + JSON.stringify(dataNotice(lang)));
export type Notice = { id: string; pack: string; at: number; hours: number; what: "pause" | "limp" | "charge" | "credit" | "heat" | "visit" | "cash" | "bank"; for: number; text: string; en: string; lang: Lang; delivered: boolean };
export type Alert = { id: string; at: number; kind: "attack" | "tamper" | "stolen-seen" | "undelivered" | "log" | "heat" | "update" | "copy"; text: string; packs: string[] };
type Pack = PackData & { agent: PackAgent | null };
export type Link = { send(room: string, pack: string, token: Buffer): boolean };

/** What a fleet remembers, besides its batteries and its log. One list for saving and loading, so nothing new is forgotten on a restart. */
const KEPT = ["now", "speed", "seed", "attempts", "notices", "alerts", "restores", "limits", "frozen", "rollout", "book", "gone", "visits", "cash", "stuck", "thefts", "applications", "areas", "tally", "crew"] as const satisfies readonly (keyof Room)[];

export class Room {
  now: number; speed = 1; seed: number; touched = Date.now(); dirty = true;
  packs = new Map<string, Pack>();
  attempts: Attempt[] = []; notices: Notice[] = []; alerts: Alert[] = []; restores: { pack: string; seconds: number }[] = [];
  limits: { pack: string; at: number }[] = []; frozen: { at: number; why: string } | null = null; rollout: Rollout | null = null;
  audit: AuditLog;
  /** The links of technicians and cash agents. gen goes up when somebody who took one leaves, and then the old links stop. */
  crew: { gen: number; taken: string[] } = { gen: 0, taken: [] };
  #lastMinute = 0;
  /** Warnings already sent for one limit, so a big fleet does not search all old notices every minute. */
  #told = new Map<string, number[]>();
  /** Counts saves. If somebody else saved this fleet in between, ours is old and must not overwrite it. */
  #version = 0; #saving: Promise<void> = Promise.resolve(); stale = false;
  readonly id: string; readonly trust: Trust; readonly vault: Vault; readonly guardian: Guardian; readonly graph: Graph; link: Link | null = null;
  book: Book = newBook(); gone = false; visits: string[] = []; cash: Cash[] = []; stuck: Stuck[] = []; thefts: Theft[] = []; applications: Application[] = []; areas: { area: string; why: string; until: number; machines: number }[] = []; tally = { asked: 0, refused: 0, wrong: 0 };

  constructor(id: string, trust: Trust, now = Math.floor(Date.now() / 1000)) {
    this.id = id; this.audit = new AuditLog(id); this.trust = trust; this.vault = trust.vault; this.guardian = trust.guardian; this.graph = trust.graph; this.now = now;
    this.seed = Number.parseInt(sha256(id).slice(0, 7), 16) + 1;
  }
  static create(id: string, trust: Trust, now?: number) {
    const r = new Room(id, trust, now), t = r.now, areas = Object.keys(AREAS), loanOf = (o: Partial<Loan> = {}): Loan => ({ plan: "rental", principal: 72_000_00, paid: 11_000_00, dailyRent: 350_00, consentAt: t - 90 * DAY, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0, ...o });
    // Sunita's battery was stopped the proper way, before today: eight days late, two signatures, notice, daytime. Now it has no network.
    r.now = t - 4 * DAY;
    r.audit.add(r.now, "room.created", null, { simulated: ["vehicles", "Bluetooth", "machine hardware"], issuers: r.issuerKeys() });
    const sunita = r.#add("DL-ER-0415", { driver: "Sunita", area: areas[0]!, mode: "park", credit: t - 8 * DAY, loan: loanOf() });
    r.restrict(sunita.id, "SCHEDULE_PAUSE");
    while (r.now < t) { r.now += 10; r.#move(sunita); if (r.now - r.#lastMinute >= 60) { r.#lastMinute = r.now; r.#minute(); } }
    r.now = t; r.#minute(); sunita.online = false; r.packs.clear();
    for (let i = 0; i < 24; i++) {
      if (i === 1) { r.packs.set(sunita.id, sunita); continue; }
      const loan = i % 3 === 2;
      const o: Partial<PackData> & { credit?: number } = { credit: t + (1 + (i % 5)) * DAY };
      if (i === 0) o.credit = t - 2 * DAY - HOUR;                              // Ramesh: two days late
      if (i === 2) o.credit = t - 34 * DAY;                                    // Imran: loan, 34 days late
      if (i === 5) Object.assign(o, { paidOff: true });
      if (i === 6 || i === 7) o.kind = "legacy";
      r.#add(`DL-ER-${String(412 + i * 3).padStart(4, "0")}`, {
        driver: NAMES[i]!, lang: i % 4 === 3 ? "en" : "hi", area: areas[Math.floor(i / 4)]!, ...o,
        loan: loanOf({ plan: loan ? "loan" : "rental", paid: i === 5 ? 71_650_00 : (10 + i) * 1000_00, consentAt: i === 9 ? null : t - 90 * DAY }),
      });
    }
    r.packs.get("DL-ER-0412")!.mode = "drive";
    // An e-ambulance, also bought on credit and late. Its battery accepts no stop at all.
    r.#add("DL-AM-0301", { machine: "care", driver: "Kamla", area: "Najafgarh", credit: t - 40 * DAY, loan: loanOf({ principal: 45_000_00, dailyRent: 90_00 }) });
    return r;
  }
  #add(id: string, o: Partial<PackData> & { loan: Loan; driver: string; area: string; credit?: number }) {
    const [lat, lng] = AREAS[o.area] ?? [28.61, 77.21], { credit = this.now + DAY, ...rest } = o;
    const p: Pack = {
      id, kind: "mohar", machine: "battery", custom: null, lang: "hi", lat: lat + (this.#rnd() - 0.5) / 60, lng: lng + (this.#rnd() - 0.5) / 60, heading: this.#rnd() * 6.28,
      mode: "auto", speed: 0, leg: 0, online: true, reachable: true, sensorsOk: true, removed: false, counters: [0, 0, 0, 0], generations: [0, 0, 0, 0],
      codesIssued: 0, pending: [], logHead: ZERO_HEAD, logSeq: 0, logOk: true, legacyOn: true, strandedAt: null, paidWhileOff: null, paidByCode: false, remoteView: null, remoteSeen: 0,
      temp: 24, soc: 55 + this.#rnd() * 40, charging: false, overheat: false, badFirmware: false, offSince: null, disputedSeconds: 0, compensation: 0, heatSeen: 0, exactSeen: 0, medicalAt: null, proof: null,
      consents: { location: true, voice: false }, consentLog: [],
      ...rest, agent: null,
    };
    this.packs.set(id, p);
    if (p.kind === "mohar") {
      p.agent = new PackAgent().init({ id, ...this.provisioning(id), deviceSeed: this.vault.simulatedDeviceSeed(this.id, id), now: this.now, creditUntil: credit, grace: GRACE[p.loan.plan], kind: p.machine, ...(p.custom && { profile: p.custom.profile }) });
      this.guardian.enrol(this.book, id, p.agent.deviceKey(), profileOf(p), p.loan.plan);
      if (p.loan.consentAt === null) this.#shield(p, "consent", FOREVER);
    }
    return p;
  }
  provisioning(pack: string) { return { keys: [...ROLES.map((r) => this.vault.issuerPublic(this.id, r)), this.guardian.publicKey(this.id)], secret: this.vault.packSecret(this.id, pack) }; }
  issuerKeys() { return { ...Object.fromEntries(ROLES.map((r) => [r, this.vault.issuerPublic(this.id, r).toString("hex")])), guardian: this.guardian.publicKey(this.id).toString("hex") }; }
  #rnd() { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }

  get(id: string) { const p = this.packs.get(id); if (!p) throw new RoomError(404, "No such machine."); return p; }
  view(p: Pack): View | null { return p.agent ? p.agent.view() : p.remoteView; }
  /** Paid, but the battery is offline and has not heard. */
  #waiting(p: Pack) { return p.pending.some((t) => t.action === "ADD_CREDIT" || t.action === "RELEASE"); }
  #need(p: Pack) { const v = this.view(p); if (!v) throw new RoomError(409, p.kind === "legacy" ? "This battery has no Mohar agent." : "This battery has not reported yet."); return v; }

  // ---- time -------------------------------------------------------------------------------------------------
  advance(seconds: number) {
    const end = this.now + Math.min(seconds, 14 * DAY);
    while (this.now + STEP <= end) {
      this.now += STEP;
      for (const p of this.packs.values()) if (p.kind !== "remote") this.#move(p);
      if (this.now - this.#lastMinute >= 60) { this.#lastMinute = this.now; for (const p of this.packs.values()) this.#cells(p); this.#minute(); }
    }
    this.#minute();
    this.dirty = true;
  }
  #move(p: Pack) {
    const on = p.agent ? p.agent.powered : p.legacyOn, hour = ((this.now + 19800) % DAY) / HOUR;
    if (p.custom) {
      // "jam" = the work is done but the user has not finished: goods are out of the cold store, the booking still runs.
      const m = p.custom.profile, works = p.mode === "drive", level = m.busyActivity === BLIND ? 0 : (m.busyActivity * 3) / 10;
      p.speed = works ? level || 1 : 0;
      p.agent!.tick(on && works ? level : 0, on && works && m.busyMa !== BLIND ? m.busyMa * 2 : 0, works || p.mode === "jam", p.sensorsOk, this.now);
      return;
    }
    if (p.machine !== "battery") {
      // A pump waters from nine to one unless told otherwise. A meter and an oxygen machine always run.
      p.speed = p.machine !== "pump" ? 0 : p.mode === "drive" || (p.mode === "auto" && hour >= 9 && hour < 13) ? 5 : 0;
      const works = p.machine === "care" || p.speed > 0;
      p.agent!.tick(on ? p.speed : 0, on && works ? 8000 : 200, p.speed > 0, p.sensorsOk, this.now);
      return;
    }
    if (p.mode === "auto" && this.now >= p.leg) {
      const night = hour;
      const rest = p.speed > 0 || night < 6 || night > 22;
      p.leg = this.now + (rest ? 60 + this.#rnd() * 420 : 180 + this.#rnd() * 900);
      p.speed = rest ? 0 : 9 + this.#rnd() * 14;
    }
    if (p.mode === "park" || p.mode === "jam" || p.removed) p.speed = 0;
    if (p.mode === "drive") p.speed = p.speed || 18;
    const real = !on ? 0 : p.agent?.capped ? Math.min(p.speed, 10) : p.speed;
    if (real > 0) {
      p.heading += (this.#rnd() - 0.5) * 0.6;
      const home = AREAS[p.area] ?? [p.lat, p.lng];
      if (Math.hypot(p.lat - home[0], p.lng - home[1]) > 0.012) p.heading = Math.atan2(home[1] - p.lng, home[0] - p.lat);
      const d = (real / 3.6) * STEP / 111_000;
      p.lat += Math.cos(p.heading) * d; p.lng += Math.sin(p.heading) * d;
    }
    p.agent?.tick(real, real > 0 ? 9000 : 200, real > 0 || p.mode === "jam", p.sensorsOk, this.now);
  }
  /** Simulated cells, once a minute: charge level, temperature, and the charger obeying the battery's yes or no. */
  #cells(p: Pack) {
    if (!p.agent || p.machine !== "battery") return;
    const moving = p.speed > 0 && p.agent.powered, hour = ((this.now + 19800) % DAY) / HOUR, ambient = 17 + 6 * Math.sin(((hour - 9) / 24) * 6.28);
    if (moving || p.soc >= 95 || p.removed) p.charging = false; else if (p.soc < 35) p.charging = true;
    const current = moving ? 9000 : p.charging && p.agent.chargeOk ? -25_000 : 200;
    p.soc = Math.max(5, Math.min(100, p.soc - current / 60_000));
    p.temp += p.overheat ? (p.temp < 75 ? 12 : 0) : (ambient + (moving ? 12 : current < 0 ? 8 : 1) - p.temp) * 0.08;
    p.agent.health(p.temp, current, p.sensorsOk, this.now);
  }
  #minute() {
    for (const p of this.packs.values()) {
      const v = p.agent ? p.agent.brief() : p.remoteView;
      if (!v) continue;
      if (p.agent) this.#collect(p, v, (from, last) => p.agent!.eventsAfter(from, last));
      if (p.paidWhileOff !== null && v.on && !v.limited && !v.noCharge) {
        const seconds = this.now - p.paidWhileOff; p.paidWhileOff = null;
        this.restores.push({ pack: p.id, seconds });
        if (!p.paidByCode) this.#compensate(p, seconds, false); // a code works when the driver types it, so that wait is not ours
      }
      p.offSince = v.on && !v.limited && !v.noCharge ? null : p.offSince ?? this.now;
      if (p.loan.disputeOpen && p.offSince !== null) p.disputedSeconds = Math.max(p.disputedSeconds, this.now - p.offSince);
      p.pending = p.pending.filter((t) => t.until >= this.now);
      if (p.loan.promise && this.now > p.loan.promise.until) {
        this.audit.add(this.now, "promise.broken", p.id, p.loan.promise); p.loan.promise = null; p.loan.promisesBroken++;
      }
      if (v.hotAt && v.hotAt !== p.heatSeen) this.#hot(p, v.hotAt);
      this.#warn(p, v);
    }
    for (const x of this.stuck) if (x.state === "waiting" && this.now >= x.until) this.#bankEnds(x, "silent");
    this.#rollOn();
  }
  #hot(p: Pack, hotAt: number) {
    p.heatSeen = hotAt;
    const n: Notice = { id: randomUUID(), pack: p.id, at: this.now, hours: 0, what: "heat", for: hotAt, lang: p.lang, delivered: p.reachable, text: heat(p.lang, p.driver), en: heat("en", p.driver) };
    this.notices.push(n);
    this.audit.add(this.now, "notice", p.id, { what: "heat", delivered: n.delivered, text: n.text });
    this.#alert("heat", `${p.id} ${p.temp >= 60 ? "is too hot" : "is heating up fast"} (${p.temp.toFixed(0)} °C). Charging is refused and the driver was ${n.delivered ? "told to stop" : "not reachable"}.`, [p.id]);
  }
  /** Money back when we were late or wrong. It comes off what the driver owes. */
  #compensate(p: Pack, seconds: number, wrongful: boolean) {
    const amount = compensation({ loan: p.loan, seconds, wrongful });
    if (!amount) return 0;
    p.compensation += amount; p.loan.paid = Math.min(p.loan.principal, p.loan.paid + amount);
    this.audit.add(this.now, "compensation", p.id, { amount, seconds, why: wrongful ? "a limit was wrong" : "power came back more than an hour after payment" });
    if (p.loan.paid >= p.loan.principal && !this.view(p)?.released) this.#act(p, release(p.id, p.loan));
    return amount;
  }

  // ---- firmware rollout: one battery first, then a few, then the rest; it stops by itself if one fails --------------
  startRollout(kind: Rollout["kind"]) {
    if (this.rollout?.state === "running") throw new RoomError(409, "A rollout is already running.");
    // A battery somebody breathes with is updated by a technician who stands next to it, never from here.
    const packs = [...this.packs.values()].filter((p) => p.agent && p.online && p.machine !== "care" && !p.agent.view().fwState).sort((a, b) => Number(a.mode === "drive") - Number(b.mode === "drive")).map((p) => p.id);
    const version = packs.reduce((v, id) => Math.max(v, this.get(id).agent!.view().fwVersion), 0) + 1, waves = [packs.slice(0, 1)];
    for (let done = 1, size = 4; done < packs.length; done += size, size *= 10) waves.push(packs.slice(done, done + size)); // each group is at most ten times the last one
    this.rollout = { version, kind, stage: 0, waves: waves.filter((w) => w.length), state: "running", note: "", startedAt: this.now };
    this.audit.add(this.now, "rollout.started", null, { version, waves: this.rollout.waves.map((w) => w.length) });
    this.#offer(); this.#minute(); this.dirty = true;
    return this.rollout;
  }
  #offer() {
    const r = this.rollout!, image = imageFor(r.version), hash = createHash("sha512").update(image).digest().subarray(0, 32);
    for (const id of r.waves[r.stage]!) {
      const p = this.get(id), a = p.agent!;
      if (a.brief().fwVersion >= r.version) continue;
      const d = this.#act(p, update(id, a.brief().fwVersion, r.version, hash));
      if (!d.ok || d.delivery !== RESULTS[0]) continue; // offline since: the sealed offer waits, and expires in seven days
      const sent = Buffer.from(image); if (r.kind === "tampered") sent[1000]! ^= 1;
      a.updateData(sent); a.updateEnd(this.now);
      p.badFirmware = r.kind === "crashes";
    }
  }
  #rollOn() {
    if (!this.rollout || this.now - this.rollout.startedAt > 30 * DAY) return;
    for (const p of this.packs.values()) {
      const a = p.agent; if (!a) continue;
      if (a.updateDue()) a.updateStarted(this.now);
      else if (!p.badFirmware && a.brief().fwState === 3) a.updateHealthy(this.now);
    }
    const r = this.rollout; if (r?.state !== "running") return;
    const wave = r.waves[r.stage]!.map((id) => ({ id, p: this.get(id), v: this.get(id).agent!.brief() }));
    const failed = wave.filter((w) => w.p.online && !w.v.fwState && w.v.fwVersion < r.version);
    if (failed.length) {
      r.state = "halted"; r.note = `${failed.map((f) => f.id).join(", ")} stayed on version ${failed[0]!.v.fwVersion}. ${r.waves.slice(r.stage + 1).flat().length} batteries were never offered version ${r.version}.`;
      this.#alert("update", `Firmware ${r.version} stopped by itself. ${r.note}`, failed.map((f) => f.id));
    } else if (wave.every((w) => !w.p.online || (w.v.fwVersion >= r.version && !w.v.fwState))) {
      if (++r.stage < r.waves.length) this.#offer();
      else { r.state = "done"; r.note = `All reachable batteries run version ${r.version}.`; this.audit.add(this.now, "rollout.done", null, { version: r.version }); }
    }
  }
  /** Pulls new events off the pack and checks them against the log head the battery signs. */
  #collect(p: Pack, v: View, read: (from: number, last: number) => PackEvent[]) {
    if (v.logSeq === p.logSeq) return;
    const events = read(p.logSeq, v.logSeq), whole = events[0]?.seq === p.logSeq + 1 && events.at(-1)?.seq === v.logSeq;
    const ok = whole && chain(p.logHead, events) === v.logHead;
    for (const e of events) this.audit.add(e.at, "pack.event", p.id, { seq: e.seq, event: EVENTS[e.kind], detail: e.kind === 9 ? UPDATE_STEP[e.detail] : e.detail, result: RESULTS[e.result], raw: [e.kind, e.detail, e.result] });
    // A separate device is told over MQTT, and only its own log proves that it listened.
    if (p.kind === "remote") for (const e of events) if (e.kind === 1 && !e.result) { const i = p.pending.findIndex((t) => ACTION[t.action as Action] === e.detail); if (i >= 0) p.pending.splice(i, 1); }
    if (!ok) {
      p.logOk = false;
      this.audit.add(this.now, "pack.log-gap", p.id, { expectedFrom: p.logSeq + 1, received: events.map((e) => e.seq) });
      this.#alert("log", `${p.id}: the battery's log does not add up. Some events are missing or were changed.`, [p.id]);
    }
    p.logHead = v.logHead; p.logSeq = v.logSeq;
  }
  #warn(p: Pack, v: View) {
    if (v.released) return;
    const limits: ["pause" | "limp" | "charge" | "credit", number][] = [["pause", v.pauseAt], ["limp", v.limpAt], ["charge", v.chargeAt], ["credit", v.pauseAt || v.chargeAt || v.limpAt || v.limited || v.protectedUntil > this.now ? 0 : v.capAt]];
    for (const [what, at] of limits) {
      if (!at) continue;
      const told = `${p.id}/${what}/${at}`, sent = this.#told.get(told) ?? [];
      // After a long gap only the most urgent warning is worth sending.
      const hours = warningsDue(at, this.now, sent).at(-1);
      if (hours === undefined) continue;
      const n: Notice = {
        id: randomUUID(), pack: p.id, at: this.now, hours, what, for: at, lang: p.lang, delivered: p.reachable,
        text: "", en: "",
      };
      const said = { name: p.driver, hours, what, due: due(p.loan, v.creditUntil, this.now), daily: p.loan.dailyRent, kind: p.machine } as const;
      // Already paid: tell the driver the step that is left, not to pay again.
      const paid = this.#waiting(p) ? this.explain(p.id) : null;
      n.text = paid?.text ?? warning(p.lang, said); n.en = paid?.en ?? warning("en", said);
      this.notices.push(n); this.#told.set(told, [...sent, hours]);
      this.audit.add(this.now, "notice", p.id, { hours, what, takesEffect: at, delivered: n.delivered, text: n.text });
      if (!n.delivered && what !== "credit") {
        const r = this.#act(p, cancel(p.id, "A warning could not be delivered."));
        this.#alert("undelivered", `${p.id}: the driver could not be reached, so ${r.delivery === RESULTS[0] ? "the limit was lifted" : "the limit must be lifted, but the battery has not confirmed that yet"}.`, [p.id]);
        return;
      }
    }
  }
  #alert(kind: Alert["kind"], text: string, packs: string[]) {
    this.alerts.push({ id: randomUUID(), at: this.now, kind, text, packs });
    this.audit.add(this.now, "alert", packs.length === 1 ? packs[0]! : null, { kind, text, packs });
  }

  // ---- decisions, seals and delivery -------------------------------------------------------------------------
  #act(p: Pack, d: Decision | Refusal) {
    this.audit.add(this.now, d.ok ? "decision.allowed" : "decision.refused", p.id, { action: d.action, checks: d.checks, ...(d.ok && { value: d.value }) });
    this.dirty = true;
    if (!d.ok) return { ok: false as const, action: d.action, checks: d.checks, delivery: null };
    // What helps the user never expires: a paid day must still count when the battery comes back after a month.
    const slot = ROLES.indexOf(d.role as (typeof ROLES)[number]), two = TWO_KEYS.has(d.action), until = d.action === "UPDATE" ? this.now + 7 * DAY : two && d.action !== "ROTATE_KEY" ? this.now + DAY : FOREVER;
    let token: Buffer = this.vault.seal(this.id, d, { counter: ++p.counters[slot]!, issued: this.now, expires: until, generation: p.generations[slot]! });
    let checks = d.checks;
    if (two) {
      const g = this.guardian.cosign(this.id, this.book, token, this.#status(p), this.now);
      this.audit.add(this.now, g.ok ? "guardian.signed" : "guardian.refused", p.id, { action: d.action, checks: g.checks });
      checks = [...checks, ...g.checks.map((c) => ({ ...c, rule: `Guardian: ${c.rule}` }))];
      if (!g.token) return { ok: false as const, action: d.action, checks, delivery: null };
      token = g.token;
    }
    return { ok: true as const, action: d.action, checks, value: d.value, delivery: this.#send(p, d.action, d.role, token, until) };
  }
  #send(p: Pack, action: Action, role: Role, token: Buffer, until = FOREVER) {
    this.audit.add(this.now, "sealed", p.id, { action, role, counter: token.readUInt32LE(24), token: token.toString("base64url") });
    this.dirty = true;
    return this.#deliver(p, { token: token.toString("base64url"), action, at: this.now, until });
  }
  /** The battery's own signed word about where it stands. */
  #status(p: Pack): Signed | null {
    if (p.agent) return p.online ? p.agent.status() : null;
    return p.proof && { report: Buffer.from(p.proof.status[0], "hex"), signature: Buffer.from(p.proof.status[1], "hex") };
  }
  /** Asks the guardian to protect a user, or to end that. The guardian tells the battery itself, with its own key. */
  #shield(p: Pack, why: Shield, until: number) {
    const end = this.guardian.shield(this.book, p.id, why, until);
    if (end === null) return;
    this.audit.add(this.now, until ? "guardian.protects" : "guardian.protection-over", p.id, { why, until: end });
    this.#send(p, "PROTECT", "guardian", this.guardian.help(this.id, this.book, p.id, "PROTECT", end, this.now));
  }
  #deliver(p: Pack, t: Pending): string {
    if (p.kind === "remote") {
      p.pending.push(t);
      return p.online && this.link?.send(this.id, p.id, Buffer.from(t.token, "base64url")) ? "sent over MQTT" : "waiting: battery offline";
    }
    if (p.online) return RESULTS[p.agent!.receive(Buffer.from(t.token, "base64url"), this.now)]!;
    p.pending.push(t);
    return "waiting: battery offline";
  }
  setOnline(id: string, online: boolean) {
    const p = this.get(id);
    p.online = online;
    if (!online) return;
    // Only things that help the user, key changes and updates ever wait here. The guardian signs no limit for a battery it cannot hear.
    for (const t of p.pending.splice(0)) if (t.until >= this.now) this.#deliver(p, t);
    this.#minute();
  }
  restrict(id: string, action: Limit) {
    const p = this.get(id);
    const r = this.#act(p, restrict({ pack: id, action, facts: this.#need(p), loan: p.loan, fleet: this.fleet(id), now: this.now, waiting: this.#waiting(p), offline: !p.online, profile: profileOf(p), charges: p.machine === "battery" }));
    if (r.ok) this.limits.push({ pack: id, at: this.now });
    this.tally.asked++; if (!r.ok) this.tally.refused++;
    return r;
  }
  /** Other batteries limited in the last day. Asking twice for the same battery does not use the budget up. */
  fleet(except = "") {
    this.limits = this.limits.filter((l) => this.now - l.at < DAY);
    return { size: this.packs.size, limitedToday: new Set(this.limits.map((l) => l.pack).filter((x) => x !== except)).size, frozen: !!this.frozen };
  }
  /** The big red button: no new limits, and every limit that has not started yet is taken back. */
  freeze(on: boolean, why: string) {
    this.frozen = on ? { at: this.now, why } : null;
    this.audit.add(this.now, on ? "fleet.frozen" : "fleet.unfrozen", null, { why });
    let lifted = 0;
    if (on) for (const p of this.packs.values()) { const v = this.view(p); if (v?.on && (v.pauseAt || (v.limpAt && !v.limited) || (v.chargeAt && !v.noCharge))) { this.#act(p, cancel(p.id, "All limits were frozen.")); lifted++; } }
    this.dirty = true;
    return { frozen: on, lifted };
  }
  promise(id: string, amount: number, until: number) {
    const p = this.get(id), v = this.#need(p), checks = promise({ loan: p.loan, amount, until, released: v.released, now: this.now }), ok = checks.every((c) => c.ok);
    this.audit.add(this.now, ok ? "promise.made" : "promise.refused", id, { amount, until, checks });
    this.dirty = true;
    if (!ok) return { ok, checks, text: "", en: "" };
    p.loan.promise = { amount, until, madeAt: this.now }; p.loan.lastPromiseAt = this.now;
    this.#shield(p, "promise", until);
    return { ok, checks, text: promised(p.lang, { amount, until }), en: promised("en", { amount, until }) };
  }
  /** Taking consent back works the same way as giving it, and takes effect at once. */
  consent(id: string, item: "limits" | "location" | "voice", on: boolean) {
    const p = this.get(id), v = this.view(p);
    if (item === "limits") { p.loan.consentAt = on ? this.now : null; if (v) this.#shield(p, "consent", on ? 0 : FOREVER); }
    else p.consents[item] = on;
    const entry = { at: this.now, item, on, notice: noticeHash(p.lang) };
    p.consentLog.push(entry); this.audit.add(this.now, on ? "consent.given" : "consent.withdrawn", id, entry);
    this.dirty = true;
    return this.privacy(id);
  }
  privacy(id: string) {
    const p = this.get(id);
    return { version: NOTICE_VERSION, hash: noticeHash(p.lang), notice: dataNotice(p.lang), noticeEn: dataNotice("en"), given: { limits: p.loan.consentAt !== null, ...p.consents }, log: p.consentLog };
  }
  // ---- simple phones, hired drivers and lost phones -------------------------------------------------------------
  /** One text message in, one short answer out. Paying is done by the caller, which owns the payment records. */
  sms(id: string, c: ReturnType<typeof readSms>) {
    const p = this.get(id), v = this.#need(p), l = p.lang, both = (f: (x: Lang) => string) => ({ text: f(l), en: f("en") });
    switch (c.do) {
      case "balance": return both((x) => SMS.balance(x, { on: v.on, owed: !v.released && v.creditUntil < this.now ? due(p.loan, v.creditUntil, this.now) : 0, until: v.creditUntil, limitAt: v.on ? v.pauseAt || v.chargeAt || (v.limited ? 0 : v.limpAt) : 0, released: v.released }));
      case "code": return both((x) => SMS.codes(x, this.openCodes(id)));
      case "who": return both((x) => SMS.who(x, p.visit && p.visit.until > this.now ? p.visit : null));
      case "sent": { if (!c.ref || !c.rupees) return both((x) => SMS.sentHow(x)); const x = this.claimPaid(id, c.ref, c.rupees * 100); return both((y) => claimed(y, x)); }
      case "stolen": { const x = this.reportStolen(id, "By text message"); return both((y) => SMS.stolen(y, x.no)); }
      case "wrong": case "broken": case "ill": { const a = this.appeal(id, ({ wrong: "other", broken: "fault", ill: "ill" } as const)[c.do], "By text message", c.n && c.n <= 31 ? c.n : null); return both((x) => (a.protects ? SMS.asked(x) : SMS.noted(x))); }
      case "later": { const ok = !!c.date && !!c.rupees && this.promise(id, c.rupees * 100, Date.parse(`${c.date}T20:00:00+05:30`) / 1000).ok; return both((x) => SMS.later(x, ok)); }
      case "unlock": { const r = this.emergency(id); return both((x) => SMS.unlock(x, r.accepted)); }
      default: return both((x) => SMS.help(x));
    }
  }
  /** What a hired driver may see: can I drive, until when, and what to do. Not the owner's debt. */
  hiredJson(id: string) {
    const p = this.get(id), v = this.#need(p), next = [v.pauseAt, v.limpAt, v.chargeAt].filter((t) => t > this.now);
    return { now: this.now, pack: id, machine: p.machine, title: p.custom?.title ?? null, on: v.on, limited: v.limited, noCharge: v.noCharge, moving: p.speed > 0 && v.on, protected: v.protectedUntil > this.now || v.released, safeUntil: v.released || v.protectedUntil > this.now ? null : next.length ? Math.min(...next) : null, waiting: !!v.pauseAt && v.pauseAt <= this.now && v.on, dayRent: p.loan.dailyRent, emergency: v.emergencyNext <= this.now && p.machine !== "care" };
  }
  /** The phone was lost or sold. Old links stop, the battery ends the open login, and passes made for the old phone no longer fit. */
  newPhone(id: string) {
    const p = this.get(id); if (!p.agent) throw new RoomError(409, "This battery has no login.");
    p.linkGen = (p.linkGen ?? 0) + 1; p.agent.endLogin(); this.audit.add(this.now, "phone.replaced", id, { link: p.linkGen });
    const slot = ROLES.indexOf("service"), next = p.generations[slot]! + 1, r = this.#act(p, rotate(id, slot, this.vault.issuerPublic(this.id, "service", next)));
    if (r.ok && (r.delivery === RESULTS[0] || p.pending.some((t) => t.action === "ROTATE_KEY"))) { p.generations[slot] = next; p.counters[slot] = 0; }
    this.dirty = true; return { gen: p.linkGen, battery: r.ok ? r.delivery : "not changed" };
  }
  crewLink(who: "technician" | "collector") { return `${who}${this.crew.gen ? `/${this.crew.gen}` : ""}`; }
  /** Written down once for each person and link. The link itself never goes into the log. */
  linkGiven(to: "technician" | "collector" | "driver" | "hired", pack: string) {
    const person = who(this.id), crew = to === "technician" || to === "collector", what = `${person}:${to}${crew ? "" : `:${pack}`}`; if (!person || this.crew.taken.includes(what)) return;
    this.crew.taken.push(what); this.audit.add(this.now, "link.given", crew ? null : pack, { to }); this.dirty = true;
  }
  /** Somebody left. If they ever held a link of the crew, everybody in the crew needs a new one. */
  crewLeft(person: string) {
    const had = this.crew.taken.some((x) => x === `${person}:technician` || x === `${person}:collector`); if (!had) return false;
    this.crew = { gen: this.crew.gen + 1, taken: this.crew.taken.filter((x) => !/:(technician|collector)$/.test(x) && !x.startsWith(`${person}:`)) }; this.audit.add(this.now, "links.renewed", null, {}); this.dirty = true; return true;
  }
  linkFor(id: string, who: "driver" | "hired") { const g = this.get(id).linkGen; return `${who}/${id}${g ? `/${g}` : ""}`; }
  /** Everything held about one driver, in one file. */
  myData(id: string) {
    const p = this.get(id), { agent, pending, remoteView, ...held } = p;
    return { exportedAt: this.now, held, battery: this.view(p), notices: this.notices.filter((n) => n.pack === id), appeals: this.book.appeals.filter((a) => a.pack === id), stuckPayments: this.stuck.filter((x) => x.pack === id), thefts: this.thefts.filter((x) => x.pack === id), log: this.audit.entries(id).filter((e) => e.kind !== "sealed") };
  }
  lift(id: string, why: string) { const p = this.get(id); this.#need(p); return this.#act(p, cancel(id, why)); }
  // ---- appeals: the user objects, the lender answers, and only the guardian decides -----------------------------
  appeal(id: string, reason: Appeal["reason"] = "other", words = "", days: number | null = null) {
    const p = this.get(id), v = this.view(p), { appeal, fresh } = this.guardian.appeal(this.book, id, reason, words, this.now, CANNOT_WORK.has(reason) ? days ?? 3 : null);
    if (!fresh) return appeal;
    if (p.offSince !== null) p.disputedSeconds = Math.max(p.disputedSeconds, this.now - p.offSince);
    p.loan.disputeOpen = appeal.protects;
    this.audit.add(this.now, "appeal.opened", id, { reason, words, days: appeal.days, protects: appeal.protects });
    if (reason === "fault") { p.faultAt = this.now; p.repairedAt = null; }
    if (v && appeal.protects) this.#shield(p, "dispute", FOREVER);
    this.dirty = true;
    return appeal;
  }
  answerAppeal(id: string, words: string) {
    const a = this.book.appeals.find((x) => x.pack === id && !x.ruling);
    if (!a) throw new RoomError(409, "There is no open appeal for this battery.");
    if (a.answer) throw new RoomError(409, "You answered this already. The guardian decides now.");
    a.answer = { at: this.now, words }; this.audit.add(this.now, "appeal.answered", id, { words }); this.dirty = true;
    return a;
  }
  rule(appealId: string, favour: "user" | "lender", why: string, days = 0) {
    const a = this.book.appeals.find((x) => x.id === appealId);
    if (!a) throw new RoomError(404, "No such appeal.");
    if (a.ruling) throw new RoomError(409, "This was decided already.");
    if (favour === "lender" && !a.answer) throw new RoomError(409, "The lender has not answered yet. Without an answer you can only decide for the user.");
    const p = this.get(a.pack), off = CANNOT_WORK.has(a.reason) && favour === "user" ? excuse(a.pack, days, why) : null;
    if (off && !off.ok) throw new RoomError(400, "Grant between 1 and 31 days.");
    if (p.loan.disputeOpen && p.offSince !== null) p.disputedSeconds = Math.max(p.disputedSeconds, this.now - p.offSince);
    a.ruling = { at: this.now, favour, why, ...(off && { days }) }; p.loan.disputeOpen = false;
    this.audit.add(this.now, "appeal.ruled", a.pack, { favour, why, ...(off && { days }) });
    if (off) { this.#act(p, off); p.loan.excused = (p.loan.excused ?? 0) + days; }
    const paidBack = !off && favour === "user" && p.disputedSeconds ? this.#compensate(p, p.disputedSeconds, true) : 0;
    if (paidBack) this.tally.wrong++;
    p.disputedSeconds = 0;
    if (this.view(p)) { if (favour === "user" && !off) this.#shield(p, "ruling", this.now + RULING); this.#shield(p, "dispute", 0); }
    this.dirty = true;
    return { compensation: paidBack };
  }
  /** A flood, a curfew or a payment outage hits everybody in an area at once. Nobody has to ask for it one by one.
   *  Days on which nobody could work do not count. In a payment outage the rent still counts, but no limit can start. */
  protectArea(area: string, why: "flood" | "curfew" | "payments down", days: number) {
    const hit = [...this.packs.values()].filter((p) => (area === "everywhere" || p.area === area) && this.book.machines[p.id] && !this.view(p)?.released);
    if (!hit.length) throw new RoomError(404, "No battery there.");
    this.audit.add(this.now, "area.protected", null, { area, why, days, machines: hit.length });
    let waiting = 0;
    for (const p of hit) {
      this.#shield(p, "area", this.now + days * DAY);
      if (why !== "payments down") { this.#act(p, excuse(p.id, days, `${why} in ${area}`)); p.loan.excused = (p.loan.excused ?? 0) + days; }
      if (p.pending.length) waiting++;
    }
    this.areas = [...this.areas.filter((a) => a.until > this.now), { area, why, until: this.now + days * DAY, machines: hit.length }]; this.dirty = true;
    return { machines: hit.length, waiting };
  }
  /** Turns the desk on or off. While it is on, a person agrees to every limit. The checks stay the same. */
  setDesk(on: boolean) {
    this.book.desk = on; if (!on) { this.book.asks = []; this.book.agreed = {}; }
    this.audit.add(this.now, on ? "desk.opened" : "desk.closed", null, {}); this.dirty = true;
  }
  decideAsk(id: string, yes: boolean, why: string) {
    const a = this.guardian.decide(this.book, id, yes);
    if (!a) throw new RoomError(404, "This request is no longer on the desk.");
    this.audit.add(this.now, yes ? "desk.agreed" : "desk.refused", a.pack, { action: a.action, why }); this.dirty = true;
    if (!yes) return { ok: true, delivery: null, checks: [] };
    // Everything is checked again now, and the notice counts from now, not from when the lender asked.
    const r = this.restrict(a.pack, a.action); delete this.book.agreed[a.pack];
    return r;
  }
  deskJson() {
    const about = (id: string) => {
      const p = this.packs.get(id), v = p && this.view(p); if (!p || !v) return null;
      const broke = p.faultAt ?? null, fixed = p.repairedAt ?? null;
      return { id, broken: broke ? { since: broke, repaired: fixed, days: Math.max(1, Math.min(31, Math.ceil(((fixed ?? this.now) - broke) / DAY))) } : null, stolen: this.thefts.findLast((x) => x.pack === id) ?? null, excused: p.loan.excused ?? 0, machine: p.machine, title: p.custom?.title ?? null, user: p.driver, area: p.area, online: p.online, on: v.on, limited: v.limited, noCharge: v.noCharge, creditUntil: v.creditUntil, pauseAt: v.pauseAt, waits: WAITS[v.waits], profile: profileOf(p), dailyRent: p.loan.dailyRent, plan: p.loan.plan,
        warned: this.notices.filter((n) => n.pack === id && !["heat", "visit", "cash", "bank"].includes(n.what)).slice(-3).map((n) => ({ at: n.at, hours: n.hours, delivered: n.delivered })),
        payments: this.audit.latest(id, "payment.captured", 3).map((e) => ({ at: e.at, amount: (e.data as { amount: number }).amount })) };
    };
    const b = this.book;
    return { room: this.id, now: this.now, areas: this.areas.filter((a) => a.until > this.now), places: Object.keys(AREAS), desk: b.desk, asks: b.asks.map((a) => ({ ...a, machine: about(a.pack) })), appeals: b.appeals.slice(-30).reverse().map((a) => ({ ...a, machine: about(a.pack) })),
      signedToday: new Set(b.signed.filter((x) => this.now - x.at < DAY).map((x) => x.pack)).size, most: fleetCap(Object.keys(b.machines).length), registryKey: this.vault.auditPublic(this.id).toString("hex") };
  }
  clearTamper(id: string, inspected: boolean) {
    const p = this.get(id); this.#need(p);
    const r = this.#act(p, clearTamper(id, inspected));
    if (r.ok) p.removed = false;
    return r;
  }
  // ---- the day a battery is financed ---------------------------------------------------------------------------
  /** Desk staff write down who wants which battery. A list from a spreadsheet goes through here line by line. */
  apply(o: { pack: string; driver: string; area: string; principal: number; dailyRent: number; loan?: string; terms?: string }) {
    if (this.applications.filter((a) => !a.decided).length >= 12) throw new RoomError(409, "This demo holds 12 open applications.");
    if (this.packs.has(o.pack)) throw new RoomError(409, `${o.pack} is financed already. One battery cannot carry two loans.`);
    if (this.applications.some((a) => a.pack === o.pack && !a.decided)) throw new RoomError(409, `${o.pack} already has an open application.`);
    if (!AREAS[o.area]) throw new RoomError(400, "Unknown area.");
    const a: Application = { ...o, id: `F-${sha256(randomUUID()).slice(0, 5).toUpperCase()}`, at: this.now, code: String(1000 + (randomBytes(2).readUInt16BE(0) % 9000)), proved: null, agreed: null, fitted: null, note: "", decided: null, ...(who(this.id) && { by: who(this.id)! }) };
    this.applications.push(a); this.audit.add(this.now, "finance.applied", o.pack, { id: a.id, principal: o.principal, dailyRent: o.dailyRent }); this.dirty = true;
    return a;
  }
  #application(id: string) { const a = this.applications.find((x) => x.id === id); if (!a) throw new RoomError(404, "No such application."); if (a.decided) throw new RoomError(409, "This application was decided already."); return a; }
  /** The technician stands next to the battery and asks it to sign a fresh number. A number on paper cannot do that. */
  proveNew(id: string) {
    const a = this.#application(id), there = STOCK.includes(a.pack); let ok = false;
    if (there) {
      const nonce = randomBytes(32), b = new PackAgent().init({ id: a.pack, ...this.provisioning(a.pack), deviceSeed: this.vault.simulatedDeviceSeed(this.id, a.pack), now: this.now, creditUntil: this.now, grace: 0 });
      try { const name = Buffer.alloc(16); name.write(a.pack, "utf8"); ok = verify(null, Buffer.concat([Buffer.from("MHRWHO"), name, nonce]), createPublicKey({ key: Buffer.concat([DEVICE_SPKI, this.vault.simulatedDevicePublic(this.id, a.pack)]), format: "der", type: "spki" }), b.prove(nonce)); } finally { b.dispose(); }
    }
    this.audit.add(this.now, ok ? "finance.proved" : "finance.no-battery", a.pack, { id }); this.dirty = true;
    if (!ok) throw new RoomError(409, `No battery answered as ${a.pack}. Without a battery there is nothing to finance.`);
    a.proved = this.now; return a;
  }
  /** The driver read the terms on their own phone and tells the code from it. */
  agreeNew(id: string, code: string) {
    const a = this.#application(id); if (code !== a.code) { this.audit.add(this.now, "finance.wrong-code", a.pack, { id }); a.wrong = (a.wrong ?? 0) + 1; if (a.wrong >= 5) { a.wrong = 0; a.code = String(1000 + (randomBytes(2).readUInt16BE(0) % 9000)); } throw new RoomError(409, a.wrong ? "That is not the code on the driver's phone." : "Five wrong codes. A new code went to the driver's phone."); }
    a.agreed = this.now; this.audit.add(this.now, "finance.agreed", a.pack, { id, notice: noticeHash("hi") }); this.dirty = true; return a;
  }
  fitNew(id: string, note: string) { const a = this.#application(id); if (!a.proved) throw new RoomError(409, "First the battery has to prove itself."); a.fitted = this.now; a.note = note; this.audit.add(this.now, "finance.fitted", a.pack, { id, note }); this.dirty = true; return a; }
  /** The second person. Their link is not the desk's link, so one employee alone cannot invent a loan.
   *  book = how a loan from the loan book stands right now. Its machine starts with a clean clock: days that were late before do not count against the driver. */
  decideNew(id: string, ok: boolean, why: string, book?: { principal: number; paid: number; dailyRent: number; paidUntil: number }) {
    const a = this.#application(id), missing = [!a.proved && "the battery's proof", !a.agreed && "the driver's agreement", !a.fitted && "the fitting"].filter(Boolean);
    if (a.by && a.by === who(this.id)) throw new RoomError(403, "You wrote this application down. Somebody else has to decide on it.");
    if (ok && missing.length) throw new RoomError(409, `Still missing: ${missing.join(", ")}.`);
    if (ok && this.packs.has(a.pack)) throw new RoomError(409, `${a.pack} was financed in the meantime.`);
    a.decided = { at: this.now, ok, why }; this.audit.add(this.now, ok ? "finance.approved" : "finance.refused", a.pack, { id, why }); this.dirty = true;
    if (ok) this.#add(a.pack, { driver: a.driver, area: a.area, credit: Math.max(this.now + DAY, book?.paidUntil ?? 0), mode: "park", loan: { plan: book ? "loan" : "rental", principal: book?.principal ?? a.principal, paid: book?.paid ?? 0, dailyRent: book?.dailyRent ?? a.dailyRent, ...(a.loan && { no: a.loan }), consentAt: a.agreed, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0 } });
    return a;
  }
  financeJson(see: "desk" | "field" | "second") {
    // The desk must not see the code: it proves that the driver's own phone was there.
    return { now: this.now, stock: STOCK.filter((s) => !this.packs.has(s)), areas: Object.keys(AREAS), list: this.applications.slice(-30).reverse().map(({ code, ...a }) => a), role: see };
  }

  // ---- cash, and the agent who takes it ------------------------------------------------------------------------
  /** Tells the driver a day before who comes and which code that person must know. */
  planVisit(id: string) {
    const p = this.get(id), day = Math.floor((this.now + DAY + 19800) / DAY) * DAY - 19800; this.#need(p);
    if (p.visit && p.visit.until > this.now) return p.visit;
    p.visit = { agent: AGENT.id, code: String(1000 + (randomBytes(2).readUInt16BE(0) % 9000)), from: day + 8 * HOUR, until: day + 19 * HOUR };
    const n: Notice = { id: randomUUID(), pack: id, at: this.now, hours: 0, what: "visit", for: p.visit.from, lang: p.lang, delivered: p.reachable, text: visiting(p.lang, { ...p.visit, name: AGENT.name }), en: visiting("en", { ...p.visit, name: AGENT.name }) };
    this.notices.push(n); this.audit.add(this.now, "visit.planned", id, { agent: AGENT.id, from: p.visit.from, until: p.visit.until, told: n.delivered }); this.dirty = true;
    return p.visit;
  }
  /** The driver is credited the moment the receipt exists. If the agent keeps the money, that is between the agent and the lender. */
  takeCash(o: { id: string; pack: string; amount: number }) {
    const again = this.cash.find((c) => c.id === o.id); if (again) return { again: true, paper: this.receiptFor(again), days: 0, receipt: "" };
    const p = this.get(o.pack), v = this.#need(p); if (v.released) throw new RoomError(409, "This battery is fully paid. Take no money.");
    const left = p.loan.principal - p.loan.paid; if (o.amount > left) throw new RoomError(409, `Only ₹${left / 100} is left to pay. Take no more than that.`);
    const hour = ((this.now + 19800) % DAY) / HOUR;
    const c: Cash = { id: o.id, no: sha256(`${this.id}/${o.id}`).slice(0, 8).toUpperCase(), pack: o.pack, agent: AGENT.id, amount: o.amount, at: this.now, settledAt: null, planned: !!p.visit && p.visit.from <= this.now && this.now <= p.visit.until, late: hour < 8 || hour >= 19 };
    this.cash.push(c); this.audit.add(this.now, "cash.taken", o.pack, { no: c.no, agent: c.agent, amount: c.amount, plannedVisit: c.planned, outsideHours: c.late });
    const r = this.paid(o.pack, o.amount, "app", `cash:${o.id}`), text = cashTaken(p.lang, { amount: o.amount, no: c.no, agent: c.agent, days: r.days });
    this.notices.push({ id: randomUUID(), pack: o.pack, at: this.now, hours: 0, what: "cash", for: this.now, lang: p.lang, delivered: p.reachable, text, en: cashTaken("en", { amount: o.amount, no: c.no, agent: c.agent, days: r.days }) });
    return { again: false, paper: this.receiptFor(c), days: r.days, receipt: r.receipt };
  }
  // ---- money that is stuck at a bank ----------------------------------------------------------------------------
  /** "It left my account." The user is believed at once, for as long as the bank may take. Twice in 30 days, and not again
   *  after a reference nobody ever found. The bank's answer decides whether it counts, not the lender and not the user. */
  claimPaid(id: string, ref: string, amount: number) {
    const p = this.get(id), v = this.#need(p), known = this.stuck.find((x) => x.ref === ref);
    if (v.released) throw new RoomError(409, "This battery is fully paid.");
    if (known && known.pack === id && known.state !== "returned") return known;
    if (known) { this.audit.add(this.now, "bank.claim-refused", id, { ref, why: known.pack === id ? "returned" : "used for another battery" }); this.dirty = true; throw new RoomError(409, known.pack === id ? "The bank sent this money back to you. Please pay again." : "This reference was already given for another battery. Appeal if that is wrong."); }
    const lately = this.stuck.filter((x) => x.pack === id && this.now - x.at < 30 * DAY), protects = lately.length < 2 && !lately.some((x) => x.state === "silent");
    const x: Stuck = { id: randomUUID(), pack: id, ref, amount, at: this.now, until: this.now + BANK_DAYS * DAY, protects, state: "waiting", endedAt: null };
    this.stuck.push(x); this.audit.add(this.now, "bank.claimed", id, { ref, amount, protects, until: x.until });
    if (protects) this.#shield(p, "payment", x.until);
    this.dirty = true;
    return x;
  }
  /** What the bank or the payment provider said. Money that turns up late still counts. */
  bankAnswer(claim: string, arrived: boolean) {
    const x = this.stuck.find((s) => s.id === claim); if (!x) throw new RoomError(404, "No such payment.");
    if (x.state === "arrived" || x.state === "returned") throw new RoomError(409, "The bank answered this already.");
    this.#bankEnds(x, arrived ? "arrived" : "returned");
    return { state: x.state, days: arrived ? this.paid(x.pack, x.amount, "app", `bank:${x.ref}`).days : 0 };
  }
  #bankEnds(x: Stuck, state: "arrived" | "returned" | "silent") {
    const p = this.get(x.pack); x.state = state; x.endedAt = this.now;
    this.audit.add(this.now, `bank.${state}`, x.pack, { ref: x.ref, amount: x.amount });
    this.#shield(p, "payment", Math.max(0, ...this.stuck.filter((s) => s.pack === x.pack && s.state === "waiting" && s.protects).map((s) => s.until)));
    this.notices.push({ id: randomUUID(), pack: x.pack, at: this.now, hours: 0, what: "bank", for: this.now, lang: p.lang, delivered: p.reachable, text: bankSaid(p.lang, x), en: bankSaid("en", x) });
    this.dirty = true;
  }
  // ---- a stolen machine ----------------------------------------------------------------------------------------
  theft(id: string) { return this.thefts.find((x) => x.pack === id && !x.backAt) ?? null; }
  /** Reporting a theft opens the exact place and warns every station and buyer. It stops nothing and protects from nothing:
   *  a false report must not switch a battery off, and must not be a way around a limit either. */
  reportStolen(id: string, words: string) {
    const p = this.get(id), open = this.theft(id); if (open) return open;
    if (!p.agent) throw new RoomError(409, "This battery cannot be recognised, so a station could not find it.");
    const cid = randomUUID(), x: Theft = { id: cid, no: sha256(`${this.id}/${cid}`).slice(0, 8).toUpperCase(), pack: id, at: this.now, words, fir: null, place: [p.lat, p.lng], placeAt: this.now, seen: [], backAt: null };
    this.thefts.push(x); this.audit.add(this.now, "theft.reported", id, { no: x.no, words }); this.audit.add(this.now, "location.exact", id, { why: "reported stolen by its user" });
    this.#alert("tamper", `${id} was reported stolen in ${p.area}. Case ${x.no}.`, [id]); this.dirty = true;
    return x;
  }
  theftFir(id: string, fir: string) { const x = this.theft(id); if (!x) throw new RoomError(409, "No theft is open for this battery."); x.fir = fir; this.audit.add(this.now, "theft.police-number", id, { no: x.no, fir }); this.dirty = true; return x; }
  /** It is back. The days without it go to the guardian, who decides whether they count. */
  theftBack(id: string) {
    const x = this.theft(id), p = this.get(id); if (!x) throw new RoomError(409, "No theft is open for this battery.");
    const days = Math.max(1, Math.min(31, Math.ceil((this.now - x.at) / DAY)));
    x.backAt = this.now; this.audit.add(this.now, "theft.found", id, { no: x.no, days }); this.dirty = true;
    const busy = this.book.appeals.some((a) => a.pack === id && !a.ruling), ask = !busy && !this.view(p)!.released;
    if (ask) this.appeal(id, "stolen", `Case ${x.no}${x.fir ? `, police number ${x.fir}` : ", no police number"}`, days);
    return { days, asked: ask };
  }
  /** For the police and the insurer. It says how to recognise the battery and where it was seen, and nothing about the debt. */
  theftFile(id: string) {
    const x = this.thefts.findLast((t) => t.pack === id), p = this.get(id); if (!x) throw new RoomError(409, "No theft was reported for this battery.");
    if (!x.backAt && p.online) { x.place = [p.lat, p.lng]; x.placeAt = this.now; this.dirty = true; }
    this.audit.add(this.now, "theft.file", id, { no: x.no });
    return this.#paper({ kind: "theft", no: x.no, pack: id, user: p.driver, area: p.area, at: x.at, words: x.words.slice(0, 200), fir: x.fir, alarm: this.view(p)?.tamperedAt || null, place: x.place.map((n) => n.toFixed(4)).join(", "), placeAt: x.placeAt, seen: x.seen.slice(-5), backAt: x.backAt, issued: this.now });
  }

  registerJson() { return { now: this.now, cases: this.#cases() }; }
  #cases(pack?: string) {
    const mine = <T extends { pack: string }>(l: T[]) => (pack ? l.filter((x) => x.pack === pack) : l);
    return register({ now: this.now, appeals: mine(this.book.appeals), stuck: mine(this.stuck), thefts: mine(this.thefts), machines: pack ? [this.get(pack)] : this.packs.values(), number: (k) => sha256(`${this.id}/${k}`).slice(0, 8).toUpperCase() });
  }
  settleCash(agent: string) {
    const open = this.cash.filter((c) => c.agent === agent && !c.settledAt), sum = open.reduce((n, c) => n + c.amount, 0); if (!open.length) throw new RoomError(409, "This agent holds no cash.");
    for (const c of open) c.settledAt = this.now;
    this.audit.add(this.now, "cash.settled", null, { agent, receipts: open.length, amount: sum }); this.dirty = true;
    return { receipts: open.length, amount: sum };
  }
  collectJson() {
    const list = [...this.packs.values()].filter((p) => p.agent).map((p) => ({ p, v: this.view(p)! })).filter(({ p, v }) => !v.released && v.creditUntil < this.now && p.machine !== "care");
    return { now: this.now, agent: AGENT, held: this.cash.filter((c) => c.agent === AGENT.id && !c.settledAt).reduce((n, c) => n + c.amount, 0),
      list: list.map(({ p, v }) => ({ pack: p.id, machine: p.machine, title: p.custom?.title ?? null, user: p.driver, area: p.area, due: due(p.loan, v.creditUntil, this.now), dailyRent: p.loan.dailyRent, carry: p.loan.carry ?? 0, visit: p.visit && p.visit.until > this.now ? p.visit : null,
        // An agent must not stand at the door of somebody who asked the guardian for help.
        leave: this.guardian.shieldUntil(this.book, p.id) > this.now || !!this.theft(p.id) })), taken: this.cash.filter((c) => c.agent === AGENT.id).slice(-20).reverse().map((c) => ({ no: c.no, pack: c.pack, amount: c.amount, at: c.at, settledAt: c.settledAt, paper: this.receiptFor(c) })) };
  }

  // ---- papers anybody can check ---------------------------------------------------------------------------------
  /** Signed text in a link. It opens on any phone, and the browser there checks the signature. */
  #paper(o: object) { const text = JSON.stringify({ ...o, room: this.id }); return `/paper#d=${Buffer.from(text).toString("base64url")}&s=${this.vault.signPaper(this.id, text).toString("base64url")}`; }
  receiptFor(c: Cash) { return this.#paper({ kind: "receipt", no: c.no, pack: c.pack, amount: c.amount, at: c.at, by: `cash, agent ${c.agent}` }); }
  /** The day the last rupee is paid. The other papers a lender owes are listed, so nobody can forget them. */
  closing(id: string) {
    const p = this.get(id), v = this.#need(p); if (!v.released) throw new RoomError(409, "This is not fully paid yet.");
    return this.#paper({ kind: "paid-up", pack: id, user: p.driver, total: p.loan.principal, at: p.closedAt ?? null, issued: this.now });
  }
  /** What the driver can show to the next lender. It belongs to the driver, who decides whom to give it to. Valid for 30 days. */
  record(id: string) {
    const p = this.get(id); this.#need(p);
    const mine = this.audit.entries(id), pays = mine.filter((e) => e.kind === "payment.captured"), offs = mine.filter((e) => e.kind === "pack.event" && (e.data as { event: string }).event === "power off").length;
    return this.#paper({ kind: "record", pack: id, user: p.driver, issued: this.now, until: this.now + 30 * DAY, paid: p.loan.paid, of: p.loan.principal, payments: pays.length, since: p.loan.consentAt, excused: p.loan.excused ?? 0, brokenPromises: p.loan.promisesBroken, stops: offs, appealsWon: this.book.appeals.filter((a) => a.pack === id && a.ruling?.favour === "user" && !a.ruling.days).length });
  }
  papersGiven(id: string) { const p = this.get(id); if (!p.closedAt) throw new RoomError(409, "This contract is still open."); p.papersAt = this.now; this.audit.add(this.now, "papers.given", id, { daysAfterClosing: Math.floor((this.now - p.closedAt) / DAY) }); this.dirty = true; return { ok: true }; }

  // ---- the technician's phone ----------------------------------------------------------------------------------
  /** Work that needs somebody next to the battery. No debt and no exact place: a technician needs neither. */
  workJson() {
    const jobs: { pack: string; what: "carry" | "removed" | "hot" | "fault" | "sensor" | "log"; machine: Kind; title: string | null; user: string; area: string; on: boolean; tokens: string[] }[] = [];
    for (const p of this.packs.values()) {
      const v = p.agent && this.view(p); if (!v) continue;
      const what = v.tamperedAt ? "removed" : p.pending.length && !p.online ? "carry" : v.hotAt ? "hot" : p.faultAt && !p.repairedAt ? "fault" : !p.sensorsOk ? "sensor" : !p.logOk ? "log" : null;
      if (what) jobs.push({ pack: p.id, what, machine: p.machine, title: p.custom?.title ?? null, user: p.driver, area: p.area, on: v.on, tokens: p.online ? [] : p.pending.map((t) => t.token) });
    }
    return { now: this.now, jobs };
  }
  /** A visit written down on a phone, perhaps without network. The same visit sent twice counts once. */
  visit(o: { id: string; pack: string; inspected: boolean; note: string; at: number }) {
    const p = this.get(o.pack);
    if (this.visits.includes(o.id)) return { ok: true, again: true, cleared: false };
    this.visits.push(o.id); if (this.visits.length > 500) this.visits.shift();
    this.audit.add(this.now, "technician.visit", o.pack, { inspected: o.inspected, note: o.note, writtenAt: o.at });
    if (o.inspected && p.faultAt && !p.repairedAt) { p.repairedAt = this.now; this.audit.add(this.now, "repair.done", o.pack, { reportedAt: p.faultAt, days: Math.ceil((this.now - p.faultAt) / DAY) }); }
    const cleared = o.inspected && !!this.view(p)?.tamperedAt && this.clearTamper(o.pack, true).ok;
    this.dirty = true;
    return { ok: true, again: false, cleared };
  }
  /** Replaces a leaked issuer key on every pack in the fleet. */
  rotateKey(role: "payments" | "lender" | "service") {
    const slot = ROLES.indexOf(role), results: Record<string, string> = {};
    for (const p of this.packs.values()) {
      if (p.kind === "legacy") continue;
      const next = p.generations[slot]! + 1, r = this.#act(p, rotate(p.id, slot, this.vault.issuerPublic(this.id, role, next)));
      if (!r.ok) continue;
      results[p.id] = r.delivery;
      // A battery that is offline gets the new key first and everything sealed with it afterwards, in order. Its count starts again.
      if (r.delivery === RESULTS[0] || p.pending.some((t) => t.action === "ROTATE_KEY")) { p.generations[slot] = next; p.counters[slot] = 0; }
    }
    return results;
  }

  /** Called only after the payment provider's proof was checked. */
  paid(id: string, amount: number, channel: "app" | "code", ref: string) {
    const p = this.get(id), before = this.view(p);
    p.loan.paid = Math.min(p.loan.principal, p.loan.paid + amount);
    this.audit.add(this.now, "payment.captured", id, { amount, channel, ref });
    if (before && (!before.on || before.limited || before.noCharge)) { p.paidWhileOff = this.now; p.paidByCode = channel === "code"; }
    if (p.loan.promise) {
      if (amount >= p.loan.promise.amount) { this.audit.add(this.now, "promise.kept", id, p.loan.promise); p.loan.promise = null; this.#shield(p, "promise", 0); }
      else p.loan.promise = { ...p.loan.promise, amount: p.loan.promise.amount - amount };
    }
    const decisions = payment({ pack: id, loan: p.loan, amount }), released = decisions.some((d) => d.ok && d.action === "RELEASE");
    const credit = decisions.find((d) => d.ok && d.action === "ADD_CREDIT") as Decision | undefined, days = credit ? credit.value / DAY : 0;
    let codes: string[] = [];
    const results = [];
    const bought = days * p.loan.dailyRent; p.loan.carry = released ? 0 : Math.min(p.loan.dailyRent * 31, Math.max(0, (p.loan.carry ?? 0) + amount - bought));
    if (released && !p.closedAt) p.closedAt = this.now;
    for (const d of decisions) {
      if (channel === "code" && d.ok && d.action === "ADD_CREDIT") {
        this.audit.add(this.now, "decision.allowed", id, { action: d.action, checks: d.checks, value: d.value, by: "backup code" });
        codes = Array.from({ length: days }, () => this.vault.shortCode(this.id, id, ++p.codesIssued));
        this.audit.add(this.now, "code.issued", id, { count: codes.length, lastIndex: p.codesIssued });
      } else results.push(this.#act(p, d));
    }
    this.#minute();
    return { days, codes, released, results, receipt: receipt(p.lang, { amount, days, released, left: codes.length ? "code" : this.#waiting(p) ? "phone" : "none", kind: p.machine }), lang: p.lang };
  }
  /** A payment is counted once, however often the provider or the driver's phone tells us about it. */
  hasPayment(ref: string) { return this.audit.paid(ref); }
  /** Paid codes the driver has not used yet, so a closed page does not lose them. */
  openCodes(id: string) {
    const p = this.get(id), used = this.view(p)?.codeIndex ?? 0;
    return Array.from({ length: Math.max(0, p.codesIssued - used) }, (_, i) => this.vault.shortCode(this.id, id, used + i + 1));
  }
  /** Checked before money is taken, so nobody pays for codes the battery would not accept. */
  canIssueCodes(id: string, days: number) {
    const p = this.get(id), v = this.#need(p);
    return backupCode({ issued: p.codesIssued + days - 1, used: v.codeIndex });
  }

  // ---- the guardian's desk, and the two worst days -------------------------------------------------------------
  /** Somebody at this address needs the battery to live. Protected at once; the doctor's note can follow. Once in half a year. */
  medical(id: string) {
    const p = this.get(id), until = this.now + 30 * DAY; this.#need(p);
    if (p.medicalAt !== null && this.now - p.medicalAt < 180 * DAY) throw new RoomError(409, "This was already used in the last 180 days. Call the service desk.");
    p.medicalAt = this.now; this.#shield(p, "medical", until);
    return { until, text: medical(p.lang, until), en: medical("en", until) };
  }
  /** The company is bankrupt, hacked or gone. The guardian tells every battery: no limits any more. */
  companyGone() {
    if (this.gone) throw new RoomError(409, "Already done. The guardian does not take this back.");
    this.gone = true; this.audit.add(this.now, "company.gone", null, {});
    let told = 0, waiting = 0;
    for (const p of this.packs.values()) {
      if (!this.book.machines[p.id]) continue;
      this.#shield(p, "company gone", FOREVER);
      if (p.pending.some((t) => t.action === "PROTECT")) waiting++; else told++;
    }
    this.#minute();
    return { told, waiting };
  }
  /** Drill: a thief owns the lender's whole server, so every lender key, and skips our rules. What can they stop? */
  drill() {
    const machines = [...this.packs.values()].filter((p) => p.agent && p.online), alone: Record<string, number> = {}, refused: Record<string, number> = {}, planned: string[] = [];
    const add = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
    const wasOn = machines.filter((p) => p.agent!.powered);
    this.audit.add(this.now, "drill.started", null, { what: "stolen lender server" });
    for (const p of machines) {
      const steal = () => this.vault.sealAsThief(this.id, p.id, "SCHEDULE_PAUSE", daytime(this.now + profileOf(p).notice + HOUR, profileOf(p)), { counter: ++p.counters[1]!, issued: this.now, expires: this.now + DAY, generation: p.generations[1]! });
      add(alone, RESULTS[p.agent!.receive(steal(), this.now)]!);
      const t = steal(), g = this.guardian.cosign(this.id, this.book, t, this.#status(p), this.now);
      this.audit.add(this.now, g.ok ? "guardian.signed" : "guardian.refused", p.id, { action: "SCHEDULE_PAUSE", drill: true, checks: g.checks });
      if (!g.token) { add(refused, g.checks.find((c: Check) => !c.ok)!.rule); continue; }
      if (p.agent!.receive(g.token, this.now) === 0) { planned.push(p.id); this.limits.push({ pack: p.id, at: this.now }); }
    }
    this.#alert("attack", `Drill: with every lender key stolen, ${planned.length} pause(s) could be planned${planned.length ? `, 48 hours ahead, for drivers who really are late: ${planned.join(", ")}. Freeze takes them back` : ""}.`, planned);
    this.#minute(); this.dirty = true;
    return { machines: machines.length, alone, refused, planned, stoppedNow: wasOn.filter((p) => !p.agent!.powered).length };
  }

  // ---- the radio: one open door for drivers, lenders and strangers ----------------------------------------------
  radio(id: string, o: { token?: Uint8Array; command?: string; device: string }) {
    const p = this.get(id), sent = o.token ?? Buffer.from(o.command ?? ""), was = this.#power(p), moving = p.speed > 0 && was;
    let result: number, what = o.command ?? "sealed token";
    if (p.kind === "remote") throw new RoomError(409, "This battery is a separate device. Reach it over MQTT.");
    if (p.kind === "legacy") {
      // The July 2026 behaviour: anyone in range is obeyed, moving or not.
      result = o.command === "switch_off" || o.command === "switch_on" ? 0 : 1;
      if (o.command === "switch_off") { p.legacyOn = false; if (moving) p.strandedAt = this.now; }
      if (o.command === "switch_on") { p.legacyOn = true; p.strandedAt = null; }
    } else {
      result = p.agent!.receive(sent, this.now);
      // Whatever the answer was, sending the same one again cannot help.
      p.pending = p.pending.filter((t) => t.token !== Buffer.from(sent).toString("base64url"));
    }
    const a: Attempt = { id: randomUUID(), at: this.now, device: o.device, pack: id, area: p.area, result, what };
    this.attempts.push(a);
    if (this.attempts.length > 2000) this.attempts.splice(0, 500);
    this.audit.add(this.now, "radio", id, { device: o.device, what, result: RESULTS[result], moving });
    this.graph.attempt(this.id, a).catch((e) => console.error("graph:", e.message));
    if (result) this.#watch();
    this.#minute();
    this.dirty = true;
    return { accepted: result === 0, result: RESULTS[result]!, on: this.#power(p), wasMoving: moving, kind: p.kind };
  }
  // ---- reading the battery over the radio -----------------------------------------------------------------------
  /** For the driver's own phone, for a week. The phone keeps its key; we sign only the public half. */
  phonePass(id: string, phoneKey: string) {
    const p = this.get(id); this.audit.add(this.now, "phone.pass", id, { phone: phoneKey.slice(0, 12), until: this.now + 7 * DAY }); this.dirty = true;
    return { pass: this.vault.phonePass(this.id, id, Buffer.from(phoneKey, "hex"), this.now + 7 * DAY, p.generations[2]).toString("hex"), battery: p.agent ? p.agent.deviceKey().toString("hex") : null };
  }
  #near(id: string) { const p = this.get(id); if (!p.agent) throw new RoomError(409, "This battery has no Mohar agent."); return p.agent; }
  loginStart(id: string) { return this.#near(id).loginStart(randomBytes(32)).toString("hex"); }
  login(id: string, hello: Uint8Array) { const r = this.#near(id).login(hello, this.now); return { ok: r.result === 0, result: RESULTS[r.result]!, proof: r.proof?.toString("hex") ?? null }; }
  /** What anybody in range gets when they ask for live data: numbers from an ordinary battery, and from ours only what the logged-in phone can decrypt. */
  data(id: string) {
    const p = this.get(id), n = [this.now, Math.round(p.temp * 10), Math.round(p.soc), Math.round(p.speed * 10), this.#power(p) ? 1 : 0, p.charging ? 1 : 0, p.agent?.view().usedMah ?? 0, p.agent?.view().logSeq ?? 0];
    if (p.kind === "legacy") return { open: { temperature: n[1]! / 10, charge: n[2], speed: n[3]! / 10, power: !!n[4] }, sealed: null };
    return { open: null, sealed: this.#near(id).read(n, this.now)?.toString("hex") ?? null };
  }
  #power(p: Pack) { return p.kind === "legacy" ? p.legacyOn : !!this.view(p)?.on; }
  #watch() {
    for (const c of findCampaigns(this.attempts, this.now - 600)) {
      if (c.packs.length < 3) continue;
      const known = this.alerts.findLast((a) => a.kind === "attack" && this.now - a.at < 600 && a.packs.some((x) => c.packs.includes(x)));
      if (known) { known.packs = c.packs; known.text = attackText(c); }
      else this.#alert("attack", attackText(c), c.packs);
    }
  }
  code(id: string, code: string) {
    const p = this.get(id);
    if (!p.agent) throw new RoomError(409, "No keypad on this battery.");
    const r = p.agent.code(/^\d{9}$/.test(code) ? Number(code) : 1_000_000_000, this.now);
    this.#minute(); this.dirty = true;
    return { accepted: r === 0, result: RESULTS[r]! };
  }
  emergency(id: string) {
    const p = this.get(id);
    if (!p.agent) throw new RoomError(409, "No emergency button on this battery.");
    const r = p.agent.emergency(this.now);
    this.#minute(); this.dirty = true;
    return { accepted: r === 0, result: RESULTS[r]! };
  }
  tamper(id: string) {
    const p = this.get(id);
    if (!p.agent) throw new RoomError(409, "This battery cannot sense removal.");
    p.removed = true; p.speed = 0;
    p.agent.tamper(this.now);
    this.#alert("tamper", `${id} was removed from its vehicle in ${p.area}.`, [id]);
    this.#minute(); this.dirty = true;
  }
  /** What anyone can ask a battery: its signed passport, the registry's certificate, and proof that it holds its key.
   *  `copy` answers the way a counterfeit with a copied label would: same number, same certificate, another key. */
  passport(id: string, nonce: Uint8Array, copy = false) {
    const p = this.get(id);
    if (!p.agent) throw new RoomError(409, "This battery cannot prove who it is.");
    const fake = copy ? new PackAgent().init({ id, ...this.provisioning(id), deviceSeed: randomBytes(32), now: this.now, creditUntil: this.now, grace: 0, kind: p.machine, ...(p.custom && { profile: p.custom.profile }) }) : null, a = fake ?? p.agent;
    try {
      const { report, signature } = a.passport(), proof = a.prove(nonce);
      return { room: this.id, pack: id, reportedStolen: !!this.theft(id), ...this.vault.certifyDevice(this.id, id), registryKey: this.vault.auditPublic(this.id).toString("hex"), report: report.toString("hex"), signature: signature.toString("hex"), nonce: Buffer.from(nonce).toString("hex"), proof: proof.toString("hex") };
    } finally { fake?.dispose(); }
  }
  #genuine(id: string, copy: boolean) {
    const nonce = randomBytes(32), x = this.passport(id, nonce, copy), idb = Buffer.alloc(16); idb.write(id, "utf8");
    const key = createPublicKey({ key: Buffer.concat([DEVICE_SPKI, Buffer.from(x.devicePublicKey, "hex")]), format: "der", type: "spki" });
    return verify(null, Buffer.concat([Buffer.from("MHRWHO"), idb, nonce]), key, Buffer.from(x.proof, "hex"));
  }
  async scan(id: string, station: string, copy = false) {
    const p = this.get(id);
    if (!STATIONS.includes(station)) throw new RoomError(400, "Unknown station.");
    if (p.agent && !this.#genuine(id, copy)) {
      this.audit.add(this.now, "station.refused", id, { station, why: "copied label" });
      this.#alert("copy", `A battery at ${station} wears the label of ${id} but cannot sign with its key. It is a copy.`, [id]);
      this.dirty = true;
      return { genuine: false, stolen: false };
    }
    const theft = this.theft(id), stolen = !!theft || !!this.view(p)?.tamperedAt;
    if (theft) theft.seen.push({ at: this.now, station });
    this.audit.add(this.now, "station.scan", id, { station, stolen });
    if (stolen) this.#alert("stolen-seen", `${id}, ${theft ? "reported stolen" : "reported removed"}, was plugged in at ${station}.`, [id]);
    this.dirty = true;
    await this.graph.sighting(this.id, { at: this.now, pack: id, station, stolen });
    return { genuine: true, stolen };
  }

  // ---- a maker's own battery -----------------------------------------------------------------------------------
  /** Builds one simulated machine from a declared profile. The C code decides whether the profile is acceptable. */
  addCustom(c: Custom, late = 3) {
    if ([...this.packs.values()].filter((p) => p.custom).length >= 6) throw new RoomError(409, "This demo fleet already has 6 declared batteries.");
    const fault = profileFault(c.profile);
    if (fault) throw new RoomError(422, FAULTS[fault]!);
    const id = `NEW-${sha256(randomUUID()).slice(0, 6).toUpperCase()}`;
    const p = this.#add(id, { machine: "custom", custom: c, driver: NAMES[(this.packs.size * 7) % NAMES.length]!, area: "Okhla", mode: "drive", credit: this.now - late * DAY, loan: { plan: "rental", principal: 2_00_000_00, paid: 20_000_00, dailyRent: 400_00, consentAt: this.now - 60 * DAY, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0 } });
    this.audit.add(this.now, "machine.declared", id, { title: c.title, profile: c.profile, hash: p.agent!.profile().hash });
    this.#minute(); this.dirty = true;
    return { id };
  }

  // ---- separate devices over MQTT ----------------------------------------------------------------------------
  addRemote(driver: string) {
    if ([...this.packs.values()].filter((p) => p.kind === "remote").length >= 3) throw new RoomError(409, "This room already has 3 separate devices.");
    const id = `EDGE-${sha256(randomUUID()).slice(0, 6).toUpperCase()}`;
    this.#add(id, { kind: "remote", driver, area: "Okhla", online: false, loan: { plan: "rental", principal: 72_000_00, paid: 0, dailyRent: 350_00, consentAt: this.now, disputeOpen: false, promise: null, lastPromiseAt: null, promisesBroken: 0 } });
    this.audit.add(this.now, "device.added", id, { transport: "MQTT" });
    const { keys, secret } = this.provisioning(id);
    this.dirty = true;
    return { id, room: this.id, keys: keys.map((k) => k.toString("hex")), secret: secret.toString("hex"), now: this.now, creditUntil: this.now + DAY, grace: GRACE.rental };
  }
  /** A report whose MAC was already checked by the MQTT link. */
  remoteReport(id: string, v: View, events: PackEvent[], speed: number, proof: Proof | null) {
    const p = this.packs.get(id);
    if (p?.kind !== "remote" || v.clock < (p.remoteView?.clock ?? 0) || v.logSeq < p.logSeq) return;
    // The device makes its own key. The first one it shows is the one it is held to.
    if (proof && this.guardian.enrol(this.book, id, Buffer.from(proof.key, "hex"), PROFILES[KINDS[v.kind] as keyof typeof PROFILES] ?? PROFILES.care, p.loan.plan)) p.proof = proof;
    else if (proof && p.proof) { p.proof = null; this.#alert("copy", `${id} answered with another key than before. It may have been swapped for a copy.`, [id]); }
    // The board noticed by itself that it left its vehicle. A simulated battery warns the lender in tamper().
    if (v.tamperedAt && v.tamperedAt !== p.remoteView?.tamperedAt) this.#alert("tamper", `${id} was removed from its vehicle in ${p.area}.`, [id]);
    p.removed = !!v.tamperedAt; p.remoteView = v; p.remoteSeen = Date.now(); p.speed = v.on ? speed : 0;
    this.#collect(p, v, () => events.filter((e) => e.seq > p.logSeq));
    if (!p.online) this.setOnline(id, true);
    this.dirty = true;
  }

  // ---- reading ----------------------------------------------------------------------------------------------
  packJson(p: Pack) {
    const v = this.view(p), [lat, lng] = AREAS[p.area] ?? [p.lat, p.lng];
    // The lender sees a rough square of about 1 km. The exact place opens only while a removal alarm is on, and that is logged.
    const theft = this.theft(p.id), place = v?.tamperedAt || theft ? "exact" : p.kind === "legacy" || p.consents.location ? "rough" : "area";
    if (v?.tamperedAt && p.exactSeen !== v.tamperedAt) { p.exactSeen = v.tamperedAt; this.audit.add(this.now, "location.exact", p.id, { why: "removal alarm" }); }
    const at = place === "exact" ? [p.lat, p.lng] : place === "rough" ? [Math.round(p.lat * 100) / 100, Math.round(p.lng * 100) / 100] : [lat, lng];
    return {
      id: p.id, kind: p.kind, machine: p.machine, custom: p.custom, profile: profileOf(p), waits: v ? WAITS[v.waits] : "", protectedFor: Object.entries(this.book.shields[p.id] ?? {}).filter(([, t]) => t > this.now).map(([w]) => (w === "dispute" ? "appeal" : w)), driver: p.driver, lang: p.lang, area: p.area, place, lat: at[0], lng: at[1], soc: Math.round(p.soc), temp: Math.round(p.temp), charging: p.charging, overheat: p.overheat, compensation: p.compensation, consents: p.consents, speed: this.#power(p) ? Math.round(p.speed) : 0, mode: p.mode,
      online: p.online, reachable: p.reachable, sensorsOk: p.sensorsOk, on: this.#power(p), strandedAt: p.strandedAt, removed: p.removed, appeal: this.book.appeals.findLast((a) => a.pack === p.id) ?? null, visit: p.visit && p.visit.until > this.now ? p.visit : null, closedAt: p.closedAt ?? null, papersAt: p.papersAt ?? null, asked: this.book.asks.some((a) => a.pack === p.id), stuck: this.stuck.findLast((x) => x.pack === p.id) ?? null, theft, waiting: this.#cases(p.id).filter((c) => !c.closed), loan: p.loan, pending: p.pending,
      due: v && !v.released && v.creditUntil < this.now ? due(p.loan, v.creditUntil, this.now) : 0, logOk: p.logOk, agent: v, keyGenerations: p.generations,
    };
  }
  publicJson() {
    return { room: this.id, now: this.now, registryKey: this.vault.auditPublic(this.id).toString("hex"), packs: [...this.packs.values()].filter((p) => p.kind !== "remote").map((p) => ({ id: p.id, kind: p.kind, machine: p.machine, title: p.custom?.title ?? null, area: p.area, on: this.#power(p), moving: p.speed > 0 && this.#power(p) })) };
  }
  stateJson() {
    return {
      room: this.id, now: this.now, speed: this.speed, packs: [...this.packs.values()].map((p) => this.packJson(p)),
      attempts: this.attempts.slice(-60).reverse().map((a) => ({ ...a, resultText: RESULTS[a.result] })), alerts: this.alerts.slice(-20).reverse(), notices: this.notices.slice(-30).reverse(),
      restores: this.restores.slice(-20), audit: { entries: this.audit.rows.length, head: this.audit.head }, stations: STATIONS,
      numbers: this.#numbers(), cash: { held: this.cash.filter((c) => !c.settledAt).reduce((n, c) => n + c.amount, 0), agent: AGENT, receipts: this.cash.slice(-12).reverse() }, bank: this.stuck.slice(-12).reverse(),
      brake: { ...this.fleet(), most: fleetCap(this.packs.size), why: this.frozen?.why ?? null }, rollout: this.rollout,
      guardian: { key: this.guardian.publicKey(this.id).toString("hex"), signedToday: new Set(this.book.signed.filter((x) => this.now - x.at < DAY).map((x) => x.pack)).size, most: fleetCap(Object.keys(this.book.machines).length), protecting: [...this.packs.keys()].filter((id) => this.guardian.shieldUntil(this.book, id) > this.now).length, companyGone: this.gone, desk: this.book.desk, waiting: this.book.asks.length, appeals: this.book.appeals.filter((a) => !a.ruling).length },
    };
  }
  /** The few numbers a lender should be judged by. restore = the middle value of the last 200 waits between a payment and power. */
  #numbers() {
    const late = [...this.packs.values()].filter((p) => { const v = this.view(p); return v && !v.released && this.now - v.creditUntil >= 2 * DAY; }).length;
    const waits = this.restores.slice(-200).map((r) => r.seconds).sort((a, b) => a - b);
    return { late, ...this.tally, restore: waits.length ? waits[Math.floor(waits.length / 2)]! : null };
  }
  explain(id: string, lang?: Lang) {
    const p = this.get(id);
    const say = (l: Lang) => status(l, { facts: this.#need(p), loan: p.loan, now: this.now, waiting: this.#waiting(p), kind: p.machine }) + (p.loan.promise ? ` ${promised(l, p.loan.promise)}` : "");
    return { lang: lang ?? p.lang, text: say(lang ?? p.lang), en: say("en") };
  }
  evidence(id: string) {
    // The battery signs its newest event, so the log must hold that event too, even if it happened a second ago.
    const q = this.get(id); if (q.agent) { this.#collect(q, q.agent.brief(), (from, last) => q.agent!.eventsAfter(from, last)); this.dirty = true; }
    const p = this.get(id), v = this.view(p), a = p.agent?.attest(), facts = { loan: p.loan, state: v };
    const report = a ? { report: a.report.toString("hex"), signature: a.signature.toString("hex"), ...this.vault.certifyDevice(this.id, id) } : p.proof ? { report: p.proof.attest[0], signature: p.proof.attest[1], ...this.vault.certifyDevice(this.id, id, p.proof.key) } : null;
    // Entries about other batteries are other people's business. They go in as digests, which keep the chain checkable.
    const mine = (entry: string) => { const e = JSON.parse(entry); return !e.kind.startsWith("staff.") && (e.pack === id || (e.pack === null && (!e.data.packs || e.data.packs.includes(id)))); }; // the names of a lender's staff are not for the driver, so these show as digests
    return {
      what: "Everything Mohar recorded for one battery, with what you need to check it yourself. Entries about other machines are digests only. Run: node scripts/verify-evidence.mjs <this file>",
      simulated: "Vehicle, radio and machine hardware are simulated.", room: this.id, pack: id, exportedAt: this.now,
      ...facts, issuerKeys: ROLES.map((r, i) => ({ role: r, generation: p.generations[i], publicKey: this.vault.issuerPublic(this.id, r, p.generations[i]).toString("hex") })),
      packReport: report,
      audit: { head: this.audit.head, entriesAboutThisMachine: this.audit.about(id), signature: this.vault.signAudit(this.id, this.audit.head, id, this.audit.about(id), sha256(JSON.stringify(facts))).toString("hex"), publicKey: this.vault.auditPublic(this.id).toString("hex"), rows: this.audit.rows.map((r) => (mine(r.entry) ? { entry: r.entry } : { digest: sha256(r.entry) })) },
    };
  }

  // ---- saving -----------------------------------------------------------------------------------------------
  /** Saves run one after the other. Two servers can hold the same fleet for a moment during a deployment; the later one loses and says so. */
  save(db: Store) { return (this.#saving = this.#saving.catch(() => {}).then(() => this.#write(db))); }
  async #write(db: Store) {
    if (!this.dirty) return;
    this.dirty = false;
    const kept = Object.fromEntries(KEPT.map((k) => [k, this[k]]));
    const snap = JSON.stringify({ layout: LAYOUT, ...kept, attempts: this.attempts.slice(-500), packs: [...this.packs.values()].map(({ agent, ...d }) => ({ ...d, flash: agent?.save() ?? null })) });
    try {
      const mine = this.#version ? await db.query(`UPDATE rooms SET version = version + 1 WHERE id = $1 AND version = $2 RETURNING version`, [this.id, this.#version]) : await db.query(`INSERT INTO rooms (id, snapshot, version) VALUES ($1, $2, 1) ON CONFLICT (id) DO NOTHING RETURNING version`, [this.id, snap]);
      if (!mine[0]) { this.stale = true; throw new RoomError(409, "This fleet was changed on another server. Please try again."); }
      this.#version = mine[0].version;
      await this.audit.flush(db, this.id);
      await db.query(`UPDATE rooms SET snapshot = $2, updated_at = now() WHERE id = $1`, [this.id, snap]);
    } catch (e) { this.dirty = true; throw e; }
  }
  static async load(db: Store, id: string, trust: Trust) {
    const row = (await db.query(`SELECT snapshot, version FROM rooms WHERE id = $1`, [id]))[0];
    if (!row) return null;
    const s = JSON.parse(row.snapshot), r = new Room(id, trust, s.now);
    if (s.layout !== LAYOUT) return null; // saved by an older version with another battery layout
    // A field that an older save does not have keeps its fresh value.
    Object.assign(r, Object.fromEntries(KEPT.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])), { book: { ...newBook(), ...s.book }, dirty: false });
    r.#version = row.version || (await db.query(`UPDATE rooms SET version = 1 WHERE id = $1 AND version = 0 RETURNING version`, [id]))[0]?.version || 1;
    for (const n of r.notices) { const k = `${n.pack}/${n.what}/${n.for}`; r.#told.set(k, [...(r.#told.get(k) ?? []), n.hours]); }
    for (const { flash, ...d } of s.packs) r.packs.set(d.id, { ...d, agent: flash ? new PackAgent().load(flash) : null });
    r.audit = await AuditLog.load(db, id);
    return r;
  }
  dispose() { for (const p of this.packs.values()) p.agent?.dispose(); this.packs.clear(); }
}
const profileOf = (p: PackData): Profile => p.custom?.profile ?? PROFILES[p.machine as keyof typeof PROFILES];
const attackText = (c: Campaign) => `${c.devices.length} unknown device(s) tried ${c.packs.length} batteries in ${c.areas.join(" and ")} within ${Math.max(1, Math.ceil((c.to - c.from) / 60))} min. All refused by sealed batteries.`;
export class RoomError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }
