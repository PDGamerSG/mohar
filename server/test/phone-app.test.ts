// The parts of the phone app that decide about keys and waiting messages, and the worker that keeps its files.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
// @ts-expect-error plain JavaScript shared with the browser
import { sendAll, weigh } from "../../web/accounts.js";

const no = (status?: number) => Object.assign(new Error("no"), status ? { status } : {}), says = (e: Error) => async () => { throw e; };

test("a key from a link is tried before it is kept", async () => {
  assert.deepEqual(await weigh(async () => ({ pack: 1 })), { verdict: "good", state: { pack: 1 } });
  for (const s of [400, 401, 403, 404]) assert.equal((await weigh(says(no(s)))).verdict, "refused", String(s));
  for (const s of [undefined, 429, 500, 503]) assert.equal((await weigh(says(no(s)))).verdict, "unknown", String(s));
});

test("what waits on the phone is not lost with a bad key, a bad network or a busy server", async () => {
  const items = ["a", "b", "c", "d"].map((id) => ({ id })), run = async (answers: Record<string, Error | null>) => { const tried: string[] = [], r = await sendAll(items, async (o: { id: string }) => { tried.push(o.id); if (answers[o.id]) throw answers[o.id]; }); return { tried: tried.join(""), left: r.left.map((o: { id: string }) => o.id).join(""), told: r.told.map((x: { item: { id: string }; error?: Error }) => `${x.item.id}${x.error ? "!" : ""}`).join(" ") }; };
  assert.deepEqual(await run({}), { tried: "abcd", left: "", told: "a b c d" });
  assert.deepEqual(await run({ b: no(403) }), { tried: "abcd", left: "b", told: "a b! c d" }, "a key that stopped working keeps its message, and the others go out");
  assert.deepEqual(await run({ b: no(409) }), { tried: "abcd", left: "", told: "a b! c d" }, "a real no is final");
  assert.deepEqual(await run({ b: no() }), { tried: "ab", left: "bcd", told: "a" }); assert.deepEqual(await run({ c: no(503) }), { tried: "abc", left: "cd", told: "a b" });
});

test("the worker hands out files from its own cache only", async () => {
  type R = { text: string }; const all = new Map<string, Map<string, R>>(), bucket = (n: string) => { if (!all.has(n)) all.set(n, new Map()); const m = all.get(n)!; return { match: async (k: string) => m.get(k), put: async (k: string, v: R) => void m.set(k, v), addAll: async (l: string[]) => l.forEach((k) => m.set(k, { text: "ours" })) }; };
  const on: Record<string, (e: any) => void> = {}, code = await readFile(new URL("../../web/sw.js", import.meta.url), "utf8"), name = /CACHE = "([^"]+)"/.exec(code)![1]!;
  vm.runInNewContext(code, { caches: { open: async (n: string) => bucket(n), match: async (k: string) => { for (const m of all.values()) if (m.has(k)) return m.get(k); }, keys: async () => [...all.keys()], delete: async (k: string) => all.delete(k) }, URL, Promise, setTimeout, Response: { error: () => ({ text: "error" }) }, location: { origin: "https://h" }, self: { addEventListener: (n: string, f: (e: any) => void) => (on[n] = f), skipWaiting() {}, clients: { claim() {} } }, fetch: async () => { throw new TypeError("offline"); } });
  await bucket("aaa").put("/my.js", { text: "planted" }); let done!: Promise<unknown>; on.install!({ waitUntil: (p: Promise<unknown>) => (done = p) }); await done; assert.ok(all.has(name));
  let answer!: Promise<R>; on.fetch!({ request: { url: "https://h/my.js", method: "GET" }, respondWith: (p: Promise<R>) => (answer = p), waitUntil() {} }); assert.equal((await answer).text, "ours");
});
