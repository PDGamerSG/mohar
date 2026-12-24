// The people at a lender. Each one signs in with a key that their own browser made, so there is no password and no shared link.
// Every call is signed, and every log entry that it causes carries the person's number. Names stay in the lender's own entries.
import { randomBytes } from "node:crypto";
import { Hono, type Context, type Next } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CALL_SECONDS, looks, signedP256 } from "./connect.ts";
import type { Room } from "./room.ts";
import { sha256, type Store } from "./store.ts";
import type { Vault } from "./vault.ts";
import { by } from "./who.ts";

export const ROLES = ["manager", "officer", "approver", "reader"] as const;
export type StaffRole = (typeof ROLES)[number];
export type Staff = { id: string; name: string; role: StaffRole; key: string | null; status: "invited" | "active" | "ended"; at: number; seen: number | null };
const INVITE_SECONDS = 86_400, MOST_PEOPLE = 40, real = () => Math.floor(Date.now() / 1000);

type Rule = { roles: readonly StaffRole[]; /** the demo world does this, not the person who pressed the button */ world?: true };
const OFFICE: StaffRole[] = ["manager", "officer"], BOSS: StaffRole[] = ["manager"], DECIDE: StaffRole[] = ["manager", "approver"], WORKING: StaffRole[] = ["manager", "officer", "approver"];
/** What each role may change. An address that is not here is refused, so new work stays closed until somebody decides who does it. */
const RULES: [RegExp, Rule][] = [
  [/^\/packs\/[^/]+\/(pause|no-charge|limp|lift|answer-appeal|clear-tamper|papers-given|theft-file|theft-back|technician-link|collector-link|driver-link|hired-link|new-phone)$/, { roles: OFFICE }],
  [/^\/(cash-settled|ring|finance|finance\/list|loans|loans\/[^/]+\/(payments|connect)|shared\/(invite|join|answer))$/, { roles: OFFICE }],
  [/^\/finance\/[^/]+\/decide$/, { roles: DECIDE }],
  [/^\/freeze$/, { roles: WORKING }],
  [/^\/ask$/, { roles: ROLES }],
  [/^\/(rotate-key|rollout|machines|devices|staff|staff\/[^/]+\/(role|device|end))$/, { roles: BOSS }],
  [/^\/(clock|drill|company-gone|bank\/[^/]+|packs\/[^/]+\/(simulate|tamper|scan))$/, { roles: WORKING, world: true }],
];
export const rightsFor = (method: string, path: string): Rule | null => (method === "GET" ? { roles: ROLES } : (RULES.find(([r]) => r.test(path))?.[1] ?? null));

const bad = (status: 400 | 401 | 403 | 404 | 409, message: string) => new HTTPException(status, { message });
/** The time helps a device whose clock is wrong. */
const unknown = (message: string) => new HTTPException(401, { res: Response.json({ error: message, now: real() }, { status: 401 }) });
const NAME = z.string().trim().transform((s) => s.replace(/\s+/g, " ")).pipe(z.string().regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]{2,39}$/u, "3 to 40 letters")), KEY = z.string().regex(/^04[0-9a-f]{128}$/), PROOF = z.string().regex(/^[0-9a-f]{128}$/), CODE = z.string().trim().max(40);
/** Two names that look alike would make the log useless. Names that are not in Latin letters are compared as they are. */
const alike = (name: string) => looks(name) || name.toLowerCase();

