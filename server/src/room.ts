// One demo room: a small fleet, its own clock, its own keys and its own audit log.
// Vehicles and radio are simulated. Seals, rules, the battery agent and the logs are the real thing.
import { randomUUID } from "node:crypto";
import { chain, EVENTS, PackAgent, RESULTS, ZERO_HEAD, type PackEvent, type View } from "./agent.ts";
import { backupCode, cancel, clearTamper, DAY, GRACE, HOUR, payment, restrict, rotate, warningsDue, type Decision, type Loan, type Refusal, type Role } from "./policy.ts";
import { findCampaigns, type Attempt, type Campaign, type Graph } from "./graph.ts";
import { AuditLog, sha256, type Store } from "./store.ts";
import { due, receipt, status, warning, type Lang } from "./words.ts";
import type { Vault } from "./vault.ts";

const STEP = 5, ROLES: Role[] = ["payments", "lender", "service", "root"];
export const AREAS: Record<string, [number, number]> = {
  "Laxmi Nagar": [28.6304, 77.2773], "Karol Bagh": [28.6514, 77.1907], "Chandni Chowk": [28.6506, 77.2303],
  "Dwarka": [28.5921, 77.046], "Rohini": [28.7495, 77.0565], "Okhla": [28.5355, 77.2756],
};
export const STATIONS = ["Akshardham swap point", "Pusa Road swap point", "Red Fort charger", "Okhla swap point"];
const NAMES = ["Ramesh", "Sunita", "Imran", "Gurpreet", "Lakshmi", "Bablu", "Farida", "Mukesh", "Anil", "Kavita", "Salim", "Deepak", "Rekha", "Harish", "Naseem", "Pooja", "Vikram", "Shanti", "Yusuf", "Meena", "Rajesh", "Tara", "Om", "Jyoti"];

type Mode = "auto" | "drive" | "park";
type Pending = { token: string; action: string; at: number };
type PackData = {
  id: string; kind: "mohar" | "legacy" | "remote"; driver: string; lang: Lang; area: string; lat: number; lng: number; heading: number;
  mode: Mode; speed: number; leg: number; online: boolean; reachable: boolean; sensorsOk: boolean; removed: boolean; loan: Loan;
  counters: number[]; generations: number[]; codesIssued: number; pending: Pending[]; logHead: string; logSeq: number; logOk: boolean;
  legacyOn: boolean; strandedAt: number | null; paidWhileOff: number | null; remoteView: View | null; remoteSeen: number;
};
export type Notice = { id: string; pack: string; at: number; hours: number; what: "pause" | "limp" | "credit"; for: number; text: string; lang: Lang; delivered: boolean };
export type Alert = { id: string; at: number; kind: "attack" | "tamper" | "stolen-seen" | "undelivered" | "log"; text: string; packs: string[] };
type Pack = PackData & { agent: PackAgent | null };
export type Link = { send(room: string, pack: string, token: Buffer): boolean };

export class Room {
  now: number; speed = 1; seed: number; touched = Date.now(); dirty = true;
  packs = new Map<string, Pack>();
  attempts: Attempt[] = []; notices: Notice[] = []; alerts: Alert[] = []; restores: { pack: string; seconds: number }[] = [];
  audit = new AuditLog();
  #lastMinute = 0;
  readonly id: string; readonly vault: Vault; readonly graph: Graph; link: Link | null = null;

