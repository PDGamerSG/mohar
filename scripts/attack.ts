// Attacks the battery agent and prints what got through. Usage: npm run attack -- [rounds per attack]
import { selfTest } from "../server/src/selftest.ts";
import { Vault } from "../server/src/vault.ts";
import { randomBytes } from "node:crypto";

const rounds = Math.min(20_000, Math.max(1, Number(process.argv[2] ?? 1000) || 1000)), r = selfTest(new Vault(randomBytes(32).toString("hex")), rounds);
console.table(r.rows.map((x) => ({ area: x.area, attack: x.attack, sent: x.sent, "got through": x.accepted, "last answer": x.example })));
console.log(`One-hour ride with a stop due: ${r.motion.cutWhileMoving ? "POWER WAS CUT WHILE MOVING" : "power stayed on"}. Off ${r.motion.cutAfterParkedSeconds} s after parking.`);
console.log(r.note, "Not tested:", r.notTested.join(" "));
process.exitCode = r.passed ? 0 : 1;
