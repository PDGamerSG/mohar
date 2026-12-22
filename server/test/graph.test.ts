// The Neo4j and in-memory graphs must give the same answers. Skipped unless TEST_NEO4J_URI is set.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MemoryGraph, Neo4jGraph, type Graph } from "../src/graph.ts";

const uri = process.env.TEST_NEO4J_URI;
let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

async function fill(g: Graph[], room: string) {
  const areas = ["A", "B", "C", "D", "E"];
  for (let i = 0; i < 40; i++) {
    const area = rnd(5), a = { id: `${i}`, at: 1000 + i * 30, device: `d${rnd(9)}`, pack: `p${area}${rnd(4)}`, area: areas[area]!, result: rnd(4), what: "switch_off" };
    await Promise.all(g.map((x) => x.attempt(room, a)));
  }
  for (let i = 0; i < 20; i++) { const s = { at: 1000 + i, pack: `p${rnd(5)}`, station: `s${rnd(3)}`, stolen: rnd(2) === 0 }; await Promise.all(g.map((x) => x.sighting(room, s))); }
}
test("Neo4j agrees with the in-memory graph", { skip: !uri }, async () => {
  const neo = await Neo4jGraph.open(uri!, "neo4j", process.env.TEST_NEO4J_PASSWORD!), mem = new MemoryGraph();
  try {
    // Rounds use separate rooms, so they can run side by side.
    await Promise.all([0, 1, 2, 3, 4, 5].map(async (round) => {
      const room = randomUUID(); await fill([neo, mem], room);
      for (const since of [0, 1600, 2000, 9999]) assert.deepEqual(await neo.campaigns(room, since), await mem.campaigns(room, since), `round ${round} since ${since}`);
      for (let p = 0; p < 5; p++) assert.deepEqual(await neo.trace(room, `p${p}`), await mem.trace(room, `p${p}`));
    }));
    assert.deepEqual(await neo.campaigns("no-such-room", 0), []);
  } finally { await neo.close(); }
});
