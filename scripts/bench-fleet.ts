// node scripts/bench-fleet.ts
// What grows with the fleet, and how fast? No server, no database: a room is saved to memory, multiplied, and loaded again.
import { MemoryGraph } from "../server/src/graph.ts";
import { Guardian } from "../server/src/guardian.ts";
import { Room } from "../server/src/room.ts";
import { Vault } from "../server/src/vault.ts";
const trust = { vault: new Vault("b".repeat(40)), guardian: new Guardian("g".repeat(40)), graph: new MemoryGraph() }, NOW = 1_800_000_000, ID = "benchbench";
let snap = "";
const db = { kind: "memory", close: async () => {}, query: async (q: string, p?: unknown[]) => { if (/^INSERT INTO rooms|SET snapshot/.test(q)) snap = String(p![1]); return q.startsWith("SELECT snapshot") ? [{ snapshot: snap, version: 1 }] : /version/.test(q) ? [{ version: 1 }] : []; } };
const seed = Room.create(ID, trust, NOW), view = seed.view(seed.get("DL-ER-0412"))!; await seed.save(db); const one = snap;
const ms = (f: () => unknown) => { f(); const t = performance.now(); f(); return +(performance.now() - t).toFixed(1); };
const table: Record<string, object> = {};
for (const n of [27, 1_000, 10_000]) {
  const s = JSON.parse(one), tpl = s.packs[0];
  // "remote" machines report over MQTT, so they need no simulated battery and no WebAssembly slot.
  s.packs = Array.from({ length: n }, (_, i) => ({ ...tpl, id: `B-${i}`, kind: "remote", online: true, flash: null, logSeq: view.logSeq, logHead: view.logHead, remoteView: view }));
  s.notices = Array.from({ length: 3 * n }, (_, i) => ({ ...s.notices[0], id: `n${i}`, pack: `B-${i % n}`, for: 1 }));
  snap = JSON.stringify(s);
  const r = (await Room.load(db, ID, trust))!;
  for (let i = 0; i < 40 * n; i++) r.audit.add(NOW, "payment.captured", `B-${i % n}`, { amount: 35000, channel: "app", ref: `r${i}` });
  const state = JSON.stringify(r.stateJson()); r.dirty = true; await r.save(db);
  table[n] = { "minute tick ms": ms(() => r.advance(0)), "find one payment ms": ms(() => r.hasPayment("none")), "console answer ms": ms(() => JSON.stringify(r.stateJson())), "console answer MB": +(state.length / 1e6).toFixed(2), "snapshot MB": +(snap.length / 1e6).toFixed(2) };
}
console.table(table);
