// Postgres in production, the same SQL on an embedded Postgres (PGlite) for local runs and tests.
import { mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { who } from "./who.ts";

type Rows = Record<string, any>[];
export interface Store {
  query(sql: string, params?: unknown[]): Promise<Rows>;
  close(): Promise<void>;
  kind: string;
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (id text PRIMARY KEY, updated_at timestamptz NOT NULL DEFAULT now(), snapshot text NOT NULL);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS audit (room text NOT NULL, seq int NOT NULL, entry text NOT NULL, hash text NOT NULL, PRIMARY KEY (room, seq));
CREATE TABLE IF NOT EXISTS payments (
  order_id text PRIMARY KEY, provider text NOT NULL, room text NOT NULL, pack text NOT NULL, amount int NOT NULL, channel text NOT NULL,
  payment_id text UNIQUE, status text NOT NULL DEFAULT 'created', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS loans (
  room text NOT NULL, id text NOT NULL, machine text NOT NULL, driver text NOT NULL, total int NOT NULL, instalment int NOT NULL, every text NOT NULL, first_due text NOT NULL,
  paid int NOT NULL, CHECK (paid BETWEEN 0 AND total), PRIMARY KEY (room, id));
CREATE UNIQUE INDEX IF NOT EXISTS one_open_loan_per_machine ON loans (room, machine) WHERE paid < total;
CREATE TABLE IF NOT EXISTS loan_payments (room text NOT NULL, ref text NOT NULL, loan text NOT NULL, amount int NOT NULL, at int NOT NULL, PRIMARY KEY (room, ref));
CREATE TABLE IF NOT EXISTS shared_members (room text PRIMARY KEY, register text NOT NULL);
CREATE INDEX IF NOT EXISTS shared_members_of ON shared_members (register);
CREATE TABLE IF NOT EXISTS shared_invites (code text PRIMARY KEY, register text NOT NULL, until int NOT NULL);
CREATE TABLE IF NOT EXISTS shared_held (register text NOT NULL, machine text NOT NULL, room text NOT NULL, at int NOT NULL, PRIMARY KEY (register, machine));
CREATE TABLE IF NOT EXISTS shared_asks (register text NOT NULL, machine text NOT NULL, holder text NOT NULL, asker text NOT NULL, at int NOT NULL, answer text, PRIMARY KEY (register, machine, holder, asker));
CREATE TABLE IF NOT EXISTS companies (room text NOT NULL, id text NOT NULL, name text NOT NULL, looks text NOT NULL, kind text NOT NULL, key text NOT NULL, status text NOT NULL, at int NOT NULL, PRIMARY KEY (room, id), UNIQUE (room, looks));
CREATE TABLE IF NOT EXISTS owners (room text NOT NULL, pack text NOT NULL, key text NOT NULL, gen int NOT NULL, at int NOT NULL, PRIMARY KEY (room, pack));
CREATE TABLE IF NOT EXISTS sales (room text NOT NULL, pack text NOT NULL, code text NOT NULL, until int NOT NULL, PRIMARY KEY (room, pack));
CREATE TABLE IF NOT EXISTS asks (room text NOT NULL, id text NOT NULL, company text NOT NULL, entry text NOT NULL, signature text NOT NULL, until int NOT NULL, phone text, nonce text, declined boolean NOT NULL DEFAULT false, PRIMARY KEY (room, id));
CREATE TABLE IF NOT EXISTS permits (
  room text NOT NULL, id text NOT NULL, pack text NOT NULL, company text NOT NULL, owner text NOT NULL, entry text NOT NULL, signature text NOT NULL,
  spent int NOT NULL DEFAULT 0, ended int, why text, PRIMARY KEY (room, id));
CREATE INDEX IF NOT EXISTS permits_of ON permits (room, pack);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_permit_per_company ON permits (room, pack, company) WHERE ended IS NULL;
CREATE TABLE IF NOT EXISTS uses (
  room text NOT NULL, permit text NOT NULL, ref text NOT NULL, pack text NOT NULL, company text NOT NULL, at int NOT NULL, what text NOT NULL, amount int, words text, n int NOT NULL DEFAULT 1, PRIMARY KEY (room, permit, ref));
CREATE INDEX IF NOT EXISTS uses_of ON uses (room, pack, at);
CREATE TABLE IF NOT EXISTS staff (
  room text NOT NULL, id text NOT NULL, name text NOT NULL, looks text NOT NULL, role text NOT NULL, key text, status text NOT NULL, at int NOT NULL, seen int, code text, code_until int, first boolean, PRIMARY KEY (room, id), UNIQUE (room, looks), UNIQUE (room, first));`;

export async function openStore(url = process.env.DATABASE_URL, dir = process.env.DATA_DIR): Promise<Store> {
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 8, ssl: /localhost|127\.0\.0\.1|sslmode=disable|\.internal/.test(url) || !/\./.test(new URL(url).hostname) ? false : { rejectUnauthorized: true } });
    pool.on("error", (e) => console.error("postgres:", e.message));
    // Two servers can start at the same moment. One waits for the other, because Postgres can fail if both create a table.
    await pool.query(`SELECT pg_advisory_xact_lock(6647);${SCHEMA}`);
    return { kind: "postgres", query: async (s, p) => (await pool.query(s, p as any[])).rows, close: () => pool.end() };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) mkdirSync(dir, { recursive: true }); // PGlite makes only the last folder of the path
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.exec(SCHEMA);
  return { kind: dir ? "embedded postgres (file)" : "embedded postgres (memory)", query: async (s, p) => (await db.query(s, p as any[])).rows as Rows, close: () => db.close() };
}

export type AuditEntry = { seq: number; at: number; kind: string; pack: string | null; /** the how-manieth entry about this battery */ n?: number; data: unknown; /** the member of staff, or the lender's software, who caused it */ who?: string; salt: string };
export type AuditRow = { entry: string; hash: string };
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const link = (prev: string, entry: string) => sha256(prev + sha256(entry));
/** What the battery, the guardian and the rules did in answer to a person is not that person's work, so it carries no name. */
const OTHERS = /^(pack|guardian|desk|station|promise)\.|^(alert|notice|compensation|radio)$/;
/** Append-only log. hash = SHA-256(previous hash + SHA-256(entry)), so no entry can change quietly, and an entry about
 *  another driver can be replaced by its digest without breaking the chain. The salt stops anyone guessing what it said. */
export class AuditLog {
  rows: AuditRow[] = [];
  readonly #room: string;
  constructor(room: string) { this.#room = room; }
  #unsaved = 0;
  #about = new Map<string, number>();
  /** Where to find one battery's entries, and which payments were counted, so nobody has to read the whole log for it. */
  #of = new Map<string, number[]>(); #paid = new Set<string>();
  #index(e: AuditEntry, row: number) { if (e.pack) { const l = this.#of.get(e.pack); if (l) l.push(row); else this.#of.set(e.pack, [row]); } if (e.kind === "payment.captured") this.#paid.add((e.data as { ref: string }).ref); }
  /** Everything about one battery, oldest first. */
  entries(pack: string): AuditEntry[] { return (this.#of.get(pack) ?? []).map((i) => JSON.parse(this.rows[i]!.entry)); }
  /** The newest entries of one kind about one battery, oldest first. */
  latest(pack: string, kind: string, most: number): AuditEntry[] { const out: AuditEntry[] = [], l = this.#of.get(pack) ?? []; for (let i = l.length - 1; i >= 0 && out.length < most; i--) { const { entry } = this.rows[l[i]!]!; if (entry.includes(`"kind":"${kind}"`)) { const e = JSON.parse(entry) as AuditEntry; if (e.kind === kind) out.unshift(e); } } return out; }
  paid(ref: string) { return this.#paid.has(ref); }
  /** How many entries concern this battery. They are numbered, so leaving one out shows. */
  about(pack: string) { return this.#about.get(pack) ?? 0; }
  get head() { return this.rows.at(-1)?.hash ?? "0".repeat(64); }
  add(at: number, kind: string, pack: string | null, data: unknown) {
    const n = pack ? this.about(pack) + 1 : undefined;
    if (pack) this.#about.set(pack, n!);
    const person = OTHERS.test(kind) ? null : who(this.#room), e: AuditEntry = { seq: this.rows.length + 1, at, kind, pack, n, data, ...(person && { who: person }), salt: randomBytes(8).toString("hex") }, entry = JSON.stringify(e);
    this.#index(e, this.rows.length);
    this.rows.push({ entry, hash: link(this.head, entry) });
  }
  verify() { return verifyChain(this.rows); }
  async flush(db: Store, room: string) {
    const from = this.#unsaved, batch = this.rows.slice(from);
    if (!batch.length) return;
    await db.query(
      `INSERT INTO audit (room, seq, entry, hash) SELECT $1, s, e, h FROM unnest($2::int[], $3::text[], $4::text[]) AS t(s, e, h) ON CONFLICT DO NOTHING`,
      [room, batch.map((_, i) => from + i + 1), batch.map((r) => r.entry), batch.map((r) => r.hash)]);
    this.#unsaved = from + batch.length;
  }
  static async load(db: Store, room: string) {
    const log = new AuditLog(room);
    log.rows = (await db.query(`SELECT entry, hash FROM audit WHERE room = $1 ORDER BY seq`, [room])) as AuditRow[];
    log.#unsaved = log.rows.length;
    for (const [i, r] of log.rows.entries()) { const e = JSON.parse(r.entry) as AuditEntry; log.#index(e, i); if (e.pack && e.n) log.#about.set(e.pack, e.n); }
    return log;
  }
}
export function verifyChain(rows: AuditRow[]): { ok: boolean; entries: number; brokenAt: number | null } {
  let prev = "0".repeat(64);
  for (const [i, r] of rows.entries()) {
    const e = JSON.parse(r.entry) as AuditEntry;
    if (e.seq !== i + 1 || link(prev, r.entry) !== r.hash) return { ok: false, entries: rows.length, brokenAt: i + 1 };
    prev = r.hash;
  }
  return { ok: true, entries: rows.length, brokenAt: null };
}
