// The shared register: lenders who trust each other see that a battery carries a loan already, before a second one pays for it.
// They never learn who the other lender is, who the driver is, or how much is open.
import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { BookLoan, Loans } from "./loans.ts";
import { DAY } from "./policy.ts";
import { RoomError, type Room } from "./room.ts";
import { sha256, type Store } from "./store.ts";

/** A line in a loan book is only paper. If its lender does not answer for this long, it no longer stops anybody. */
const SILENCE = 2 * DAY, MOST_LENDERS = 50, real = () => Math.floor(Date.now() / 1000);
/** connected = the battery itself proved it to the other lender. book = the other lender only wrote it down. */
type Claim = { room: Room; how: "connected" | "book"; loan: string | null };
type Ask = { machine: string; holder: string; asker: string; at: number; answer: "yes" | "no" | null };

export class Shared {
  readonly #db: Store; readonly #loans: Loans; readonly #open: (room: string) => Promise<Room>;
  constructor(db: Store, loans: Loans, open: (room: string) => Promise<Room>) { this.#db = db; this.#loans = loans; this.#open = open; }

  async #register(room: string) { return ((await this.#db.query(`SELECT register FROM shared_members WHERE room = $1`, [room]))[0]?.register as string | undefined) ?? null; }
  /** An invitation is for one lender and one day. Only its fingerprint is stored. */
  async invite(r: Room) {
    await this.#db.query(`INSERT INTO shared_members (room, register) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [r.id, randomBytes(9).toString("base64url")]);
    const register = (await this.#register(r.id))!, code = randomBytes(12).toString("base64url");
    await this.#claim(r, register); await this.#db.query(`DELETE FROM shared_invites WHERE until <= $1`, [real()]);
    await this.#db.query(`INSERT INTO shared_invites (code, register, until) VALUES ($1, $2, $3)`, [sha256(code), register, real() + DAY]);
    r.audit.add(r.now, "shared.invited", null, {}); r.dirty = true; return { code };
  }
  async join(r: Room, code: string) {
    if (await this.#register(r.id)) throw new RoomError(409, "You are in a shared register already.");
    const at = (await this.#db.query(`SELECT i.register, (SELECT count(*)::int FROM shared_members m WHERE m.register = i.register) AS n FROM shared_invites i WHERE i.code = $1 AND i.until > $2`, [sha256(code), real()]))[0];
    if (!at) throw new RoomError(404, "This invitation is used, too old, or wrong. Ask for a new one.");
    if (at.n >= MOST_LENDERS) throw new RoomError(409, `A register in this demo holds ${MOST_LENDERS} lenders.`);
    // One statement, so an invitation that is sent twice at the same moment still lets in one lender.
    const x = await this.#db.query(`WITH i AS (DELETE FROM shared_invites WHERE code = $1 RETURNING register) INSERT INTO shared_members (room, register) SELECT $2, register FROM i ON CONFLICT DO NOTHING RETURNING register`, [sha256(code), r.id]);
    if (!x[0]) throw new RoomError(409, "This invitation was used a moment ago.");
    await this.#claim(r, x[0].register); r.audit.add(r.now, "shared.joined", null, {}); r.dirty = true;
  }
  /** Batteries this lender financed here before it joined. The example batteries that every visitor starts with are left out. */
  async #claim(r: Room, register: string) {
    const mine = r.applications.filter((a) => a.decided?.ok && this.#owes(r, a.pack)).map((a) => a.pack);
    if (mine.length) await this.#db.query(`INSERT INTO shared_held (register, machine, room, at) SELECT $1, m, $2, $3 FROM unnest($4::text[]) AS m ON CONFLICT DO NOTHING`, [register, r.id, real(), mine]);
  }
  #owes(r: Room, machine: string) { const p = r.packs.get(machine); return !!p && !p.closedAt && p.loan.paid < p.loan.principal; }
  async #room(id: string) { try { return await this.#open(id); } catch (e) { if (e instanceof HTTPException && e.status === 404) return null; throw e; } }

  /** Which other lenders have an open loan on this machine right now. Their own account is read, so a loan that is paid is gone at once. */
  async #others(register: string, me: string, machine: string): Promise<Claim[]> {
    const out: Claim[] = [], held = (await this.#db.query(`SELECT room, at FROM shared_held WHERE register = $1 AND machine = $2 AND room <> $3`, [register, machine, me]))[0];
    if (held) {
      const r = await this.#room(held.room);
      if (r && this.#owes(r, machine)) out.push({ room: r, how: "connected", loan: r.get(machine).loan.no ?? null });
      // A fresh claim may be waiting for its battery, because the other lender is approving it at this moment.
      else if (held.at > real() - 600 && !r?.packs.has(machine)) { if (r) out.push({ room: r, how: "connected", loan: null }); }
      else await this.#db.query(`DELETE FROM shared_held WHERE register = $1 AND machine = $2 AND room = $3 AND at = $4`, [register, machine, held.room, held.at]);
    }
    for (const x of await this.#db.query(`SELECT l.room, l.id FROM loans l JOIN shared_members m ON m.room = l.room WHERE m.register = $1 AND l.machine = $2 AND l.room <> $3 AND l.paid < l.total`, [register, machine, me])) {
      const r = await this.#room(x.room); if (!r || out.some((c) => c.room.id === r.id)) continue;
      const { loan } = this.#loans.live(r, await this.#loans.find(r.id, x.id)); if (loan.paid < loan.total) out.push({ room: r, how: "book", loan: x.id });
    }
    return out;
  }
  async #asks(register: string, where: "holder" | "asker" | "machine", value: string) { return (await this.#db.query(`SELECT machine, holder, asker, at, answer FROM shared_asks WHERE register = $1 AND ${where} = $2 ORDER BY at DESC, machine LIMIT 100`, [register, value])) as Ask[]; }

  /** Throws if another lender's loan stands in the way. A loan on paper gets one question first, so that nobody can block a battery just by writing it down. */
  async check(r: Room, machine: string) {
    const register = await this.#register(r.id); if (!register) return;
    for (const c of await this.#others(register, r.id, machine)) {
      if (c.how === "connected") { this.#log(r, "shared.refused", machine); throw new RoomError(409, `Another lender in the shared register has financed ${machine} already. One battery cannot carry two loans.`); }
      const asks = (await this.#asks(register, "machine", machine)).filter((a) => a.holder === c.room.id), mine = asks.find((a) => a.asker === r.id);
      if (asks.some((a) => a.answer === "no")) continue;
      if (asks.some((a) => a.answer === "yes")) { this.#log(r, "shared.refused", machine); throw new RoomError(409, `Another lender in the shared register says that its loan on ${machine} is still open.`); }
      if (mine && r.now >= mine.at + SILENCE) continue;
      if (!mine) {
        await this.#db.query(`INSERT INTO shared_asks (register, machine, holder, asker, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [register, machine, c.room.id, r.id, r.now]);
        this.#log(r, "shared.asked", machine); this.#log(c.room, "shared.question", machine); await c.room.save(this.#db);
      }
      throw new RoomError(409, `${machine} is in another lender's loan book. We asked whether that loan is still open. If there is no answer within two days, you can go on.`);
    }
  }
  #log(r: Room, kind: string, machine: string, more = {}) { r.audit.add(r.now, kind, null, { packs: [machine], ...more }); r.dirty = true; }
  /** Before somebody writes an application. If the machine is this lender's own, the fleet has a better answer than the register. */
  async before(r: Room, machine: string) {
    if (r.packs.has(machine) || r.applications.some((a) => a.pack === machine && !a.decided)) return;
    try { await this.check(r, machine); } finally { if (r.dirty) await r.save(this.#db); }
  }
  /** Runs f only if this lender is the one that gets the battery. If two approve at the same moment, the database lets one through. */
  async take<T>(r: Room, machine: string, f: () => T): Promise<T> {
    const register = await this.#register(r.id); if (!register) return f();
    await this.check(r, machine);
    const mine = await this.#db.query(`INSERT INTO shared_held (register, machine, room, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING at`, [register, machine, r.id, real()]);
    if (!mine[0] && (await this.#db.query(`SELECT room FROM shared_held WHERE register = $1 AND machine = $2`, [register, machine]))[0]?.room !== r.id) throw new RoomError(409, `Another lender in the shared register approved ${machine} a moment ago.`);
    try { return f(); } catch (e) { if (mine[0]) await this.#db.query(`DELETE FROM shared_held WHERE register = $1 AND machine = $2 AND room = $3`, [register, machine, r.id]); throw e; }
  }

  /** The other lender's question. "No" frees the machine for others. A "no" cannot be taken back, because somebody may have paid out money since. */
  async answer(r: Room, machine: string, open: boolean) {
    const register = await this.#register(r.id), x = register ? await this.#db.query(`UPDATE shared_asks SET answer = $4 WHERE register = $1 AND machine = $2 AND holder = $3 AND (answer IS NULL OR answer = 'yes') RETURNING asker`, [register, machine, r.id, open ? "yes" : "no"]) : [];
    if (!x[0]) throw new RoomError(404, "There is no open question about this machine.");
    this.#log(r, "shared.answered", machine, { open });
  }
  async json(r: Room) {
    const register = await this.#register(r.id); if (!register) return { now: r.now, member: false, lenders: 0, questions: [], asked: [], twice: [] };
    const lenders = (await this.#db.query(`SELECT count(*)::int AS n FROM shared_members WHERE register = $1`, [register]))[0]!.n as number, asks = await this.#asks(register, "holder", r.id), seen = new Set<string>();
    const mine = new Map<string, string | null>(r.applications.filter((a) => a.decided?.ok && this.#owes(r, a.pack)).map((a) => [a.pack, a.loan ?? null]));
    for (const l of (await this.#loans.all(r.id)) as BookLoan[]) { const { loan } = this.#loans.live(r, l); if (loan.paid < loan.total) mine.set(l.machine, l.id); }
    // If three lenders ask about one machine, the holder sees one question. A loan that was paid since needs no answer.
    const questions = asks.filter((a) => !seen.has(a.machine) && seen.add(a.machine) && mine.has(a.machine)).map((a) => ({ machine: a.machine, answer: asks.find((b) => b.machine === a.machine && b.answer)?.answer ?? null }));
    const hits = (await this.#db.query(`SELECT DISTINCT machine FROM (SELECT l.machine FROM loans l JOIN shared_members m ON m.room = l.room WHERE m.register = $1 AND l.room <> $2 AND l.paid < l.total AND l.machine = ANY($3) UNION SELECT machine FROM shared_held WHERE register = $1 AND room <> $2 AND machine = ANY($3)) AS x ORDER BY machine LIMIT 100`, [register, r.id, [...mine.keys()]])) as { machine: string }[];
    const twice: { machine: string; loan: string | null; how: Claim["how"] }[] = [];
    for (const { machine } of hits) {
      const no = new Set((await this.#asks(register, "machine", machine)).filter((a) => a.answer === "no").map((a) => a.holder)), other = (await this.#others(register, r.id, machine)).find((c) => !no.has(c.room.id));
      if (other && !no.has(r.id)) twice.push({ machine, loan: mine.get(machine)!, how: other.how });
    }
    return { now: r.now, member: true, lenders, questions, asked: (await this.#asks(register, "asker", r.id)).map((a) => ({ machine: a.machine, answer: a.answer, until: a.at + SILENCE })), twice };
  }
}

export function sharedRoutes(o: { shared: Shared; db: Store; door: (c: Context) => Promise<Room>; limit: (key: string, max: number, ms: number) => void }) {
  const { shared } = o, api = new Hono(), read = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => { const b = s.safeParse(await c.req.json().catch(() => ({}))); if (!b.success) throw new HTTPException(400, { message: b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }); return b.data; };
  api.get("/", async (c) => c.json(await shared.json(await o.door(c))));
  api.post("/invite", async (c) => { const r = await o.door(c); o.limit(`invite:${r.id}`, 10, 60_000); const x = await shared.invite(r); await r.save(o.db); return c.json(x); });
  api.post("/join", async (c) => { const r = await o.door(c); o.limit(`join:${r.id}`, 10, 60_000); await shared.join(r, (await read(c, z.object({ code: z.string().trim().max(64) }))).code); await r.save(o.db); return c.json(await shared.json(r)); });
  api.post("/answer", async (c) => { const r = await o.door(c), b = await read(c, z.object({ machine: z.string().max(16), open: z.boolean() })); await shared.answer(r, b.machine, b.open); await r.save(o.db); return c.json(await shared.json(r)); });
  return api;
}