  constructor(id: string, vault: Vault, graph: Graph, now = Math.floor(Date.now() / 1000)) {
    this.id = id; this.vault = vault; this.graph = graph; this.now = now;
    this.seed = Number.parseInt(sha256(id).slice(0, 7), 16) + 1;
  }
  static create(id: string, vault: Vault, graph: Graph, now?: number) {
    const r = new Room(id, vault, graph, now), t = r.now, areas = Object.keys(AREAS);
    r.audit.add(t, "room.created", null, { simulated: ["vehicles", "Bluetooth", "battery hardware"], issuers: r.issuerKeys() });
    for (let i = 0; i < 24; i++) {
      const loan = i % 3 === 2;
      const o: Partial<PackData> & { credit?: number } = { credit: t + (1 + (i % 5)) * DAY };
      if (i === 0) o.credit = t - 2 * DAY - HOUR;                              // Ramesh: two days late
      if (i === 1) Object.assign(o, { online: false, credit: t - 8 * DAY });   // Sunita: no network, already stopped
      if (i === 2) o.credit = t - 34 * DAY;                                    // Imran: loan, 34 days late
      if (i === 5) Object.assign(o, { paidOff: true });
      if (i === 6 || i === 7) o.kind = "legacy";
      r.#add(`DL-ER-${String(412 + i * 3).padStart(4, "0")}`, {
        driver: NAMES[i]!, lang: i % 4 === 3 ? "en" : "hi", area: areas[Math.floor(i / 4)]!, ...o,
        loan: { plan: loan ? "loan" : "rental", principal: 72_000_00, paid: i === 5 ? 71_650_00 : (10 + i) * 1000_00, dailyRent: 350_00, consentAt: i === 9 ? null : t - 90 * DAY, disputeOpen: false },
      });
    }
    r.packs.get("DL-ER-0412")!.mode = "drive";
    r.packs.get("DL-ER-0415")!.mode = "park";
    return r;
  }
  #add(id: string, o: Partial<PackData> & { loan: Loan; driver: string; area: string; credit?: number }) {
    const [lat, lng] = AREAS[o.area] ?? [28.61, 77.21], { credit = this.now + DAY, ...rest } = o;
    const p: Pack = {
      id, kind: "mohar", lang: "hi", lat: lat + (this.#rnd() - 0.5) / 60, lng: lng + (this.#rnd() - 0.5) / 60, heading: this.#rnd() * 6.28,
      mode: "auto", speed: 0, leg: 0, online: true, reachable: true, sensorsOk: true, removed: false, counters: [0, 0, 0, 0], generations: [0, 0, 0, 0],
      codesIssued: 0, pending: [], logHead: ZERO_HEAD, logSeq: 0, logOk: true, legacyOn: true, strandedAt: null, paidWhileOff: null, remoteView: null, remoteSeen: 0,
      ...rest, agent: null,
    };
    if (p.kind === "mohar") p.agent = new PackAgent().init({ id, ...this.provisioning(id), deviceSeed: this.vault.simulatedDeviceSeed(this.id, id), now: this.now, creditUntil: credit, grace: GRACE[p.loan.plan] });
    this.packs.set(id, p);
    return p;
  }
  provisioning(pack: string) { return { keys: ROLES.map((r) => this.vault.issuerPublic(this.id, r)), secret: this.vault.packSecret(this.id, pack) }; }
  issuerKeys() { return Object.fromEntries(ROLES.map((r) => [r, this.vault.issuerPublic(this.id, r).toString("hex")])); }
  #rnd() { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }

  get(id: string) { const p = this.packs.get(id); if (!p) throw new RoomError(404, "No such battery."); return p; }
  view(p: Pack): View | null { return p.agent ? p.agent.view() : p.remoteView; }
  #need(p: Pack) { const v = this.view(p); if (!v) throw new RoomError(409, p.kind === "legacy" ? "This battery has no Mohar agent." : "This battery has not reported yet."); return v; }

  // ---- time -------------------------------------------------------------------------------------------------
  advance(seconds: number) {
    const end = this.now + Math.min(seconds, 14 * DAY);
    while (this.now + STEP <= end) {
      this.now += STEP;
      for (const p of this.packs.values()) if (p.kind !== "remote") this.#move(p);
      if (this.now - this.#lastMinute >= 60) { this.#lastMinute = this.now; this.#minute(); }
    }
    this.#minute();
    this.dirty = true;
  }
  #move(p: Pack) {
    const on = p.agent ? p.agent.powered : p.legacyOn;
    if (p.mode === "auto" && this.now >= p.leg) {
      const night = ((this.now + 19800) % DAY) / HOUR;
      const rest = p.speed > 0 || night < 6 || night > 22;
      p.leg = this.now + (rest ? 60 + this.#rnd() * 420 : 180 + this.#rnd() * 900);
      p.speed = rest ? 0 : 9 + this.#rnd() * 14;
    }
    if (p.mode === "park" || p.removed) p.speed = 0;
    if (p.mode === "drive") p.speed = p.speed || 18;
    const real = on ? p.speed : 0;
    if (real > 0) {
      p.heading += (this.#rnd() - 0.5) * 0.6;
      const home = AREAS[p.area] ?? [p.lat, p.lng];
      if (Math.hypot(p.lat - home[0], p.lng - home[1]) > 0.012) p.heading = Math.atan2(home[1] - p.lng, home[0] - p.lat);
      const d = (real / 3.6) * STEP / 111_000;
      p.lat += Math.cos(p.heading) * d; p.lng += Math.sin(p.heading) * d;
    }
    p.agent?.tick(real, real > 0 ? 9000 : 200, p.sensorsOk, this.now);
  }
  #minute() {
    for (const p of this.packs.values()) {
      if (p.agent) this.#collect(p, p.agent.view(), (from, last) => p.agent!.eventsAfter(from, last));
      const v = this.view(p);
      if (!v || p.kind === "legacy") continue;
      if (p.paidWhileOff !== null && v.on && !v.limited) { this.restores.push({ pack: p.id, seconds: this.now - p.paidWhileOff }); p.paidWhileOff = null; }
      this.#warn(p, v);
    }
  }
  /** Pulls new events off the pack and checks them against its keyed log head. */
  #collect(p: Pack, v: View, read: (from: number, last: number) => PackEvent[]) {
    if (v.logSeq === p.logSeq) return;
    const events = read(p.logSeq, v.logSeq), whole = events[0]?.seq === p.logSeq + 1 && events.at(-1)?.seq === v.logSeq;
    const ok = whole && chain(p.logHead, events, this.vault.packSecret(this.id, p.id)) === v.logHead;
    for (const e of events) this.audit.add(e.at, "pack.event", p.id, { seq: e.seq, event: EVENTS[e.kind], detail: e.detail, result: RESULTS[e.result] });
    if (!ok) {
      p.logOk = false;
      this.audit.add(this.now, "pack.log-gap", p.id, { expectedFrom: p.logSeq + 1, received: events.map((e) => e.seq) });
      this.#alert("log", `${p.id}: the battery's log does not add up. Some events are missing or were changed.`, [p.id]);
    }
    p.logHead = v.logHead; p.logSeq = v.logSeq;
  }
  #warn(p: Pack, v: View) {
    if (v.released) return;
    const limits: [Notice["what"], number][] = [["pause", v.pauseAt], ["limp", v.limpAt], ["credit", v.pauseAt ? 0 : v.creditUntil + GRACE[p.loan.plan]]];
    for (const [what, at] of limits) {
      if (!at) continue;
      const sent = this.notices.filter((n) => n.pack === p.id && n.for === at && n.what === what).map((n) => n.hours);
      // After a long gap only the most urgent warning is worth sending.
      const hours = warningsDue(at, this.now, sent).at(-1);
      if (hours === undefined) continue;
      const n: Notice = {
        id: randomUUID(), pack: p.id, at: this.now, hours, what, for: at, lang: p.lang, delivered: p.reachable,
        text: warning(p.lang, { name: p.driver, hours, what, due: due(p.loan, v.creditUntil, this.now), daily: p.loan.dailyRent }),
      };
      this.notices.push(n);
      this.audit.add(this.now, "notice", p.id, { hours, what, takesEffect: at, delivered: n.delivered, text: n.text });
      if (!n.delivered && what !== "credit") {
        this.#alert("undelivered", `${p.id}: the driver could not be reached, so the limit was lifted.`, [p.id]);
        this.#act(p, cancel(p.id, "A warning could not be delivered."));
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
    const slot = ROLES.indexOf(d.role);
    const token = this.vault.seal(this.id, d, { counter: ++p.counters[slot]!, issued: this.now, expires: this.now + 7 * DAY, generation: p.generations[slot]! });
    this.audit.add(this.now, "sealed", p.id, { action: d.action, role: d.role, counter: p.counters[slot], token: token.toString("base64url") });
    return { ok: true as const, action: d.action, checks: d.checks, value: d.value, delivery: this.#deliver(p, { token: token.toString("base64url"), action: d.action, at: this.now }) };
  }
  #deliver(p: Pack, t: Pending): string {
    if (p.kind === "remote") {
      if (p.online && this.link?.send(this.id, p.id, Buffer.from(t.token, "base64url"))) return "sent over MQTT";
    } else if (p.online) return RESULTS[p.agent!.receive(Buffer.from(t.token, "base64url"), this.now)]!;
    p.pending.push(t);
    return "waiting: battery offline";
  }
  setOnline(id: string, online: boolean) {
    const p = this.get(id);
    p.online = online;
    if (!online) return;
    for (const t of p.pending.splice(0)) {
      const r = this.#deliver(p, t);
      // A pause that sat in the queue has lost its notice period. The battery refuses it, so ask the rules again.
      if (r === RESULTS[7] && (t.action === "SCHEDULE_PAUSE" || t.action === "LIMP")) this.restrict(id, t.action);
    }
    this.#minute();
  }
  restrict(id: string, action: "SCHEDULE_PAUSE" | "LIMP") {
    const p = this.get(id);
    return this.#act(p, restrict({ pack: id, action, facts: this.#need(p), loan: p.loan, now: this.now }));
  }
  lift(id: string, why: string) { const p = this.get(id); this.#need(p); return this.#act(p, cancel(id, why)); }
  dispute(id: string, open: boolean, by: string) {
    const p = this.get(id), v = this.view(p);
    p.loan.disputeOpen = open;
    this.audit.add(this.now, open ? "dispute.opened" : "dispute.closed", id, { by });
    if (open && v && (v.pauseAt || v.limpAt)) this.#act(p, cancel(id, "The driver raised a dispute."));
    this.dirty = true;
  }
  clearTamper(id: string, inspected: boolean) {
    const p = this.get(id); this.#need(p);
    const r = this.#act(p, clearTamper(id, inspected));
    if (r.ok) p.removed = false;
    return r;
  }
  /** Replaces a leaked issuer key on every pack in the fleet. */
  rotateKey(role: Exclude<Role, "root">) {
    const slot = ROLES.indexOf(role), results: Record<string, string> = {};
    for (const p of this.packs.values()) {
      if (p.kind === "legacy") continue;
      const next = p.generations[slot]! + 1, r = this.#act(p, rotate(p.id, slot, this.vault.issuerPublic(this.id, role, next)));
      if (r.ok) { p.generations[slot] = next; results[p.id] = r.delivery; }
    }
    return results;
  }

  /** Called only after the payment provider's proof was checked. */
  paid(id: string, amount: number, channel: "app" | "code", ref: string) {
    const p = this.get(id), before = this.#need(p);
    p.loan.paid = Math.min(p.loan.principal, p.loan.paid + amount);
    this.audit.add(this.now, "payment.captured", id, { amount, channel, ref });
    if (!before.on || before.limited) p.paidWhileOff = this.now;
    const decisions = payment({ pack: id, loan: p.loan, amount }), released = decisions.some((d) => d.ok && d.action === "RELEASE");
    const days = decisions[0]!.ok ? (decisions[0] as Decision).value / DAY : 0;
    let codes: string[] = [];
    const results = [];
    for (const d of decisions) {
      if (channel === "code" && d.ok && d.action === "ADD_CREDIT") {
        this.audit.add(this.now, "decision.allowed", id, { action: d.action, checks: d.checks, value: d.value, by: "backup code" });
        codes = Array.from({ length: days }, () => this.vault.shortCode(this.id, id, ++p.codesIssued));
        this.audit.add(this.now, "code.issued", id, { count: codes.length, lastIndex: p.codesIssued });
      } else results.push(this.#act(p, d));
    }
    this.#minute();
    return { days, codes, released, results, receipt: receipt(p.lang, { amount, days, released }), lang: p.lang };
  }
  /** Checked before money is taken, so nobody pays for codes the battery would not accept. */
  canIssueCodes(id: string, days: number) {
    const p = this.get(id), v = this.#need(p);
    return backupCode({ issued: p.codesIssued + days - 1, used: v.codeIndex });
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
      if (!result) p.pending = p.pending.filter((t) => t.token !== Buffer.from(sent).toString("base64url"));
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
  async scan(id: string, station: string) {
    const p = this.get(id);
    if (!STATIONS.includes(station)) throw new RoomError(400, "Unknown station.");
    const stolen = !!this.view(p)?.tamperedAt;
    this.audit.add(this.now, "station.scan", id, { station, stolen });
    if (stolen) this.#alert("stolen-seen", `${id}, reported removed, was plugged in at ${station}.`, [id]);
    this.dirty = true;
    await this.graph.sighting(this.id, { at: this.now, pack: id, station, stolen });
    return { stolen };
  }

  // ---- separate devices over MQTT ----------------------------------------------------------------------------
  addRemote(driver: string) {
    if ([...this.packs.values()].filter((p) => p.kind === "remote").length >= 3) throw new RoomError(409, "This room already has 3 separate devices.");
    const id = `EDGE-${sha256(randomUUID()).slice(0, 6).toUpperCase()}`;
    this.#add(id, { kind: "remote", driver, area: "Okhla", online: false, loan: { plan: "rental", principal: 72_000_00, paid: 0, dailyRent: 350_00, consentAt: this.now, disputeOpen: false } });
    this.audit.add(this.now, "device.added", id, { transport: "MQTT" });
    const { keys, secret } = this.provisioning(id);
    this.dirty = true;
    return { id, room: this.id, keys: keys.map((k) => k.toString("hex")), secret: secret.toString("hex"), now: this.now, creditUntil: this.now + DAY, grace: GRACE.rental };
  }
  /** A report whose MAC was already checked by the MQTT link. */
  remoteReport(id: string, v: View, events: PackEvent[], speed: number) {
    const p = this.packs.get(id);
    if (p?.kind !== "remote" || v.clock < (p.remoteView?.clock ?? 0) || v.logSeq < p.logSeq) return;
    p.remoteView = v; p.remoteSeen = Date.now(); p.speed = v.on ? speed : 0;
    this.#collect(p, v, () => events.filter((e) => e.seq > p.logSeq));
    if (!p.online) this.setOnline(id, true);
    this.dirty = true;
  }

  // ---- reading ----------------------------------------------------------------------------------------------
  packJson(p: Pack) {
    const v = this.view(p);
    return {
      id: p.id, kind: p.kind, driver: p.driver, lang: p.lang, area: p.area, lat: p.lat, lng: p.lng, speed: this.#power(p) ? Math.round(p.speed) : 0, mode: p.mode,
      online: p.online, reachable: p.reachable, on: this.#power(p), strandedAt: p.strandedAt, removed: p.removed, loan: p.loan, pending: p.pending,
      due: v && !v.released && v.creditUntil < this.now ? due(p.loan, v.creditUntil, this.now) : 0, logOk: p.logOk, agent: v, keyGenerations: p.generations,
    };
  }
  publicJson() {
    return { room: this.id, now: this.now, packs: [...this.packs.values()].filter((p) => p.kind !== "remote").map((p) => ({ id: p.id, kind: p.kind, area: p.area, on: this.#power(p), moving: p.speed > 0 && this.#power(p) })) };
  }
  stateJson() {
    return {
      room: this.id, now: this.now, speed: this.speed, packs: [...this.packs.values()].map((p) => this.packJson(p)),
      attempts: this.attempts.slice(-60).reverse().map((a) => ({ ...a, resultText: RESULTS[a.result] })), alerts: this.alerts.slice(-20).reverse(), notices: this.notices.slice(-30).reverse(),
      restores: this.restores.slice(-20), audit: { entries: this.audit.rows.length, head: this.audit.head }, stations: STATIONS,
    };
  }
  explain(id: string, lang?: Lang) {
    const p = this.get(id);
    return { lang: lang ?? p.lang, text: status(lang ?? p.lang, { facts: this.#need(p), loan: p.loan, now: this.now }) };
  }
  evidence(id: string) {
    const p = this.get(id), v = this.view(p), a = p.agent?.attest();
    return {
      what: "Everything Mohar recorded for one battery, with what you need to check it yourself: node scripts/verify-evidence.mjs <this file>",
      simulated: "Vehicle, radio and battery hardware are simulated.", room: this.id, pack: id, exportedAt: this.now,
      loan: p.loan, state: v, issuerKeys: ROLES.map((r, i) => ({ role: r, generation: p.generations[i], publicKey: this.vault.issuerPublic(this.id, r, p.generations[i]).toString("hex") })),
      packReport: a ? { report: a.report.toString("hex"), signature: a.signature.toString("hex"), devicePublicKey: this.vault.simulatedDevicePublic(this.id, id).toString("hex") } : null,
      audit: { head: this.audit.head, signature: this.vault.signAudit(this.id, this.audit.head).toString("hex"), publicKey: this.vault.auditPublic(this.id).toString("hex"), rows: this.audit.rows },
    };
  }

  // ---- saving -----------------------------------------------------------------------------------------------
  async save(db: Store) {
    if (!this.dirty) return;
    this.dirty = false;
    const snap = JSON.stringify({
      now: this.now, speed: this.speed, seed: this.seed, attempts: this.attempts.slice(-500), notices: this.notices, alerts: this.alerts, restores: this.restores,
      packs: [...this.packs.values()].map(({ agent, ...d }) => ({ ...d, flash: agent?.save() ?? null })),
    });
    try {
      await this.audit.flush(db, this.id);
      await db.query(`INSERT INTO rooms (id, snapshot) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET snapshot = $2, updated_at = now()`, [this.id, snap]);
    } catch (e) { this.dirty = true; throw e; }
  }
  static async load(db: Store, id: string, vault: Vault, graph: Graph) {
    const row = (await db.query(`SELECT snapshot FROM rooms WHERE id = $1`, [id]))[0];
    if (!row) return null;
    const s = JSON.parse(row.snapshot), r = new Room(id, vault, graph, s.now);
    Object.assign(r, { speed: s.speed, seed: s.seed, attempts: s.attempts, notices: s.notices, alerts: s.alerts, restores: s.restores, dirty: false });
    for (const { flash, ...d } of s.packs) r.packs.set(d.id, { ...d, agent: flash ? new PackAgent().load(flash) : null });
    r.audit = await AuditLog.load(db, id);
    return r;
  }
  dispose() { for (const p of this.packs.values()) p.agent?.dispose(); this.packs.clear(); }
}
const attackText = (c: Campaign) => `${c.devices.length} unknown device(s) tried ${c.packs.length} batteries in ${c.areas.join(" and ")} within ${Math.max(1, Math.ceil((c.to - c.from) / 60))} min. All refused by sealed batteries.`;
export class RoomError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }
