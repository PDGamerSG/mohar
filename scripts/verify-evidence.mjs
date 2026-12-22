// Checks an evidence file offline. It does not contact Mohar and needs no packages.
// Usage: node scripts/verify-evidence.mjs evidence.json [registry public key, 64 hex digits]
// Get the registry key from somewhere other than the file. Without it, a pass only means the file agrees with itself.
import { readFileSync } from "node:fs";
import { checkEvidence } from "../web/checks.js";

const [file, registry] = process.argv.slice(2);
if (!file) { console.error("Usage: node scripts/verify-evidence.mjs evidence.json [registry key]"); process.exit(2); }
const r = await checkEvidence(JSON.parse(readFileSync(file, "utf8")), registry);
for (const c of r.checks) console.log(`${c.ok === null ? "SKIP" : c.ok ? "OK  " : "FAIL"}  ${c.what}. ${c.detail}`);
console.log(r.ok ? "\nThe file holds together." : "\nDo not rely on this file.");
process.exitCode = r.ok ? 0 : 1;
