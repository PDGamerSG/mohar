// The public API, version 1: what a lender's own software calls instead of pressing buttons in the console.
// It goes through the same rules, the same guardian and the same battery as the console. There is no shortcut here.
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Room } from "./room.ts";
import { loanRoutes, type Loans } from "./loans.ts";
import type { AuditEntry, Store } from "./store.ts";
import type { Vault } from "./vault.ts";
import { by } from "./who.ts";

/** Log entries an outside system may read. Sealed tokens, places and drivers' own words stay out. */
const FEED: Record<string, string> = {
  "decision.allowed": "request.allowed", "decision.refused": "request.refused", "guardian.signed": "guardian.signed", "guardian.refused": "guardian.refused", "desk.agreed": "guardian.agreed", "desk.refused": "guardian.refused",
  "theft.reported": "theft.reported", "theft.found": "theft.found", "bank.claimed": "payment.stuck", "cash.taken": "cash.taken",
  "appeal.opened": "appeal.opened", "appeal.ruled": "appeal.decided", "payment.captured": "payment.received", compensation: "compensation.owed", "pack.event": "machine.event", "machine.declared": "machine.declared",
};
type Row = { rule: string; ok: boolean; detail: string };
const small = (kind: string, d: any) =>
  kind === "pack.event" ? { event: d.event, result: d.result } : kind === "payment.captured" ? { amount: d.amount } : kind === "compensation" ? { amount: d.amount, why: d.why } : kind === "appeal.opened" ? { reason: d.reason, protects: d.protects }
  : kind === "theft.reported" || kind === "theft.found" ? { case: d.no } : kind === "bank.claimed" || kind === "cash.taken" ? { amount: d.amount } : kind === "appeal.ruled" ? { favour: d.favour } : kind === "machine.declared" ? { title: d.title, profileHash: d.hash } : { action: d.action, ...(d.checks && { failed: (d.checks as Row[]).filter((c) => !c.ok).map((c) => c.rule) }) };

export const apiKey = (vault: Vault, room: string) => `mohar_test_${room}_${vault.linkKey(room, "api")}`;

/** For an insurer, an auditor or a dashboard: it can read and can never ask for a stop. */
export const eventsKey = (vault: Vault, room: string) => `mohar_read_${room}_${vault.linkKey(room, "events")}`;

export function publicApi(o: { vault: Vault; db: Store; loans: Loans; before: (r: Room, machine: string) => Promise<void>; open: (room: string) => Promise<Room>; limit: (key: string, max: number, ms: number) => void }) {
  const api = new Hono();
  // The lender's own software is somebody too: what it changes is logged under "API".
  api.use(async (c, next) => (c.req.method === "GET" ? next() : by(/^Bearer mohar_test_([a-z2-9]{10})_/.exec(c.req.header("authorization") ?? "")?.[1] ?? "", "API", next)));
  const room = async (c: Context) => {
    const m = /^Bearer mohar_(test|read)_([a-z2-9]{10})_([\w-]{24})$/.exec(c.req.header("authorization") ?? "");
    if (!m || !o.vault.checkLink(m[2]!, m[1] === "read" ? "events" : "api", m[3])) throw new HTTPException(401, { message: "Send your test key: Authorization: Bearer mohar_test_…" });
    if (m[1] === "read" && c.req.method !== "GET") throw new HTTPException(403, { message: "This key can only read." });
    o.limit(`api:${m[2]}`, 120, 60_000);
    return o.open(m[2]!);
  };
  // A key that can only read sees the loans without the drivers' names.
  api.route("/loans", loanRoutes({ loans: o.loans, before: o.before, db: o.db, limit: o.limit, door: async (c) => ({ room: await room(c), names: !c.req.header("authorization")!.startsWith("Bearer mohar_read_") }) }));
  const machine = (r: Room, id: string) => {
    const p = r.packJson(r.get(id)), a = p.agent;
    return { id: p.id, type: p.machine, title: p.custom?.title ?? null, online: p.online, power: p.on ? (a?.limited ? "reduced" : "on") : "off", paidUntil: a?.creditUntil ?? null, due: p.due, stopAt: a?.pauseAt || null, reduceAt: a?.limpAt || null, chargingBlocked: a?.noCharge ?? false, blockChargingAt: a?.chargeAt || null, waitingBecause: p.waits || null, protected: p.protectedFor, profile: p.kind === "legacy" ? null : p.profile };
  };
  const done = (c: Context, r: { ok: boolean; checks: Row[]; delivery: string | null }, now: object) => {
    const failed = r.checks.filter((x) => !x.ok), waiting = failed.length === 1 && failed[0]!.rule.includes("guardian's desk");
    return c.json({ status: r.ok ? "accepted" : waiting ? "waiting_for_guardian" : "refused", delivery: r.delivery, checks: r.checks, machine: now }, r.ok ? 200 : waiting ? 202 : 422);
  };
  api.get("/machines", async (c) => { const r = await room(c); return c.json({ now: r.now, machines: [...r.packs.keys()].map((id) => machine(r, id)) }); });
  api.get("/machines/:id", async (c) => { const r = await room(c); return c.json(machine(r, c.req.param("id"))); });
  api.post("/machines/:id/limit", async (c) => {
    const r = await room(c), b = z.object({ type: z.enum(["stop", "reduce", "block_charging"]) }).safeParse(await c.req.json().catch(() => ({}))), id = c.req.param("id");
    if (!b.success) throw new HTTPException(400, { message: 'Send {"type":"block_charging"}, {"type":"reduce"} or {"type":"stop"}.' });
    const x = r.restrict(id, ({ stop: "SCHEDULE_PAUSE", reduce: "LIMP", block_charging: "NO_CHARGE" } as const)[b.data.type]);
    return done(c, x, machine(r, id));
  });
  api.get("/cases", async (c) => c.json((await room(c)).registerJson()));
  api.delete("/machines/:id/limit", async (c) => { const r = await room(c), id = c.req.param("id"), x = r.lift(id, "Lifted over the API."); return done(c, x, machine(r, id)); });
  // A feed to read, not a webhook: the server never calls an address somebody typed in. Each page is signed, so it can be stored as proof.
  api.get("/events", async (c) => {
    const r = await room(c), after = Math.max(0, Math.floor(Number(c.req.query("after") ?? 0)) || 0), events = [];
    let last = after;
    for (const row of r.audit.rows.slice(after)) {
      const e = JSON.parse(row.entry) as AuditEntry; last = e.seq;
      if (e.pack && FEED[e.kind]) events.push({ id: e.seq, at: e.at, type: FEED[e.kind], machine: e.pack, data: small(e.kind, e.data) });
      if (events.length === 100) break;
    }
    const text = JSON.stringify({ events, next: last });
    c.header("Mohar-Signature", o.vault.signFeed(r.id, text).toString("hex")); c.header("Mohar-Public-Key", o.vault.auditPublic(r.id).toString("hex"));
    return c.body(text, 200, { "Content-Type": "application/json" });
  });
  return api;
}
