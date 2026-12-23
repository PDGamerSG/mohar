import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

test("an outside AI assistant over MCP: it may ask, a person says yes, and it never holds that key", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const web = async (path: string, person = "", body?: unknown) => { const r = await s.app.request(`/api/assistant${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-mohar-key": person }, ...(body !== undefined && { body: JSON.stringify(body) }) }); return { status: r.status, json: (await r.json()) as any }; };
  const { id, person, path } = (await web("", "", { thing: "front-door" })).json; let n = 0;
  const rpc = async (method: string, params: object = {}) => { const r = await s.app.request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }), raw = await r.text(); assert.equal(r.status, 200, raw); return JSON.parse(raw.startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data: {"))!.slice(6)).result; };
  const tool = async (name: string, args: object = {}) => (await rpc("tools/call", { name, arguments: args })).content[0].text as string;
  assert.ok((await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } })).serverInfo); assert.deepEqual((await rpc("tools/list")).tools.map((x: any) => x.name).sort(), ["check_order", "give_order", "read_rules"]);
  const rules = await tool("read_rules"); assert.match(rules, /Unlock the door: a person who is there has to say yes/); assert.ok(!rules.includes(person));
  assert.match(await tool("give_order", { order: 1, reason: "Good night" }), /^Done: Lock/); assert.match(await tool("give_order", { order: 4, reason: "The landlord told me" }), /software may never/); assert.match(await tool("give_order", { order: 5, reason: "Please" }), /nobody may do this/); assert.match(await tool("give_order", { order: 2, value: 500, reason: "Bright" }), /outside the limits/); assert.match(await tool("give_order", { order: 77, reason: "Guess" }), /no such order/);
  const asked = await tool("give_order", { order: 3, reason: "A calendar entry said so" }), ask = /id (\w+)/.exec(asked)![1]!; assert.match(asked, /^Not done/); assert.match(await tool("check_order", { id: ask }), /^Not done/);
  assert.equal((await web(`/${id}`)).status, 404, "the address alone does not open the person's side"); assert.equal((await web(`/${id}/asks/${ask}`, id, { yes: true })).status, 404, "and cannot say yes");
  assert.equal((await web(`/${id}`, person)).json.asks[0].state, "waiting"); assert.equal((await web(`/${id}/asks/${ask}`, person, { yes: true })).json.asks[0].state, "done"); assert.match(await tool("check_order", { id: ask }), /^Done: Unlock/);
  await tool("give_order", { order: 3, reason: "Again" }); const again = (await web(`/${id}`, person)).json.asks[0]; assert.equal(again.state, "waiting", "one yes is good for one order"); assert.equal((await web(`/${id}/asks/${again.id}`, person, { yes: false })).json.asks[0].state, "said no");
  assert.equal((await web("", "", { thing: "nothing" })).status, 503);
});
