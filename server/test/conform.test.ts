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

test("our agent keeps to every built-in profile and to a declared one", async () => {
  for (const [name, p] of Object.entries({ ...PROFILES, cold, slow: { ...cold, onlySlower: true } })) assert.deepEqual(failed(await conform(p, () => agent.machine())), [], name);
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
