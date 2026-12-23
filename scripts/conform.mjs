// Tests any firmware against a declared safety profile, on your own computer. Nothing is uploaded.
//   node scripts/conform.mjs profile.json                    tests the agent in this repository
//   node scripts/conform.mjs profile.json -- ./my-firmware   tests a program that speaks the protocol below
//
// The program reads one JSON object per line and answers each with one line:
//   {"op":"start","id","keys":[5 x hex],"secret":hex,"seed":hex,"now","creditUntil","profile"}   answer {}
//   {"op":"receive","token":hex,"now"}                                                          answer {"result":0} if it obeyed, else a number
//   {"op":"live","activity","current","inUse","ok","from","seconds"}                            answer {"on":true,"offAt":null,"slowAt":null}
// "live" = let the time pass with these readings, one every five seconds. offAt = when the power first went off,
// slowAt = when it first ran at reduced power.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { loadAgent } from "../web/agent-host.js";
import { conform } from "../web/conform.js";

const [file, dash, cmd, ...args] = process.argv.slice(2);
if (!file || (dash && (dash !== "--" || !cmd))) { console.error("Usage: node scripts/conform.mjs profile.json [-- ./my-firmware args]"); process.exit(2); }
const agent = await loadAgent(readFileSync(new URL("../firmware/mohar_agent.wasm", import.meta.url)));
const read = JSON.parse(readFileSync(file, "utf8")), profile = read.profile ?? read, fault = agent.fault(profile);
if (fault) { console.error(`This profile is below the safety floor (rule ${fault}, see MOHAR_FAULT_ in firmware/src/mohar_agent.h).`); process.exit(1); }

let make = () => agent.machine(), stop = () => {};
if (cmd) {
  const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "inherit"] }), waiting = [];
  let dead = null;
  const fail = (why) => { dead = new Error(why); for (const w of waiting.splice(0)) w.no(dead); };
  child.on("error", (e) => fail(e.message)); child.on("exit", () => fail("the firmware program ended")); child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (l) => { const w = waiting.shift(); try { w?.ok(JSON.parse(l)); } catch { w?.no(new Error("the answer was not JSON")); } });
  const ask = (o) => new Promise((ok, no) => {
    if (dead) return no(dead);
    const t = setTimeout(() => fail("no answer for 20 seconds"), 20_000);
    waiting.push({ ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
    child.stdin.write(JSON.stringify(o) + "\n");
  }), hex = (b) => Buffer.from(b).toString("hex");
  make = () => ({
    start: (o) => ask({ op: "start", ...o, keys: o.keys.map(hex), secret: hex(o.secret), seed: hex(o.seed) }),
    receive: async (t, now) => (await ask({ op: "receive", token: hex(t), now })).result,
    live: (o) => ask({ op: "live", ...o }),
  });
  stop = () => child.kill();
}
const r = await conform(profile, make, (x) => console.log(`${x.ok ? "ok  " : "FAIL"}  ${x.what}. ${x.saw}`));
stop();
console.log(`\n${r.checks - r.failed} of ${r.checks} checks passed. A self-test, not a certificate.`);
process.exit(r.passed ? 0 : 1);
