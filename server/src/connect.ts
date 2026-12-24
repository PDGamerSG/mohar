// The owner of an EV and the companies around it. Each side proves who it is, and then the owner's phone signs a small, timed permit.
// This server keeps permits but cannot make one: it never has the phone's key, and it checks the signature again at every use.
import { createPublicKey, randomBytes, verify } from "node:crypto";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { screenNumber } from "./charger.ts";
import { RoomError, type Room } from "./room.ts";
import { sha256, type Store } from "./store.ts";
import type { Vault } from "./vault.ts";

/** What a permit can open. Two things are missing on purpose: where the EV is, and an order to stop it. No permit can give those. */
export const ITEMS = ["live", "history", "theft", "loan", "charge", "service", "notice"] as const;
export type Item = (typeof ITEMS)[number];
export const TYPES = ["charging", "service", "insurance", "lender", "maker"] as const;
export type CompanyType = (typeof TYPES)[number];
/** What each type of company may ask for, and for how long at most. The phone keeps the same list and does not take our word for it. */
export const MAY: Record<CompanyType, { items: Item[]; hours: number }> = {
  charging: { items: ["charge", "live"], hours: 30 * 24 },
  service: { items: ["live", "history", "service"], hours: 7 * 24 },
  insurance: { items: ["history", "theft"], hours: 366 * 24 },
  lender: { items: ["loan", "history"], hours: 366 * 24 },
  maker: { items: ["history", "notice"], hours: 366 * 24 },
};
/** An ask is good for ten minutes, a signed call for two, a registry seal for a day, a sale code for a day. Money is in paise. */
export const ASK_SECONDS = 600, CALL_SECONDS = 120, SEAL_SECONDS = 86_400, MOST_MONEY = 2_000_00;
const SALE_SECONDS = 86_400, MOST_COMPANIES = 40;

const real = () => Math.floor(Date.now() / 1000);
/** The demo clock can be skipped forward, and it stands still while nobody watches. The later one counts, so a slow clock never makes a permit longer. */
const clock = (r: Room) => Math.max(real(), r.now);
const SPKI = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");
export function signedP256(key: string, text: string, signature: string) {
  try { return verify("sha256", Buffer.from(text), { key: createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(key, "hex")]), format: "der", type: "spki" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "hex")); }
  catch { return false; }
}
/** Two names that look the same on a small screen count as one name. */
export const looks = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/0/g, "o").replace(/[1i]/g, "l").replace(/5/g, "s").replace(/rn/g, "m").replace(/vv/g, "w");

