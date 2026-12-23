// The smallest program that scripts/conform.mjs can test. Replace the three calls with your own firmware's.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { loadAgent } from "../web/agent-host.js";
const device = (await loadAgent(readFileSync(new URL("../firmware/mohar_agent.wasm", import.meta.url)))).machine({ careless: process.argv.includes("--careless") });
const bytes = (s) => Uint8Array.from(Buffer.from(s, "hex"));
for await (const line of createInterface({ input: process.stdin })) {
  const { op, ...o } = JSON.parse(line);
  const answer = op === "start" ? await device.start({ ...o, keys: o.keys.map(bytes), secret: bytes(o.secret), seed: bytes(o.seed) }) : op === "receive" ? { result: await device.receive(bytes(o.token), o.now) } : await device.live(o);
  console.log(JSON.stringify(answer ?? {}));
}
