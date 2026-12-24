import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PROFILES } from "../src/agent.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { loadAgent, obeysAnyone } from "../../web/agent-host.js";
// @ts-expect-error plain JavaScript shared with the browser
import { conform } from "../../web/conform.js";

const agent = await loadAgent(readFileSync(new URL("../../firmware/mohar_agent.wasm", import.meta.url)));
const cold = JSON.parse(readFileSync(new URL("../../examples/cargo-loader.json", import.meta.url), "utf8")).profile;
const failed = (r: { rows: { ok: boolean; what: string }[] }) => r.rows.filter((x) => !x.ok).map((x) => x.what);

/** The studio page's own script, on stand-in page elements, as a visitor finds it. Its fields are empty until the script fills them. */
async function studio() {
  const made = new Map<string, any>(), element = (): any => { const e: any = { value: "", checked: false, disabled: false, hidden: false, textContent: "", className: "", children: [], setAttribute() {}, append(...k: any[]) { e.children.push(...k); } }; return e; };
  const field = () => { let v = ""; return Object.defineProperty(element(), "value", { get: () => v, set: (x) => { v = String(x); } }); }; // as in a browser, a field holds text
  const $ = (s: string) => { if (!made.has(s)) made.set(s, element()); return made.get(s); };
  $("#form").elements = Object.fromEntries(["title", "busyWord", "activity", "amps", "rest", "inUse", "open", "close", "notice", "workdays", "limit"].map((n) => [n, field()]));
  $("#fw").value = "ours"; $("#fw").selectedOptions = [{ textContent: "Mohar agent" }];
  const h = (_tag: string, props: any, ...kids: any[]) => Object.assign(element(), props, { textContent: kids.filter((k) => typeof k === "string").join("") }), show = (s: string, ...kids: any[]) => { $(s).children = kids; };
  const guard = (say: string, f: any) => async () => { try { await f(); } catch (e: any) { $(say).textContent = e.message; } };
  const code = readFileSync(new URL("../../web/studio.js", import.meta.url), "utf8").replace(/^import .*$/gm, ""), given = { h, $, show, guard, picture: () => element(), loadAgent: async () => agent, obeysAnyone, conform, fetch: async () => ({ arrayBuffer: async () => null }) };
  const AsyncFunction = (async () => {}).constructor as any;
  const failure = await new AsyncFunction(...Object.keys(given), code)(...Object.values(given)).then(() => null, (e: Error) => e);
  return { $, failure };
}

test("our agent keeps to every built-in profile, to a declared one, and to what the studio page tests on the first press", async () => {
  for (const [name, p] of Object.entries({ ...PROFILES, cold, slow: { ...cold, onlySlower: true } })) assert.deepEqual(failed(await conform(p, () => agent.machine())), [], name);

  const { $, failure } = await studio(); assert.equal(failure, null); assert.equal($("#run").disabled, false);
  await $("#run").onclick(); assert.equal($("#verdict").textContent, "Passed all 18 checks");
  // Rules below the safety floor are never tested: the button is off, and a press that comes through anyway says why.
  $("#form").elements.notice.value = "0"; $("#form").oninput(); assert.equal($("#run").disabled, true);
  await $("#run").onclick(); assert.match($("#verdict").textContent, /^Not tested.*notice must be at least 48 hours/);
  for (const b of $("#presets").children) { b.onclick(); if (!$("#run").disabled) { await $("#run").onclick(); assert.match($("#verdict").textContent, /^Passed all \d+ checks$/, b.textContent); } }
});

test("the test catches firmware that ignores use, obeys anyone, or refuses everything", async () => {
  assert.deepEqual(failed(await conform(cold, () => agent.machine({ careless: true }))).length, 3);
  assert.ok(failed(await conform(cold, obeysAnyone)).length > 12);
  const slow = { ...cold, onlySlower: true }; assert.ok(failed(await conform(slow, () => agent.machine({ careless: true }))).length >= 3); assert.ok(failed(await conform(slow, obeysAnyone)).length > 12);
  // Firmware that ignores the promise and stops completely: the same agent, declared as one that may be stopped.
  const stopsAnyway = () => { const m = agent.machine(); return { ...m, start: (o: any) => m.start({ ...o, profile: cold }) }; }; assert.ok(failed(await conform(slow, stopsAnyway)).some((w) => /may only be slowed/.test(w)));
  const refusesAll = () => ({ start: async () => {}, receive: async () => 1, live: async () => ({ on: true, offAt: null }) });
  assert.ok(failed(await conform(cold, refusesAll)).includes("A proper stop while the battery is idle"));
});

test("outside firmware is tested over standard input and output", () => {
  const run = (...a: string[]) => spawnSync(process.execPath, ["scripts/conform.mjs", "examples/cargo-loader.json", ...a], { cwd: new URL("../..", import.meta.url), encoding: "utf8" });
  const good = run("--", process.execPath, "scripts/firmware-example.mjs"); assert.equal(good.status, 0, good.stdout + good.stderr); assert.match(good.stdout, /18 of 18 checks passed/);
  assert.equal(run("--", process.execPath, "scripts/firmware-example.mjs", "--careless").status, 1);
  const dead = run("--", process.execPath, "-e", "process.exit(0)"); assert.equal(dead.status, 1); assert.match(dead.stdout, /firmware program ended/);
});