const KEY = z.string().regex(/^04[0-9a-f]{128}$/), SIGNATURE = z.string().regex(/^[0-9a-f]{128}$/), REF = z.string().regex(/^[\w-]{4,60}$/), ID = z.string().regex(/^[a-z2-9]{8}$/);
const items = z.array(z.enum(ITEMS)).max(ITEMS.length).refine((l) => new Set(l).size === l.length, "the same thing twice");
const ASK = z.strictObject({ kind: z.literal("ask"), room: z.string(), id: ID, company: z.string(), needs: items.min(1), wants: items, hours: z.number().int().min(1), most: z.number().int().min(0).max(MOST_MONEY), why: z.string().trim().min(3).max(120), at: z.number().int() });
const PERMIT = z.strictObject({ kind: z.literal("permit"), room: z.string(), pack: z.string(), id: ID, company: z.string(), name: z.string(), companyKey: KEY, may: items.min(1), most: z.number().int().min(0).max(MOST_MONEY), from: z.number().int(), until: z.number().int() });
export type Ask = z.infer<typeof ASK>;
export type Permit = z.infer<typeof PERMIT>;
type Company = { id: string; name: string; kind: CompanyType; key: string; status: "waiting" | "checked" | "refused" | "suspended"; at: number };
type PermitRow = { id: string; pack: string; company: string; owner: string; entry: string; signature: string; spent: number; ended: number | null; why: string | null };
const bad = (status: 400 | 401 | 403 | 404 | 409 | 410 | 429, message: string) => new HTTPException(status, { message });
const parse = <T extends z.ZodType>(s: T, x: unknown): z.infer<T> => { const r = s.safeParse(x); if (!r.success) throw bad(400, r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")); return r.data; };
const text = <T extends z.ZodType>(s: T, x: string): z.infer<T> => { let j; try { j = JSON.parse(x); } catch { throw bad(400, "The signed text is not JSON."); } return parse(s, j); };

export function connectRoutes(o: { vault: Vault; db: Store; open: (room: string) => Promise<Room>; limit: (key: string, max: number, ms: number) => void; ip: (c: Context) => string }) {
  const { vault, db, open, limit } = o, api = new Hono();
  const read = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => { let j: unknown = {}; try { j = JSON.parse((await c.req.text()) || "{}"); } catch { throw bad(400, "Send JSON."); } return parse(s, j); };

  // ---- who is calling ----
  /** Every call from a phone or a company is signed: method, address, time and body. There is no password and no key to steal from a log. */
  async function signedCall(c: Context, key: string) {
    const m = /^(\d{10})\.([0-9a-f]{128})$/.exec(c.req.header("mohar-signature") ?? ""), u = new URL(c.req.url);
    if (!m || !signedP256(key, `MOHAR-CALL:${c.req.method}:${u.pathname}${u.search}:${m[1]}:${sha256(await c.req.text())}`, m[2]!)) throw bad(401, "This call is not signed with the right key.");
    if (Math.abs(real() - Number(m[1])) > CALL_SECONDS) throw bad(401, "This call is too old. Check the clock of this device.");
  }
  const company = async (room: string, id: string) => ((await db.query(`SELECT id, name, kind, key, status, at FROM companies WHERE room = $1 AND id = $2`, [room, id]))[0] as Company | undefined) ?? null;
  /** A company that nobody checked may show a code, as anybody can print one. The phone then refuses it, and so do we. */
  async function fromCompany(c: Context, unchecked = false) {
    const r = await open(c.req.param("room")!), x = await company(r.id, c.req.header("mohar-company") ?? ""); if (!x) throw bad(401, "This company has not joined.");
    await signedCall(c, x.key); limit(`company:${r.id}:${x.id}`, 120, 60_000);
    if (x.status !== "checked" && !unchecked) throw bad(403, x.status === "waiting" ? "The registry has not checked this company yet." : `The registry has ${x.status} this company.`);
    return { r, x };
  }
  /** The phone that counts for this EV now. A new card or a sale raises the number of the card, and the old phone stops at that moment. */
  async function ownerOf(r: Room, pack: string) {
    const x = (await db.query(`SELECT key, gen, at FROM owners WHERE room = $1 AND pack = $2`, [r.id, pack]))[0] as { key: string; gen: number; at: number } | undefined;
    return x && x.gen === (r.get(pack).linkGen ?? 0) ? x : null;
  }
  async function fromOwner(c: Context) {
    const r = await open(c.req.param("room")!), pack = c.req.param("pack")!, x = await ownerOf(r, pack);
    if (!x) throw bad(401, "This EV has no owner's phone, or the phone was replaced.");
    await signedCall(c, x.key); limit(`owner:${r.id}:${pack}`, 240, 60_000);
    return { r, pack, key: x.key };
  }
  const registry = async (c: Context) => { const id = c.req.param("room")!; if (!vault.checkLink(id, "registry", c.req.header("x-mohar-key"))) throw bad(403, "Registry link needed."); return open(id); };
  /** The lender can read this log. So it gets a fingerprint of what happened, and never which company an owner uses. The owner's phone shows the names. */
  const note = async (r: Room, kind: string, pack: string | null, data: object) => { r.audit.add(r.now, kind, pack, data); r.dirty = true; await r.save(db); };

  /** The registry's word on a company. It is good for one day, so a company that was suspended loses it even on a phone with old data. */
  const seal = (r: Room, x: Company) => { if (x.status !== "checked") return null; const until = clock(r) + SEAL_SECONDS; return { until, signature: vault.signRegistry(r.id, `MOHAR-COMPANY:${JSON.stringify([r.id, x.id, x.name, x.kind, x.key, until])}`) }; };
  const shown = (r: Room, x: Company) => ({ id: x.id, name: x.name, kind: x.kind, key: x.key, status: x.status, seal: seal(r, x) });
  const bundle = (r: Room, p: PermitRow) => { const until = clock(r) + SEAL_SECONDS; return { permit: p.entry, signature: p.signature, owner: { key: p.owner, until, seal: vault.signRegistry(r.id, `MOHAR-OWNER:${JSON.stringify([r.id, p.pack, p.owner, until])}`) }, registryKey: vault.registryPublic(r.id), spent: p.spent, ended: p.ended, why: p.why }; };

  // ---- companies ----
  api.get("/:room", async (c) => {
    const r = await open(c.req.param("room")); limit(`connect:${o.ip(c)}`, 240, 60_000);
    return c.json({ now: clock(r), registryKey: vault.registryPublic(r.id), may: MAY, companies: ((await db.query(`SELECT id, name, kind, key, status, at FROM companies WHERE room = $1 ORDER BY at, id`, [r.id])) as Company[]).map((x) => shown(r, x)) });
  });
  api.post("/:room/companies", async (c) => {
    limit(`join-company:${o.ip(c)}`, 30, 600_000);
    const r = await open(c.req.param("room")), b = await read(c, z.object({ name: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 .&'-]{2,39}$/, "3 to 40 English letters, digits and spaces"), kind: z.enum(TYPES), key: KEY, proof: SIGNATURE }));
    if (!signedP256(b.key, `MOHAR-JOIN:${JSON.stringify([r.id, b.name, b.kind, b.key])}`, b.proof)) throw bad(400, "The company did not sign with its own key.");
    const id = `C-${sha256(b.key).slice(0, 8).toUpperCase()}`, was = await company(r.id, id);
    if (was) { if (was.name !== b.name || was.kind !== b.kind) throw bad(409, "This key belongs to another entry."); return c.json(shown(r, was)); }
    if (((await db.query(`SELECT count(*)::int AS n FROM companies WHERE room = $1`, [r.id]))[0]!.n as number) >= MOST_COMPANIES) throw bad(409, `This demo holds ${MOST_COMPANIES} companies.`);
    const x = (await db.query(`INSERT INTO companies (room, id, name, looks, kind, key, status, at) VALUES ($1,$2,$3,$4,$5,$6,'waiting',$7) ON CONFLICT DO NOTHING RETURNING id, name, kind, key, status, at`, [r.id, id, b.name, looks(b.name), b.kind, b.key, clock(r)]))[0] as Company | undefined;
    if (!x) throw bad(409, "Another company has this name, or one that looks the same.");
    await note(r, "company.joined", null, { company: x.id, name: x.name, type: x.kind });
    return c.json(shown(r, x));
  });
  // Plays the registry. In real use a person compares the company's papers with public records before this.
  api.post("/:room/companies/:id/status", async (c) => {
    const r = await registry(c), { status } = await read(c, z.object({ status: z.enum(["checked", "refused", "suspended"]) }));
    const x = (await db.query(`UPDATE companies SET status = $3 WHERE room = $1 AND id = $2 RETURNING id, name, kind, key, status, at`, [r.id, c.req.param("id"), status]))[0] as Company | undefined;
    if (!x) throw bad(404, "No such company.");
    await note(r, "company.status", null, { company: x.id, name: x.name, status });
    return c.json(shown(r, x));
  });

  // ---- the company asks ----
  api.post("/:room/asks", async (c) => {
    const { r, x } = await fromCompany(c, true), b = await read(c, z.object({ ask: z.string().max(1000), signature: SIGNATURE })), a = text(ASK, b.ask), may = MAY[x.kind];
    if (!signedP256(x.key, `MOHAR-ASK:${b.ask}`, b.signature) || a.room !== r.id || a.company !== x.id) throw bad(400, "The company did not sign this ask.");
    if (Math.abs(clock(r) - a.at) > CALL_SECONDS) throw bad(400, "The time in this ask is wrong.");
    const no = [...a.needs, ...a.wants].find((i) => !may.items.includes(i)); if (no) throw bad(403, `A company of this type may never ask for "${no}".`);
    if (a.wants.some((i) => a.needs.includes(i))) throw bad(400, "The same thing is needed and optional.");
    if (a.hours > may.hours) throw bad(403, `A company of this type may ask for ${may.hours} hours at most.`);
    if (a.needs.concat(a.wants).includes("charge") !== a.most > 0) throw bad(400, "An ask to charge needs a limit in money, and only that one.");
    const until = a.at + ASK_SECONDS; await db.query(`DELETE FROM asks WHERE room = $1 AND until < $2`, [r.id, clock(r) - 86_400]);
    if (!(await db.query(`INSERT INTO asks (room, id, company, entry, signature, until) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`, [r.id, a.id, x.id, b.ask, b.signature, until]))[0]) throw bad(409, "This ask was sent already.");
    return c.json({ id: a.id, until });
  });
  const askRow = async (room: string, id: string) => { const x = (await db.query(`SELECT id, company, entry, signature, until, phone, nonce, declined FROM asks WHERE room = $1 AND id = $2`, [room, id]))[0]; if (!x) throw bad(404, "Nobody asked with this code."); return x as { id: string; company: string; entry: string; signature: string; until: number; phone: string | null; nonce: string | null; declined: boolean }; };
  const permitRow = async (room: string, id: string) => ((await db.query(`SELECT id, pack, company, owner, entry, signature, spent, ended, why FROM permits WHERE room = $1 AND id = $2`, [room, id]))[0] as PermitRow | undefined) ?? null;
  /** What the phone reads after it scans the code. Everything in it is signed, so the phone can check it without trusting us. */
  api.get("/:room/asks/:id", async (c) => {
    limit(`ask:${o.ip(c)}`, 120, 60_000); const r = await open(c.req.param("room")), a = await askRow(r.id, c.req.param("id")), x = (await company(r.id, a.company))!;
    return c.json({ room: r.id, now: clock(r), registryKey: vault.registryPublic(r.id), ask: a.entry, signature: a.signature, company: shown(r, x), used: a.declined || !!(await permitRow(r.id, a.id)) });
  });
  /** What the company sees while it waits. The number comes only after a phone opened this very ask. */
  api.get("/:room/asks/:id/answer", async (c) => {
    const { r, x } = await fromCompany(c, true), a = await askRow(r.id, c.req.param("id")); if (a.company !== x.id) throw bad(404, "Nobody asked with this code.");
    const p = await permitRow(r.id, a.id);
    return c.json({ now: clock(r), state: p ? "allowed" : a.declined ? "declined" : a.until < clock(r) ? "too old" : a.phone ? "opened" : "waiting", number: a.nonce && !p && !a.declined ? screenNumber(a.id, a.nonce) : null, permit: p && bundle(r, p) });
  });

  // ---- the owner's phone ----
  const E = "/:room/ev/:pack";
  api.post(`${E}/claim`, async (c) => {
    limit(`claim:${o.ip(c)}`, 30, 600_000);
    const r = await open(c.req.param("room")), pack = c.req.param("pack"), p = r.get(pack), b = await read(c, z.object({ key: KEY, proof: SIGNATURE, sale: z.string().max(40).optional() }));
    if (!p.agent) throw bad(409, "This battery cannot prove who it is, so it cannot be added.");
    if (!signedP256(b.key, `MOHAR-CLAIM:${JSON.stringify([r.id, pack, b.key])}`, b.proof)) throw bad(400, "The phone did not sign with its own key.");
    if (b.sale) {
      limit(`sale:${r.id}:${pack}`, 10, 600_000); sellable(r, pack);
      const x = await db.query(`DELETE FROM sales WHERE room = $1 AND pack = $2 AND code = $3 AND until > $4 RETURNING pack`, [r.id, pack, sha256(b.sale), clock(r)]);
      if (!x[0]) throw bad(403, "This sale code is used, too old, or wrong.");
      r.newPhone(pack);
    } else if (!vault.checkLink(r.id, r.linkFor(pack, "driver"), c.req.header("x-mohar-key"))) throw bad(403, "The card that came with this EV is needed. If a new card was made, the old one no longer works.");
    const gen = p.linkGen ?? 0, was = await ownerOf(r, pack);
    if (was?.key !== b.key) {
      const x = await db.query(`INSERT INTO owners (room, pack, key, gen, at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (room, pack) DO UPDATE SET key = excluded.key, gen = excluded.gen, at = excluded.at WHERE owners.gen < excluded.gen RETURNING pack`, [r.id, pack, b.key, gen, clock(r)]);
      if (!x[0]) throw bad(409, "Another phone holds this EV already. A new card or a sale code is needed to change that.");
      await endAll(r, pack, "The EV has a new phone or a new owner."); await db.query(`DELETE FROM sales WHERE room = $1 AND pack = $2`, [r.id, pack]);
      await note(r, "owner.phone", pack, { sale: !!b.sale, key: sha256(b.key).slice(0, 16) });
    }
    return c.json({ ok: true, registryKey: vault.registryPublic(r.id) });
  });
  const endAll = async (r: Room, pack: string, why: string) => (await db.query(`UPDATE permits SET ended = $3, why = $4 WHERE room = $1 AND pack = $2 AND ended IS NULL RETURNING id`, [r.id, pack, clock(r), why])).length;
  function sellable(r: Room, pack: string) {
    if (r.theft(pack)) throw bad(409, "This EV is reported stolen. It cannot be handed over.");
    if (!r.view(r.get(pack))?.released) throw bad(409, "A lender still has control over this EV. Pay the loan first, then you can hand it over.");
  }
  api.get(E, async (c) => {
    const { r, pack, key } = await fromOwner(c), p = r.get(pack), v = r.view(p), now = clock(r);
    const permits = (await db.query(`SELECT p.id, p.entry, p.spent, p.ended, p.why, c.id AS company, c.name, c.kind, c.status FROM permits p JOIN companies c ON c.room = p.room AND c.id = p.company WHERE p.room = $1 AND p.pack = $2 AND p.owner = $3`, [r.id, pack, key])).map((x) => {
      const t = JSON.parse(x.entry) as Permit, over = x.ended === null && t.until <= now;
      return { id: x.id, company: { id: x.company, name: x.name, kind: x.kind, status: x.status }, may: t.may, most: t.most, spent: x.spent, from: t.from, until: t.until, ended: over ? t.until : x.ended, why: over ? "Its time was over." : x.why };
    }).sort((a, b) => b.from - a.from);
    const uses = await db.query(`SELECT u.permit, u.at, u.what, u.amount, u.words, u.n, c.name FROM uses u JOIN companies c ON c.room = u.room AND c.id = u.company WHERE u.room = $1 AND u.pack = $2 AND u.permit = ANY($3) ORDER BY u.at DESC LIMIT 100`, [r.id, pack, permits.map((x) => x.id)]);
    const theft = r.theft(pack);
    return c.json({
      now, pack, machine: p.machine, on: v?.on ?? false, moving: p.speed > 0 && !!v?.on, charge: Math.round(p.soc), temperature: Math.round(p.temp), stolen: theft ? { no: theft.no, at: theft.at } : null,
      lender: v?.released ? null : { paidUntil: v?.creditUntil ?? 0, open: p.loan.principal - p.loan.paid, daysLate: Math.max(0, Math.floor((r.now - (v?.creditUntil ?? r.now)) / 86_400)), stopAt: v?.pauseAt || null, protected: (v?.protectedUntil ?? 0) > r.now },
      driverKey: vault.linkKey(r.id, r.linkFor(pack, "driver")), permits, uses,
    });
  });
  const opened = async (r: Room, key: string, id: string) => { const a = await askRow(r.id, id); if (a.until < clock(r)) throw bad(410, "This ask is too old. Ask the company for a new code."); if (a.declined || (await permitRow(r.id, id))) throw bad(409, "This ask was answered already."); if (a.phone && a.phone !== key) throw bad(409, "Another phone opened this ask. Ask the company for a new code."); return a; };
  api.post(`${E}/asks/:id/open`, async (c) => {
    const { r, key } = await fromOwner(c), id = c.req.param("id"), { nonce } = await read(c, z.object({ nonce: z.string().regex(/^[0-9a-f]{64}$/) })); await opened(r, key, id);
    if (!(await db.query(`UPDATE asks SET phone = $3, nonce = $4 WHERE room = $1 AND id = $2 AND (phone IS NULL OR phone = $3) RETURNING id`, [r.id, id, key, nonce]))[0]) throw bad(409, "Another phone opened this ask. Ask the company for a new code.");
    return c.json({ ok: true });
  });
  api.post(`${E}/asks/:id/no`, async (c) => { const { r, key } = await fromOwner(c), id = c.req.param("id"); await opened(r, key, id); await db.query(`UPDATE asks SET declined = true, phone = $3 WHERE room = $1 AND id = $2`, [r.id, id, key]); return c.json({ ok: true }); });
  api.post(`${E}/permits`, async (c) => {
    const { r, pack, key } = await fromOwner(c), b = await read(c, z.object({ permit: z.string().max(1000), signature: SIGNATURE })), p = text(PERMIT, b.permit), now = clock(r);
    if (!signedP256(key, `MOHAR-PERMIT:${b.permit}`, b.signature)) throw bad(400, "The phone did not sign this permit.");
    const a = await opened(r, key, p.id), ask = JSON.parse(a.entry) as Ask, x = (await company(r.id, a.company))!;
    if (a.phone !== key) throw bad(409, "Open the ask on this phone first.");
    if (x.status !== "checked") throw bad(403, "The registry does not vouch for this company.");
    if (p.room !== r.id || p.pack !== pack || p.company !== x.id || p.name !== x.name || p.companyKey !== x.key) throw bad(400, "This permit names another EV or another company.");
    if (!ask.needs.every((i) => p.may.includes(i)) || !p.may.every((i) => ask.needs.includes(i) || ask.wants.includes(i))) throw bad(400, "This permit does not fit the ask.");
    if (Math.abs(p.from - now) > ASK_SECONDS || p.until <= now || p.until - p.from > ask.hours * 3600 || p.most > ask.most || p.may.includes("charge") !== p.most > 0) throw bad(400, "The time or the money does not fit the ask.");
    // The database allows one open permit for each company. The new one is left out here, so a request that arrives twice cannot end it.
    await db.query(`UPDATE permits SET ended = $4, why = 'A newer permit replaced it.' WHERE room = $1 AND pack = $2 AND company = $3 AND ended IS NULL AND id <> $5`, [r.id, pack, x.id, now, p.id]);
    if (!(await db.query(`INSERT INTO permits (room, id, pack, company, owner, entry, signature) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`, [r.id, p.id, pack, x.id, key, b.permit, b.signature]))[0]) throw bad(409, "This ask was answered already.");
    await note(r, "company.permit", pack, { proof: sha256(b.permit).slice(0, 16) });
    return c.json({ ok: true });
  });
  api.post(`${E}/permits/:id/end`, async (c) => {
    const { r, pack } = await fromOwner(c), x = (await db.query(`UPDATE permits SET ended = $4, why = 'You ended it.' WHERE room = $1 AND pack = $2 AND id = $3 AND ended IS NULL RETURNING id`, [r.id, pack, c.req.param("id"), clock(r)]))[0];
    if (x) await note(r, "company.ended", pack, { proof: sha256(String(x.id)).slice(0, 16) });
    return c.json({ ok: true });
  });
  api.post(`${E}/end-all`, async (c) => { const { r, pack } = await fromOwner(c), n = await endAll(r, pack, "You ended it."); if (n) await note(r, "company.ended", pack, { permits: n }); return c.json({ ended: n }); });
  /** The seller makes a code, the buyer's phone uses it once. Nothing changes until then. */
  api.post(`${E}/sell`, async (c) => {
    const { r, pack } = await fromOwner(c); limit(`sell:${r.id}:${pack}`, 10, 600_000); sellable(r, pack);
    const code = randomBytes(15).toString("base64url"), until = clock(r) + SALE_SECONDS;
    await db.query(`INSERT INTO sales (room, pack, code, until) VALUES ($1,$2,$3,$4) ON CONFLICT (room, pack) DO UPDATE SET code = excluded.code, until = excluded.until`, [r.id, pack, sha256(code), until]);
    return c.json({ path: `/my#room=${r.id}&pack=${pack}&sale=${code}`, until });
  });

  // ---- the company uses a permit ----
  /** Everything has to be true at this moment, not only when the permit was made. */
  async function use(c: Context, item: Item) {
    const { r, x } = await fromCompany(c), id = c.req.param("id")!, row = await permitRow(r.id, id); if (!row || row.company !== x.id) throw bad(404, "No such permit.");
    if (!signedP256(row.owner, `MOHAR-PERMIT:${row.entry}`, row.signature)) throw bad(403, "The owner did not sign this permit.");
    const p = text(PERMIT, row.entry), now = clock(r);
    if (p.id !== id || p.room !== r.id || p.pack !== row.pack || p.company !== x.id || p.companyKey !== x.key) throw bad(403, "This permit belongs to something else.");
    if (row.ended !== null) throw bad(403, row.why === "You ended it." ? "The owner ended this permit." : row.why ?? "This permit has ended.");
    if (p.until <= now) throw bad(403, "The time of this permit is over.");
    if ((await ownerOf(r, row.pack))?.key !== row.owner) throw bad(403, "The owner's phone was replaced. Ask again.");
    if (!p.may.includes(item)) throw bad(403, "The owner did not allow this.");
    return { r, x, p, row, now };
  }
  type Used = Awaited<ReturnType<typeof use>>;
  /** Reads within one minute are one line for the owner, with a count. */
  const seen = (u: Used, what: Item) => db.query(`INSERT INTO uses (room, permit, ref, pack, company, at, what) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (room, permit, ref) DO UPDATE SET n = uses.n + 1`, [u.r.id, u.p.id, `~${what}~${Math.floor(u.now / 60)}`, u.p.pack, u.x.id, u.now, what]);
  const P = "/:room/permits/:id";
  api.get(P, async (c) => { const { r, x } = await fromCompany(c), row = await permitRow(r.id, c.req.param("id")); if (!row || row.company !== x.id) throw bad(404, "No such permit."); return c.json(bundle(r, row)); });
  api.get(`${P}/live`, async (c) => { const u = await use(c, "live"), p = u.r.get(u.p.pack); await seen(u, "live"); return c.json({ now: u.now, charge: Math.round(p.soc), temperature: Math.round(p.temp), charging: p.charging, power: !!u.r.view(p)?.on }); });
  api.get(`${P}/history`, async (c) => {
    const u = await use(c, "history"); await seen(u, "history");
    return c.json({ now: u.now, battery: u.r.passport(u.p.pack, randomBytes(32)), service: await db.query(`SELECT u.at, u.words, c.name AS by FROM uses u JOIN companies c ON c.room = u.room AND c.id = u.company WHERE u.room = $1 AND u.pack = $2 AND u.what = 'service' ORDER BY u.at DESC LIMIT 50`, [u.r.id, u.p.pack]) });
  });
  api.get(`${P}/theft`, async (c) => { const u = await use(c, "theft"); await seen(u, "theft"); return c.json({ now: u.now, cases: u.r.thefts.filter((t) => t.pack === u.p.pack).map((t) => ({ no: t.no, reportedAt: t.at, policeNumber: t.fir, backAt: t.backAt })) }); });
  api.get(`${P}/loan`, async (c) => { const u = await use(c, "loan"), p = u.r.get(u.p.pack), v = u.r.view(p)!; await seen(u, "loan"); return c.json({ now: u.now, closed: v.released, open: v.released ? 0 : p.loan.principal - p.loan.paid, paidUntil: v.released ? null : v.creditUntil, daysLate: v.released ? 0 : Math.max(0, Math.floor((u.r.now - v.creditUntil) / 86_400)) }); });
  /** The limit and the use are one statement. Two calls at the same moment cannot spend the same money, and the same reference counts once. */
  api.post(`${P}/charge`, async (c) => {
    const u = await use(c, "charge"), b = await read(c, z.object({ ref: REF, amount: z.number().int().min(100).max(MOST_MONEY) }));
    if (u.r.theft(u.p.pack)) throw bad(403, "This EV is reported stolen. Do not charge it.");
    const before = async () => (await db.query(`SELECT amount FROM uses WHERE room = $1 AND permit = $2 AND ref = $3`, [u.r.id, u.p.id, b.ref]))[0], again = async () => c.json({ already: true, left: u.p.most - (await permitRow(u.r.id, u.p.id))!.spent });
    if (await before()) return again();
    let x;
    try {
      x = await db.query(`WITH m AS (UPDATE permits SET spent = spent + $6 WHERE room = $1 AND id = $2 AND ended IS NULL AND spent + $6 <= $8 RETURNING spent), i AS (INSERT INTO uses (room, permit, ref, pack, company, at, what, amount) SELECT $1, $2, $3, $4, $5, $7, 'charge', $6 FROM m) SELECT spent FROM m`, [u.r.id, u.p.id, b.ref, u.p.pack, u.x.id, b.amount, u.now, u.p.most]);
    } catch (e) { if (await before()) return again(); throw e; }
    if (!x[0]) throw bad(403, `This is more than the owner allowed. ₹${((u.p.most - (await permitRow(u.r.id, u.p.id))!.spent) / 100).toLocaleString("en-IN")} is left.`);
    await note(u.r, "company.charge", u.p.pack, { proof: sha256(`${u.p.id}:${b.ref}`).slice(0, 16) });
    return c.json({ already: false, left: u.p.most - x[0].spent });
  });
  for (const what of ["service", "notice"] as const)
    api.post(`${P}/${what}`, async (c) => {
      const u = await use(c, what), b = await read(c, z.object({ ref: REF, words: z.string().trim().min(3).max(240) })); limit(`words:${u.r.id}:${u.p.id}`, 10, 3_600_000);
      const x = await db.query(`INSERT INTO uses (room, permit, ref, pack, company, at, what, words) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING ref`, [u.r.id, u.p.id, b.ref, u.p.pack, u.x.id, u.now, what, b.words]);
      if (x[0]) await note(u.r, `company.${what}`, u.p.pack, { proof: sha256(`${u.p.id}:${b.ref}:${b.words}`).slice(0, 16) });
      return c.json({ already: !x[0] });
    });
  api.onError((e, c) => {
    const status = e instanceof HTTPException || e instanceof RoomError ? e.status : 500; if (status === 500) console.error(e);
    return c.json({ error: status === 500 ? "Something went wrong on our side." : e.message, now: real() }, status as 400); // the time helps a phone whose clock is wrong
  });
  return api;
}
