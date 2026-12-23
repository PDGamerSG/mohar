import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

const kept: Record<string, string> = {}, real = globalThis.fetch;
(globalThis as any).localStorage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } };
globalThis.fetch = (async (u: any, o: any) => (u === "/agent.wasm" ? new Response(readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url))) : real(u, o))) as typeof fetch;
// @ts-expect-error plain JavaScript shared with the browser
const { connect } = await import("../../web/near.js");

test("live data: open on an ordinary battery, closed on ours, and readable by the driver's phone alone", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const go = async (path: string, body?: unknown, key = "") => { const r = await s.app.request(path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-mohar-key": key }, ...(body !== undefined && { body: JSON.stringify(body) }) }), j = (await r.json()) as any; if (!r.ok) throw new Error(j.error); return j; };
  const f = await go("/api/rooms", {}), R = `/api/rooms/${f.room}`, id = "DL-ER-0412", radio = `${R}/radio/${id}`, key = (await go(`${R}/packs/${id}/driver-link`, {}, f.consoleKey)).key;
  assert.ok((await go(`${R}/radio/DL-ER-0430/data`)).open.charge > 0); assert.deepEqual(await go(`${radio}/data`), { open: null, sealed: null });
  await assert.rejects(go(`${R}/driver/${id}/phone-pass`, { phone: "ab".repeat(32) }, "wrong"), /Driver link/);
  const got = await connect((p: string, b?: unknown) => go(p, b, key), `${R}/driver/${id}`, radio); assert.equal(got.genuine, true); assert.ok(got.charge > 0 && got.charge <= 100 && got.temperature > 0);
  const spy = await go(`${radio}/data`); assert.equal(spy.open, null); assert.equal(spy.sealed.length, 144);
  const c = (await go(`${radio}/challenge`, {})).challenge; assert.equal(c.length, 64); assert.deepEqual(await go(`${radio}/login`, { hello: "00".repeat(216) }), { ok: false, result: "log in first", proof: null });
  assert.equal((await go(`${radio}/data`)).sealed.length, 144, "a stranger's failed try does not throw the driver out");
  const room = s.rooms.get(f.room)!; room.advance(700); assert.equal((await go(`${radio}/data`)).sealed, null, "the session ends after ten minutes");
  // The battery is swapped for a copy that made its own key.
  const p = room.get(id); await assert.doesNotReject(connect((q: string, b?: unknown) => go(q, b, key), `${R}/driver/${id}`, radio)); const lie = "11".repeat(32);
  const fooled = await connect(async (q: string, b?: unknown) => { const r = await go(q, b, key); return q.endsWith("phone-pass") ? { ...r, battery: lie } : r; }, `${R}/driver/${id}`, radio); assert.deepEqual(fooled, { genuine: false }); assert.ok(p.agent);
});
