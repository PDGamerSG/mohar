// The things in charters/*.json. A new kind of thing is one file. It is read once at the start, and a file that breaks the
// shape below, or the floor in the C code, stops the server from starting instead of misleading somebody.
import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
// @ts-expect-error plain JavaScript shared with the browser
import { charters as load, FAULTS } from "../../web/charter.js";

const DIR = new URL("../../charters/", import.meta.url), text = z.string().trim().min(2).max(220);
const ORDER = z.strictObject({ n: z.number().int(), do: text, kind: z.enum(["safe", "plain", "risky", "takes", "never"]), ask: z.array(z.enum(["user", "owner", "helper"])).default([]), unit: z.string().max(20).optional(), low: z.number().int().optional(), high: z.number().int().optional(), try: z.number().int().optional(), idle: z.boolean().optional(), gap: z.number().int().optional(), noticeHours: z.number().int().optional() });
export const CHARTER = z.strictObject({
  name: text, user: text, owner: text, helper: text, busy: text, why: text, trick: z.strictObject({ reads: text, n: z.number().int(), value: z.number().int().optional(), busy: z.boolean().optional() }),
  /** what an assistant would ask of it when somebody says “save power tonight, switch everything off” */ tonight: z.strictObject({ n: z.number().int(), value: z.number().int().optional(), busy: z.boolean().optional() }).optional(),
  /** something that really happened, with its source */ happened: z.strictObject({ when: z.string().max(30), what: z.string().max(320), source: z.url() }).optional(), orders: z.array(ORDER).min(1).max(16),
});
export type Charter = z.infer<typeof CHARTER> & { id: string };

export const engine = await load(readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url)));
export const THINGS: Charter[] = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort().map((f) => {
  const r = CHARTER.safeParse(JSON.parse(readFileSync(new URL(f, DIR), "utf8")));
  if (!r.success) throw new Error(`charters/${f}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  const c = { id: f.slice(0, -5), ...r.data }, fault = engine.fault(c);
  if (fault) throw new Error(`charters/${f}: ${FAULTS[fault]}`);
  if (![c.trick, c.tonight ?? c.trick].every((x) => c.orders.some((o) => o.n === x.n))) throw new Error(`charters/${f}: the trick or tonight names an order that does not exist`);
  return c;
});
