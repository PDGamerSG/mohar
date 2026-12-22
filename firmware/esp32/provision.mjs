// Turns the console's device file into provision.h. Usage: node firmware/esp32/provision.mjs device.json [wifi name] [password]
import { readFileSync, writeFileSync } from "node:fs";
const [file, wifi = "Wokwi-GUEST", pass = ""] = process.argv.slice(2);
if (!file) { console.error("Usage: node firmware/esp32/provision.mjs device.json [wifi name] [password]"); process.exit(1); }
const p = JSON.parse(readFileSync(file, "utf8")), hex = (s, n) => {
  if (!new RegExp(`^[0-9a-f]{${n * 2}}$`).test(s)) throw new Error("bad key in device file");
  return s.match(/../g).map((b) => `0x${b}`).join(",");
};
if (!/^EDGE-[0-9A-F]{6}$/.test(p.id) || !/^[a-z2-9]{10}$/.test(p.room)) throw new Error("not a Mohar device file");
writeFileSync(new URL("./mohar_pack/provision.h", import.meta.url), `// Secret. Do not commit or share.
#pragma once
#define PACK_ID "${p.id}"
#define ROOM_ID "${p.room}"
#define MQTT_HOST ${JSON.stringify(new URL(p.broker).hostname)}
#define WIFI_NAME ${JSON.stringify(wifi)}
#define WIFI_PASSWORD ${JSON.stringify(pass)}
#define PROVISIONED_AT ${Number(p.now)}u
#define CREDIT_UNTIL ${Number(p.creditUntil)}u
#define GRACE_SECONDS ${Number(p.grace)}u
static const uint8_t PACK_SECRET[32] = {${hex(p.secret, 32)}};
static const uint8_t ISSUER_KEYS[128] = {${p.keys.map((k) => hex(k, 32)).join(",\n  ")}};
`, { mode: 0o600 });
console.log(`provision.h written for ${p.id}`);
