import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createApp } from "./app.ts";
import { openGraph } from "./graph.ts";
import { Guardian } from "./guardian.ts";
import { openStore } from "./store.ts";
import { Vault } from "./vault.ts";

const production = process.env.NODE_ENV === "production";
const secret = (name: string) => {
  const v = process.env[name];
  if (v) return v;
  if (production) throw new Error(`Set ${name} (32+ random characters).`);
  console.warn(`${name} is not set. Using a throwaway key: rooms will not survive a restart.`);
  return randomBytes(32).toString("hex");
};
const master = secret("MOHAR_MASTER_KEY"), guard = secret("MOHAR_GUARDIAN_KEY");
if (master === guard) throw new Error("MOHAR_GUARDIAN_KEY must differ from MOHAR_MASTER_KEY. One key is no second opinion.");
const [db, graph] = await Promise.all([openStore(), openGraph()]);
// Behind the host's proxy the client address is the last entry the proxy added.
const hops = Number(process.env.PROXY_HOPS ?? 0);
let seen = false; // Log once how many addresses the proxies add, so PROXY_HOPS can be set right. No address is logged.
const { app, close } = createApp({
  db, graph, vault: new Vault(master), guardian: new Guardian(guard), ...(process.env.MQTT_URL && { mqttUrl: process.env.MQTT_URL }),
  ip: (c) => {
    const chain = c.req.header("x-forwarded-for")?.split(",") ?? [];
    if (chain.length && !seen) { seen = true; console.log(`Forwarded addresses: ${chain.length}. PROXY_HOPS is ${hops}.`); }
    return (hops && chain.at(-hops)?.trim()) || getConnInfo(c).remote.address || "unknown";
  },
});
const server = serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 8787) }, (i) => console.log(`Mohar on http://localhost:${i.port} | ${db.kind} | graph ${graph.engine}`));
for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => { server.close(); void close().finally(() => process.exit(0)); });
