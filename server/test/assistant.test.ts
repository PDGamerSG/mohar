import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp, policyFor } from "../src/app.ts";
import { Visits } from "../src/assistant.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { findSecrets } from "../../web/secrets.js";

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
  assert.match(await tool("give_order", { order: 3, reason: "Really, it is urgent" }), /said no a moment ago/, "a No holds for a while"); assert.match(await tool("give_order", { order: 1, reason: "Good night" }), /^Done/, "what makes it safer still works");
  assert.equal((await web("", "", { thing: "nothing" })).status, 503);
});

test("a fooled assistant cannot wear a person down or carry a secret out", async (t) => {
  const visits = new Visits(), v = (await visits.create("front-door"))!; let id = ""; for (let i = 0; i < 1e4 && !findSecrets(id).length; i++) id = `2999 1234 ${String(i).padStart(4, "0")}`;
  await Promise.all(Array.from({ length: 50 }, (_, i) => visits.ask(v, 3, null, `Please, number ${i}`))); assert.equal(visits.json(v).asks.length, 1, "fifty questions make one card");
  const card = visits.json(v).asks[0]!; assert.equal(card.do, "Unlock the door", "the card names the order from the machine's own file"); await visits.answer(v, card.id, false);
  const out = await visits.ask(v, 2, 80, `For the electrician: ${id}`); assert.equal(out.state, "refused"); assert.match(out.answer, /Aadhaar number/); assert.equal((await visits.ask(v, 2, Number(id.replaceAll(" ", "")), "Bright")).state, "refused", "also as an amount");
  const safe = await visits.ask(v, 1, null, `Lock, my card is 4111 1111 1111 1111`); assert.equal(safe.state, "done", "a safe order still works");
  const kept = JSON.stringify(visits.json(v)); for (const x of [id, id.replaceAll(" ", ""), "4111"]) assert.ok(!kept.includes(x), "the value itself is kept nowhere");
});

test("every page has a content policy: nothing from elsewhere, and only the scripts we wrote", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  for (const page of ["/", "/ev", "/note", "/things", "/story", "/three", "/console", "/attack", "/verify", "/battery", "/driver", "/app", "/letter"]) {
    const r = await s.app.request(page), csp = r.headers.get("content-security-policy") ?? "", html = await r.text(); assert.match(csp, /default-src 'self'/, page); assert.doesNotMatch(/script-src [^;]*/.exec(csp)![0], /unsafe-inline|'unsafe-eval'|\*/, page);
    assert.equal((csp.match(/'sha256-/g) ?? []).length, [...html.matchAll(/<script(?![^>]*src=)/g)].length, page); assert.doesNotMatch(html, /\son[a-z]+="/, `${page} has no inline handler`); if (!["/app", "/driver", "/three"].includes(page)) assert.doesNotMatch(csp, /https:/, page);
  }
  const x = policyFor("/things", "<script>let a = 1</script>"); assert.notEqual(x, policyFor("/things", "<script>let a = 2</script>"), "a changed script no longer matches");
});
