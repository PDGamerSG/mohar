import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { createApp, policyFor } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

test("every page shows the seal in its tab, and each icon file is served", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  for (const page of ["/", "/ev", "/three", "/apps", "/start", "/staff", "/business", "/company", "/my", "/app", "/console", "/verify"]) {
    const html = await (await s.app.request(page)).text(), icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1]!);
    assert.equal(icons.length, 3, page);
    for (const icon of icons) { const r = await s.app.request(icon); assert.equal(r.status, 200, icon); assert.match(r.headers.get("content-type") ?? "", /^image\//, icon); }
  }
});

test("every page has a content policy: nothing from elsewhere, and only the scripts we wrote", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  for (const page of ["/", "/ev", "/three", "/business", "/console", "/attack", "/verify", "/battery", "/driver", "/app", "/studio", "/developers"]) {
    const r = await s.app.request(page), csp = r.headers.get("content-security-policy") ?? "", html = await r.text(); assert.match(csp, /default-src 'self'/, page); assert.doesNotMatch(/script-src [^;]*/.exec(csp)![0], /unsafe-inline|'unsafe-eval'|\*/, page);
    assert.equal((csp.match(/'sha256-/g) ?? []).length, [...html.matchAll(/<script(?![^>]*src=)/g)].length, page); assert.doesNotMatch(html, /\son[a-z]+="/, `${page} has no inline handler`); if (!["/app", "/driver", "/three"].includes(page)) assert.doesNotMatch(csp, /https:/, page);
  }
  for (const [old, now] of [["/note", "/"], ["/story", "/three"], ["/things", "/ev"]] as const) { const r = await s.app.request(old); assert.equal(r.status, 301, old); assert.equal(r.headers.get("location"), now); }
  const x = policyFor("/ev", "<script>let a = 1</script>"); assert.notEqual(x, policyFor("/ev", "<script>let a = 2</script>"), "a changed script no longer matches");
});

test("a model is sent small to a browser that can unpack it, and whole to one that cannot", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const get = async (accept: string) => { const r = await s.app.request("/models/small.glb", { headers: { "accept-encoding": accept } }); return { how: r.headers.get("content-encoding"), vary: r.headers.get("vary"), bytes: Buffer.from(await r.arrayBuffer()) }; };
  const whole = await get("gzip"), small = await get("gzip, deflate, br"); assert.equal(whole.how, null); assert.equal(whole.bytes.subarray(0, 4).toString(), "glTF");
  assert.equal(small.how, "br"); assert.equal(small.vary, "Accept-Encoding"); assert.ok(small.bytes.length < whole.bytes.length * 0.7); assert.deepEqual(brotliDecompressSync(small.bytes), whole.bytes);
});

test("every app link on the apps page and the business page has an address on the demo fleet", async () => {
  const web = (f: string) => readFile(new URL(`../../web/${f}`, import.meta.url), "utf8"), links = await web("fleet-links.js"), known = [...links.matchAll(/\b([a-z]+): at\("/g)].map((m) => m[1]);
  const named = async (f: string, k: string) => [...(await web(f)).matchAll(new RegExp(`data-${k}="([a-z]+)"`, "g"))].map((m) => m[1]!);
  for (const name of new Set([...await named("apps.html", "open"), ...await named("apps.html", "code"), ...await named("business.html", "visit")])) assert.ok(known.includes(name), name);
});

test("every battery that a page asks for by name is in the demo fleet", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const { room } = (await (await s.app.request("/api/rooms", { method: "POST" })).json()) as { room: string }, fleet = s.rooms.get(room)!.packs, waiting = /DL-ER-0(60\d|999)/; // 0601 and up wait at the dealer
  for (const f of ["phone.js", "fleet-links.js", "my.js", "three.js", "ev.js", "company.js", "note/fleet.js"]) for (const [id] of (await readFile(new URL(`../../web/${f}`, import.meta.url), "utf8")).matchAll(/\b(?:DL|PUMP|METER|OXY|LOCK)-(?:[A-Z]{2}-)?\d{4}\b/g)) assert.ok(fleet.has(id) || waiting.test(id), `${f} asks for ${id}`);
});

test("the phone app opens without a network from its first page on", async () => {
  const sw = await readFile(new URL("../../web/sw.js", import.meta.url), "utf8"), kept = [...sw.slice(sw.indexOf("SHELL"), sw.indexOf("]")).matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]!);
  for (const f of ["start.html", "app.html", "my.html"]) for (const [, src] of (await readFile(new URL(`../../web/${f}`, import.meta.url), "utf8")).matchAll(/(?:src|href)="(\/[\w-]+\.(?:js|css))"/g)) assert.ok(kept.includes(src!), `${f} needs ${src}`);
  for (const f of ["start.js", "phone.js", "my.js", "fleet-links.js"]) for (const [, src] of (await readFile(new URL(`../../web/${f}`, import.meta.url), "utf8")).matchAll(/(?:from|import\()\s*"(\/[\w-]+\.js)"/g)) assert.ok(kept.includes(src!), `${f} needs ${src}`);
  assert.ok(kept.includes("/start"));
});
