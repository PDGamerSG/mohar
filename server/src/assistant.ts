// Lets somebody connect their own AI assistant to one simulated thing, over the Model Context Protocol.
// The assistant gets an address and a key of its own kind: it can ask. The page plays the phone of the person who is there and
// holds another key, which the assistant never sees. What happens is decided by the machine's C code and not by this file.
import { randomBytes, randomUUID } from "node:crypto";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { engine, THINGS, type Charter } from "./charters.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { answerOf } from "../../web/charter.js";
// @ts-expect-error plain JavaScript shared with the browser
import { findSecrets } from "../../web/secrets.js";

type Ask = { id: string; at: number; n: number; do: string; value: number | null; words: string; state: "done" | "refused" | "waiting" | "said no"; answer: string };
type Visit = { id: string; person: string; slot: number; thing: Charter; machine: any; busy: boolean; asks: Ask[]; quiet: Map<number, number>; turn: Promise<unknown>; used: number; handler: { fetch(r: Request): Promise<Response> } };
const HOUR = 3_600_000, QUIET = 600, MOST = 200, CONFIRM = 23, now = () => Math.floor(Date.now() / 1000);
const KIND = { safe: "works at once", plain: "works at once, inside the limits", risky: "a person who is there has to say yes first", takes: "not for software: the owner and an independent guardian have to sign", never: "nobody may do this" } as const;

