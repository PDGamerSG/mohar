// How much can one process carry? Measures the parts that grow with the fleet. Takes well under a minute.
import { cpus } from "node:os";
import { randomBytes } from "node:crypto";
import { PackAgent, RESULTS } from "../server/src/agent.ts";
import { cancel, DAY, GRACE, type Decision, type Role } from "../server/src/policy.ts";
import { Vault } from "../server/src/vault.ts";

const vault = new Vault(randomBytes(32).toString("hex")), N = 5000, now = 1_800_000_000, room = "bench";
const keys = (["payments", "lender", "service", "root", "guardian"] as Role[]).map((r) => vault.issuerPublic(room, r)), id = (i: number) => `B-${i}`;
const clock = <T>(f: () => T): [T, number] => { const t = performance.now(), v = f(); return [v, performance.now() - t]; };

const [packs, made] = clock(() => Array.from({ length: N }, (_, i) => new PackAgent().init({ id: id(i), keys, secret: vault.packSecret(room, id(i)), deviceSeed: randomBytes(32), now, creditUntil: now + DAY, grace: GRACE.rental })));
const [tokens, sealed] = clock(() => packs.map((_, i) => vault.seal(room, cancel(id(i), "bench") as Decision, { counter: 1, issued: now, expires: now + 600 })));
const [good, checked] = clock(() => packs.filter((p, i) => RESULTS[p.receive(tokens[i]!, now)] === "accepted").length);
const [bad, refused] = clock(() => packs.filter((p, i) => p.receive(tokens[(i + 1) % N]!, now) === 0).length);
const TICKS = 200, [, ticked] = clock(() => { for (let t = 1; t <= TICKS; t++) for (const p of packs) p.tick(18, 9000, true, true, now + 5 * t); });
const per = (ms: number, n: number) => ({ "per second": Math.round((n / ms) * 1000), "microseconds each": +((ms * 1000) / n).toFixed(1) });
console.table({
  "seal a command in the cloud": per(sealed, N), "battery checks a genuine command": per(checked, N), "battery refuses another battery's command": per(refused, N),
  "sensor tick": per(ticked, N * TICKS), "create a battery with its keys": per(made, N),
});
console.log(`${good} of ${N} genuine accepted, ${bad} of ${N} misdirected accepted. One core of ${cpus()[0]?.model}, WebAssembly agent. An ESP32 is far slower and is not measured here.`);
process.exitCode = good === N && bad === 0 ? 0 : 1;