export function staffDesk(o: { vault: Vault; db: Store; open: (room: string) => Promise<Room>; limit: (key: string, max: number, ms: number) => void; ip: (c: Context) => string }) {
  const { vault, db, open, limit } = o, used = new Map<string, number>(), queue = new Map<string, Promise<unknown>>();
  const FIELDS = "id, name, role, key, status, at, seen";
  const all = async (room: string) => (await db.query(`SELECT ${FIELDS} FROM staff WHERE room = $1 ORDER BY at, id`, [room])) as Staff[];
  const find = async (room: string, id: string) => ((await db.query(`SELECT ${FIELDS} FROM staff WHERE room = $1 AND id = $2`, [room, id]))[0] as Staff | undefined) ?? null;
  const isOn = async (room: string) => (await db.query(`SELECT 1 FROM staff WHERE room = $1 LIMIT 1`, [room])).length > 0;
  /** Changes to the people of one lender happen one after the other, so two managers cannot both be the last to leave. */
  const alone = <T>(room: string, work: () => Promise<T>): Promise<T> => { const run = (queue.get(room) ?? Promise.resolve()).then(work, work), done = run.catch(() => {}).finally(() => { if (queue.get(room) === done) queue.delete(room); }); queue.set(room, done); return run; };

  /** The shared link of before. It stops for good when the first person signs in. */
  async function sharedLink(room: string, link: "console" | "second", key: string | undefined) {
    if (!vault.checkLink(room, link, key)) return false;
    if (await isOn(room)) throw bad(403, "This lender uses staff accounts now. Sign in with your own account.");
    return true;
  }
  /** Runs before every lender route. A signed call is checked here once, and everything it causes is logged under that person. */
  async function door(c: Context, next: Next) {
    // The whole request first. A call counts by the moment it is here in full, so nobody can send half of it and finish after they lost the right.
    const id = c.req.header("mohar-staff"), text = c.req.method === "GET" || c.req.header("content-type")?.includes("multipart/form-data") ? "" : await c.req.text(); if (id === undefined) return next();
    const room = c.req.param("room")!, m = /^(\d{10})\.([0-9a-f]{128})$/.exec(c.req.header("mohar-signature") ?? ""), u = new URL(c.req.url), t = real();
    limit(`staff-ip:${o.ip(c)}`, 1200, 60_000);
    const p = await find(room, id); if (!p || p.status !== "active" || !p.key) throw unknown("This account is not signed in on this device.");
    if (!m || !signedP256(p.key, `MOHAR-CALL:${c.req.method}:${u.pathname}${u.search}:${m[1]}:${sha256(text)}`, m[2]!)) throw unknown("This call is not signed with the key of this account.");
    if (Math.abs(t - Number(m[1])) > CALL_SECONDS) throw unknown("This call is too old. Check the clock of this device.");
    limit(`staff:${room}:${id}`, 600, 60_000);
    if (c.req.method !== "GET") {
      // The first half of a signature is random each time, so the same one twice is a recording. The second half has two valid forms, so it does not count.
      const once = `${room}:${id}:${m[2]!.slice(0, 64)}`; for (const [k, until] of used) if (until < t) used.delete(k); else break;
      if (used.has(once)) throw unknown("This call was sent before."); used.set(once, t + 2 * CALL_SECONDS + 1);
    }
    const rule = rightsFor(c.req.method, u.pathname.slice(`/api/rooms/${room}`.length));
    if (!rule) throw bad(403, "This cannot be done with a staff account.");
    if (!rule.roles.includes(p.role)) throw bad(403, `Your role is ${p.role}. This needs: ${rule.roles.join(" or ")}.`);
    if (t - (p.seen ?? 0) > 60) await db.query(`UPDATE staff SET seen = $3 WHERE room = $1 AND id = $2`, [room, id, t]);
    await open(room); // before the person's name is set, so nothing that the room starts by itself inherits it
    c.set("staff", p); return by(room, rule.world ? null : p.id, next);
  }
  const me = (c: Context) => c.get("staff") as Staff | undefined;

  // ---- the people ----
  const api = new Hono(), at = "/:room/staff";
  const read = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => { let j: unknown = {}; try { j = JSON.parse((await c.req.text()) || "{}"); } catch { throw bad(400, "Send JSON."); } const r = s.safeParse(j); if (!r.success) throw bad(400, r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")); return r.data; };
  /** The people are in the database already when this runs. So if another server saved the fleet in between, read it again and write the entry there. */
  const note = async (r: Room, kind: string, data: object, more?: (r: Room) => void) => { for (let tries = 0; ; tries++) { more?.(r); r.audit.add(r.now, kind, null, data); r.dirty = true; try { return await r.save(db); } catch (e) { if (!r.stale || tries > 4) throw e; r = await open(r.id); } } };
  const signed = (room: string, id: string, b: { key: string; proof: string }) => { if (!signedP256(b.key, `MOHAR-STAFF:${JSON.stringify([room, id, b.key])}`, b.proof)) throw bad(400, "This device did not sign with its own key."); };
  const invite = () => { const code = randomBytes(15).toString("base64url"); return { code, hash: sha256(code), until: real() + INVITE_SECONDS }; };
  const shown = (p: Staff) => ({ id: p.id, name: p.name, role: p.role, status: p.status, seen: p.seen, device: p.key && sha256(p.key).slice(0, 8) });
  /** Work of a manager on the people. Whoever waited in line may have lost the right in the meantime, so it is checked again at the front. */
  const asBoss = async <T>(c: Context, work: (r: Room) => Promise<T>) => { const m = me(c), room = c.req.param("room")!; if (!m) throw bad(403, "Sign in first."); return alone(room, async () => { const p = await find(room, m.id); if (p?.status !== "active" || p.role !== "manager" || p.key !== m.key) throw unknown("This account is not a manager any more."); return work(await open(room)); }); };
  const person = async (room: string, id: string) => { const p = await find(room, id); if (!p || p.status === "ended") throw bad(404, "No such account, or it has ended."); return p; };
  /** Changes one person, unless that would leave no manager who can get in. The other managers' rows are locked while it looks, so two servers cannot each let one go. */
  const change = async (room: string, id: string, set: string, values: unknown[], leaves = true) => {
    const x = (await db.query(`WITH bosses AS MATERIALIZED (SELECT id FROM staff WHERE room = $1 AND role = 'manager' AND status = 'active' ORDER BY id FOR UPDATE)
      UPDATE staff SET ${set} WHERE room = $1 AND id = $2 AND status <> 'ended' AND (NOT ${leaves} OR EXISTS (SELECT 1 FROM bosses WHERE id <> $2) OR NOT EXISTS (SELECT 1 FROM bosses WHERE id = $2)) RETURNING ${FIELDS}`, [room, id, ...values]))[0] as Staff | undefined;
    if (!x) { await person(room, id); throw bad(409, "This is the only manager who is signed in. Add a second manager first, or nobody can get in any more."); }
    return x;
  };

  api.get(at, async (c) => {
    const room = c.req.param("room"), m = me(c); if (!m) { if (!(await sharedLink(room, "console", c.req.header("x-mohar-key")))) throw bad(403, "Lender link needed."); return c.json({ on: false, people: [] }); }
    return c.json({ on: true, me: shown(m), people: (await all(room)).map(shown) });
  });
  api.post(`${at}/start`, async (c) => {
    const room = c.req.param("room"); limit(`staff-start:${o.ip(c)}`, 30, 600_000); const b = await read(c, z.object({ name: NAME, key: KEY, proof: PROOF }));
    return alone(room, async () => {
      if (!vault.checkLink(room, "console", c.req.header("x-mohar-key"))) throw bad(403, "Lender link needed."); signed(room, "first", b);
      // If the first answer got lost on its way, the same browser asks again and gets it. Its key proves that it is the same one.
      const was = (await db.query(`SELECT ${FIELDS} FROM staff WHERE room = $1 AND first AND status = 'active' AND key = $2`, [room, b.key]))[0] as Staff | undefined; if (was) return c.json({ id: was.id, name: was.name, role: was.role });
      await sharedLink(room, "console", c.req.header("x-mohar-key")); const r = await open(room), id = `S-${randomBytes(4).toString("hex").toUpperCase()}`;
      // The condition stands in the statement too, because a second server could answer at the same moment.
      if (!(await db.query(`INSERT INTO staff (room, id, name, looks, role, key, status, at, seen, first) VALUES ($1,$2,$3,$4,'manager',$5,'active',$6,$6,true) ON CONFLICT DO NOTHING RETURNING id`, [room, id, b.name, alike(b.name), b.key, real()]))[0]) throw bad(409, "Somebody else turned on staff accounts at the same moment.");
      await by(room, id, () => note(r, "staff.started", { id, name: b.name, role: "manager", device: sha256(b.key).slice(0, 8) }));
      return c.json({ id, name: b.name, role: "manager" });
    });
  });
  api.post(at, async (c) => {
    const b = await read(c, z.object({ name: NAME, role: z.enum(ROLES) }));
    return asBoss(c, async (r) => {
      const people = await all(r.id), i = invite(); if (people.filter((p) => p.status !== "ended").length >= MOST_PEOPLE) throw bad(409, `This demo holds ${MOST_PEOPLE} people.`);
      const id = `S-${randomBytes(4).toString("hex").toUpperCase()}`;
      if (!(await db.query(`INSERT INTO staff (room, id, name, looks, role, status, at, code, code_until) VALUES ($1,$2,$3,$4,$5,'invited',$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`, [r.id, id, b.name, alike(b.name), b.role, real(), i.hash, i.until]))[0]) throw bad(409, "Somebody here has or had this name, or one that looks the same. Add something, such as a second name.");
      await note(r, "staff.invited", { id, name: b.name, role: b.role }); return c.json({ id, code: i.code, until: i.until });
    });
  });
  /** An invitation, if the code is right. The answer is the same for a wrong code, an old one and a used one. */
  const invited = async (room: string, id: string, code: string) => { const p = (await db.query(`SELECT ${FIELDS} FROM staff WHERE room = $1 AND id = $2 AND code = $3 AND code_until >= $4 AND status = 'invited'`, [room, id, sha256(code), real()]))[0] as Staff | undefined; if (!p) throw bad(403, "This invitation was used, is too old, or is not complete. Ask your manager for a new one."); return p; };
  api.post(`${at}/:id/open`, async (c) => { limit(`staff-join:${o.ip(c)}`, 60, 600_000); await open(c.req.param("room")); const p = await invited(c.req.param("room"), c.req.param("id"), (await read(c, z.object({ code: CODE }))).code); return c.json({ id: p.id, name: p.name, role: p.role }); });
  api.post(`${at}/:id/join`, async (c) => {
    const room = c.req.param("room"), id = c.req.param("id"); limit(`staff-join:${o.ip(c)}`, 60, 600_000); const b = await read(c, z.object({ code: CODE, key: KEY, proof: PROOF })), r = await open(room);
    return alone(room, async () => {
      const p = await invited(room, id, b.code); signed(room, id, b);
      // The code is spent in the same statement that takes the key.
      if (!(await db.query(`UPDATE staff SET key = $3, status = 'active', code = NULL, code_until = NULL, seen = $5 WHERE room = $1 AND id = $2 AND code = $4 AND status = 'invited' RETURNING id`, [room, id, b.key, sha256(b.code), real()]))[0]) throw bad(403, "This invitation was used a moment ago.");
      await by(room, id, () => note(r, "staff.joined", { id, device: sha256(b.key).slice(0, 8) })); return c.json({ id, name: p.name, role: p.role });
    });
  });
  api.post(`${at}/:id/role`, async (c) => { const id = c.req.param("id"), { role } = await read(c, z.object({ role: z.enum(ROLES) })); return asBoss(c, async (r) => { const from = (await person(r.id, id)).role, p = await change(r.id, id, "role = $3", [role], role !== "manager"), out = !OFFICE.includes(role); await note(r, "staff.role", { id, from, to: role }, (r) => { if (out) r.crewLeft(id); }); return c.json(shown(p)); }); });
  /** A lost or new device. The old one stops now, not when the new one starts. */
  api.post(`${at}/:id/device`, async (c) => { const id = c.req.param("id"); return asBoss(c, async (r) => { const i = invite(); await change(r.id, id, "key = NULL, status = 'invited', code = $3, code_until = $4", [i.hash, i.until]); await note(r, "staff.new-device", { id }, (r) => r.crewLeft(id)); return c.json({ id, code: i.code, until: i.until }); }); });
  api.post(`${at}/:id/end`, async (c) => { const id = c.req.param("id"); return asBoss(c, async (r) => { let links = false; await change(r.id, id, "key = NULL, status = 'ended', code = NULL, code_until = NULL", []); await note(r, "staff.ended", { id }, (r) => { links = r.crewLeft(id) || links; }); return c.json({ ok: true, links }); }); });
  /** Who did what, newest first. */
  api.get(`${at}/log`, async (c) => {
    if (!me(c)) throw bad(403, "Sign in first."); const r = await open(c.req.param("room")), one = c.req.query("who"), names = await namesOf(r.id), rows = [];
    for (let i = r.audit.rows.length - 1; i >= 0 && rows.length < 200; i--) { const { entry } = r.audit.rows[i]!; if (!entry.includes('"who":')) continue; const e = JSON.parse(entry); if (e.who && (!one || e.who === one)) rows.push({ seq: e.seq, at: e.at, kind: e.kind, pack: e.pack, data: e.data, who: e.who, name: names[e.who] ?? null }); }
    return c.json({ now: r.now, rows });
  });
  const namesOf = async (room: string): Promise<Record<string, string>> => ({ API: "Lender's software", ...Object.fromEntries((await all(room)).map((p) => [p.id, p.name])) });
  return { api, door, me, sharedLink, namesOf };
}