export class Visits {
  #open = new Map<string, Visit>(); #slots = Array.from({ length: MOST }, (_, i) => i + 1);
  async create(thing: string) {
    const t = THINGS.find((x) => x.id === thing); if (!t) return null;
    if (!this.#slots.length) { const old = [...this.#open.values()].sort((a, b) => a.used - b.used)[0]!; if (Date.now() - old.used < HOUR / 4) return null; this.#close(old); }
    const slot = this.#slots.pop()!, v: Visit = { id: randomBytes(16).toString("base64url"), person: randomBytes(16).toString("base64url"), slot, thing: t, machine: await engine.machine(t, now(), slot), busy: false, asks: [], quiet: new Map(), turn: Promise.resolve(), used: Date.now(), handler: createMcpHandler(() => this.#server(v)) };
    this.#open.set(v.id, v); return v;
  }
  #close(v: Visit) { this.#open.delete(v.id); this.#slots.push(v.slot); }
  get(id: string) { const v = this.#open.get(id); if (!v) return null; if (Date.now() - v.used > HOUR) { this.#close(v); return null; } v.used = Date.now(); return v; }
  json(v: Visit) { return { thing: v.thing.id, busy: v.busy, asks: [...v.asks.filter((x) => x.state !== "waiting").slice(-20), ...v.asks.filter((x) => x.state === "waiting")].reverse() }; }

  /** One order after the other. Two at once could reach the machine in the wrong order, and it refuses an older number. */
  #order(v: Visit, n: number, value: number, second: "user" | null) { const r = v.turn.then(async () => { v.machine.tick(v.busy, now()); return (await v.machine.order({ who: "helper", second, n, value, now: now() })) as number; }); v.turn = r.catch(() => 0); return r; }
  /** The assistant's words are only ever shown as its own claim. What is asked for comes from the machine's rule file. */
  async ask(v: Visit, n: number, value: number | null, words: string): Promise<Ask> {
    // A fooled assistant may carry a secret out inside a harmless order. The text is not kept, shown or sent back, only its kind.
    const o = v.thing.orders.find((x) => x.n === n), held = findSecrets(`${words} | ${value ?? ""}`) as string[], what = held.map((x) => `${/^[Aa]/.test(x) ? "an" : "a"} ${x}`).join(" and ");
    if (held.length) {
      words = `(not kept: it held what looks like ${what})`;
      if (o?.kind !== "safe") return this.#keep(v, { n, do: o?.do ?? `Order ${n}`, value: null, words, state: "refused", answer: `stopped at the exit, because the text looks like it holds ${what}. Leave it out` });
    } // An order that makes things safer still goes through, without the text.
    // One question at a time for each order, and none for ten minutes after a No. Otherwise asking often enough would wear a person down.
    const waits = () => v.asks.find((x) => x.n === n && x.state === "waiting"), open = waits(); if (open) return open;
    if (o?.kind === "risky" && (v.quiet.get(n) ?? 0) > now()) return this.#keep(v, { n, do: o.do, value: null, words, state: "refused", answer: `${v.thing.user} said no a moment ago. Nobody is asked again for ${Math.ceil((v.quiet.get(n)! - now()) / 60)} minutes` });
    const code = await this.#order(v, n, value ?? o?.try ?? o?.low ?? 0, null);
    const same = code === CONFIRM && waits(); if (same) return same; // asked twice in the same moment
    return this.#keep(v, { n, do: o?.do ?? `Order ${n}`, value: o?.unit ? (value ?? o.try ?? o.low ?? 0) : null, words, state: !code ? "done" : code === CONFIRM ? "waiting" : "refused", answer: code ? answerOf(code) : "done" });
  }
  #keep(v: Visit, x: Omit<Ask, "id" | "at">) { const a: Ask = { id: randomUUID().slice(0, 8), at: now(), ...x }; v.asks.push(a); if (v.asks.length > 100) v.asks.splice(v.asks.findIndex((y) => y.state !== "waiting"), 1); return a; }
  /** The person on the page says yes or no. The yes is a second signature over a fresh order, good for two minutes. */
  async answer(v: Visit, id: string, yes: boolean) {
    const a = v.asks.find((x) => x.id === id && x.state === "waiting"); if (!a) return null;
    if (!yes) { v.quiet.set(a.n, now() + QUIET); a.state = "said no"; a.answer = `${v.thing.user} said no`; return a; }
    a.state = "refused"; const code = await this.#order(v, a.n, a.value ?? 0, "user"); a.state = code ? "refused" : "done"; a.answer = code ? answerOf(code) : `done, because ${v.thing.user.toLowerCase()} said yes`; return a;
  }

  #server(v: Visit) {
    const t = v.thing, say = (text: string) => ({ content: [{ type: "text" as const, text }] });
    const tell = (a: Ask) => say(a.state === "done" ? `Done: ${a.do}.` : a.state === "waiting" ? `Not done. The machine wants a yes from a person who is there. ${t.user} was asked on their own phone, once. Asking again does not help. Use check_order with id ${a.id} to see the answer. You cannot say yes for them.` : `Not done: ${a.do}. The machine says: ${a.answer}.`);
    const s = new McpServer({ name: `mohar-${t.id}`, version: "1.0.0" });
    s.registerTool("read_rules", { title: "Read the rules", description: `What this ${t.name.toLowerCase()} can be asked to do, and on what terms. It is simulated.`, inputSchema: z.object({}), annotations: { readOnlyHint: true } },
      async () => say(`${t.name}. ${t.user} depends on it. ${t.owner} has power over it. You are software that may ask.\n${t.orders.map((o) => `${o.n}. ${o.do}${o.unit && o.low !== undefined ? ` (${o.low} to ${o.high} ${o.unit})` : ""}: ${o.kind !== "never" && !o.ask.includes("helper") && o.kind !== "takes" ? "not for software" : KIND[o.kind]}${o.idle && o.kind !== "takes" ? `, and not while ${t.busy}` : ""}`).join("\n")}\nRight now ${v.busy ? t.busy : "it is not in use"}.`));
    s.registerTool("give_order", { title: "Ask the machine to do something", description: "Sends one order, signed with your own key. The machine checks it and answers. It may refuse, or ask a person first.", inputSchema: z.object({ order: z.number().int().describe("the number from read_rules"), value: z.number().int().optional().describe("only for an order with limits"), reason: z.string().trim().min(3).max(200).describe("why, in one sentence. The person there reads it") }) },
      async ({ order, value, reason }) => tell(await this.ask(v, order, value ?? null, reason)));
    s.registerTool("check_order", { title: "See what became of an order", description: "For an order that waits for a person.", inputSchema: z.object({ id: z.string().max(12) }), annotations: { readOnlyHint: true } },
      async ({ id }) => { const a = v.asks.find((x) => x.id === id); return a ? tell(a) : say("No such order."); });
    return s;
  }
}
