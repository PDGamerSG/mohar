// A battery in its own process, joined to the cloud only by MQTT. It runs the same agent as the ESP32 sketch.
// Usage: node scripts/device.ts provisioning.json   (the console's "Add separate device" gives you this file)
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import mqtt from "mqtt";
import { PackAgent, RESULTS } from "../server/src/agent.ts";
import { packView, topic, unwrap, wrap, type Report } from "../server/src/link.ts";

export type Provisioning = { id: string; room: string; broker: string; keys: string[]; secret: string; now: number; creditUntil: number; grace: number };
export async function startDevice(p: Provisioning, o: { quiet?: boolean } = {}) {
  const secret = Buffer.from(p.secret, "hex"), t = (e: "cmd" | "time" | "up") => topic(p.room, p.id, e), say = (m: string) => { if (!o.quiet) console.log(m); };
  const agent = new PackAgent().init({ id: p.id, keys: p.keys.map((k) => Buffer.from(k, "hex")), secret, deviceSeed: randomBytes(32), now: p.now, creditUntil: p.creditUntil, grace: p.grace });
  let now = p.now, driving = true, sentSeq = 0;
  const client = await mqtt.connectAsync(p.broker);
  const hex = (x: { report: Buffer; signature: Buffer }): [string, string] => [x.report.toString("hex"), x.signature.toString("hex")];
  const report = () => {
    const v = agent.view(), events = agent.eventsAfter(Math.max(0, sentSeq - 8), v.logSeq); // resend a few, in case a report was lost
    sentSeq = v.logSeq;
    const r: Report = { v: packView(v), h: v.logHead, e: events.map((e) => [e.seq, e.at, e.kind, e.detail, e.result]), s: driving ? 18 : 0, k: agent.deviceKey().toString("hex"), st: hex(agent.status()), at: hex(agent.attest()) };
    client.publish(t("up"), wrap(secret, "UP", JSON.stringify(r)), { qos: 1 });
  };
  client.on("message", (name, m) => {
    if (name === t("time")) {
      const s = unwrap(secret, "TIME", m.toString()), n = Number(s);
      if (!s || !(n > now)) return;
      for (let x = Math.max(now, n - 300); x <= n; x += 5) { agent.tick(driving ? 18 : 0, driving ? 9000 : 200, driving, true, x); agent.health(driving ? 34 : 26, driving ? 9000 : 200, true, x); }
      now = n;
    } else if (name === t("cmd")) {
      const r = agent.receive(Buffer.from(m.toString(), "base64"), now);
      say(`command: ${RESULTS[r]}`);
    }
    report();
  });
  await client.subscribeAsync([t("cmd"), t("time")], { qos: 1 });
  report();
  const beat = setInterval(report, 5000);
  say(`${p.id} is up on ${p.broker}. Press Enter to switch between driving and parked, type a 9-digit code, or type "out" to pull the battery out.`);
  return { client, agent, code(c: string) { const r = agent.code(Number(c), now); say(`code: ${RESULTS[r]}`); report(); return RESULTS[r]!; }, pullOut() { agent.tamper(now); say("removed from the vehicle: alarm"); report(); }, toggle() { driving = !driving; say(driving ? "driving" : "parked"); report(); }, async stop() { clearInterval(beat); await client.endAsync(true); agent.dispose(); } };
}
if (import.meta.main) {
  const file = process.argv[2];
  if (!file) { console.error("Usage: node scripts/device.ts provisioning.json"); process.exit(1); }
  const d = await startDevice(JSON.parse(readFileSync(file, "utf8")));
  process.stdin.on("data", (b) => { const t = b.toString().trim(); if (/^\d{9}$/.test(t)) d.code(t); else if (t === "out") d.pullOut(); else d.toggle(); });
}
