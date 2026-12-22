// Who touched which battery, where and when. Neo4j when configured; the same questions answered in memory otherwise.
import neo4j, { type Driver } from "neo4j-driver";

export type Attempt = { id: string; at: number; device: string; pack: string; area: string; result: number; what: string };
export type Sighting = { at: number; pack: string; station: string; stolen: boolean };
export type Campaign = { areas: string[]; devices: string[]; packs: string[]; attempts: number; from: number; to: number };
export type Trace = { path: { at: number; station: string }[]; hotspots: { station: string; stolenPacks: string[] }[] };
export interface Graph {
  engine: string;
  attempt(room: string, a: Attempt): Promise<void>;
  sighting(room: string, s: Sighting): Promise<void>;
  /** Refused commands since `since`, grouped into campaigns. Areas join when the same device hit both. */
  campaigns(room: string, since: number): Promise<Campaign[]>;
  trace(room: string, pack: string): Promise<Trace>;
  close(): Promise<void>;
}
const uniq = (a: string[]) => [...new Set(a)].sort();
const order = (c: Campaign[]) => c.sort((a, b) => b.packs.length - a.packs.length || a.areas[0]!.localeCompare(b.areas[0]!));

export function findCampaigns(all: Attempt[], since: number): Campaign[] {
  const bad = all.filter((a) => a.result > 0 && a.at >= since), group = new Map<string, string>();
  const root = (x: string): string => { const p = group.get(x) ?? x; return p === x ? x : root(p); };
  for (const a of bad) group.set(root(`d:${a.device}`), root(`a:${a.area}`));
  const out = new Map<string, Attempt[]>();
  for (const a of bad) { const r = root(`a:${a.area}`); out.set(r, [...(out.get(r) ?? []), a]); }
  return order([...out.values()].map((g) => ({
    areas: uniq(g.map((a) => a.area)), devices: uniq(g.map((a) => a.device)), packs: uniq(g.map((a) => a.pack)),
    attempts: g.length, from: Math.min(...g.map((a) => a.at)), to: Math.max(...g.map((a) => a.at)),
  })));
}

export class MemoryGraph implements Graph {
  engine = "in memory";
  #a = new Map<string, Attempt[]>(); #s = new Map<string, Sighting[]>();
  async attempt(r: string, a: Attempt) { const l = this.#a.get(r) ?? []; l.push(a); this.#a.set(r, l.slice(-5000)); }
  async sighting(r: string, s: Sighting) { const l = this.#s.get(r) ?? []; l.push(s); this.#s.set(r, l.slice(-5000)); }
  async campaigns(r: string, since: number) { return findCampaigns(this.#a.get(r) ?? [], since); }
  async trace(r: string, pack: string): Promise<Trace> {
    const all = this.#s.get(r) ?? [], path = all.filter((s) => s.pack === pack).sort((a, b) => a.at - b.at).map(({ at, station }) => ({ at, station }));
    const hotspots = uniq(path.map((p) => p.station)).map((station) => ({ station, stolenPacks: uniq(all.filter((s) => s.station === station && s.stolen).map((s) => s.pack)) })).filter((h) => h.stolenPacks.length);
    return { path, hotspots };
  }
  async close() {}
}

export class Neo4jGraph implements Graph {
  engine = "Neo4j";
  #d: Driver; #db: string | undefined;
  private constructor(d: Driver, db?: string) { this.#d = d; this.#db = db; }
  static async open(url: string, user: string, password: string, db?: string) {
    const d = neo4j.driver(url, neo4j.auth.basic(user, password), { disableLosslessIntegers: true, connectionAcquisitionTimeout: 8000, maxTransactionRetryTime: 8000 });
    const g = new Neo4jGraph(d, db || undefined);
    try {
      await d.verifyConnectivity();
      for (const l of ["Device", "Pack", "Area", "Station", "Attempt"]) await g.#run(`CREATE CONSTRAINT mohar_${l.toLowerCase()} IF NOT EXISTS FOR (n:${l}) REQUIRE n.key IS UNIQUE`);
      await g.#run(`CREATE INDEX mohar_area_room IF NOT EXISTS FOR (n:Area) ON (n.room)`);
      await g.#run(`CREATE INDEX mohar_attempt_time IF NOT EXISTS FOR (n:Attempt) ON (n.room, n.at)`);
      return g;
    } catch (e) { await d.close(); throw e; }
  }
  async #run(q: string, p: Record<string, unknown> = {}, read = false) {
    const { records } = await this.#d.executeQuery(q, p, { ...(this.#db && { database: this.#db }), routing: read ? neo4j.routing.READ : neo4j.routing.WRITE });
    return records.map((r) => r.toObject());
  }
  async attempt(room: string, a: Attempt) {
    await this.#run(
      `MERGE (d:Device {key: $room + '/' + $device}) ON CREATE SET d.name = $device, d.room = $room
       MERGE (p:Pack {key: $room + '/' + $pack}) ON CREATE SET p.name = $pack, p.room = $room
       MERGE (ar:Area {key: $room + '/' + $area}) ON CREATE SET ar.name = $area, ar.room = $room
       MERGE (x:Attempt {key: $room + '/' + $id}) ON CREATE SET x.room = $room, x.at = $at, x.result = $result, x.what = $what
       MERGE (d)-[:MADE]->(x) MERGE (x)-[:ON]->(p) MERGE (x)-[:AT]->(ar)
       FOREACH (_ IN CASE WHEN $result > 0 THEN [1] ELSE [] END |
         MERGE (d)-[h:PROBED]->(ar) ON CREATE SET h.last = $at ON MATCH SET h.last = CASE WHEN h.last > $at THEN h.last ELSE $at END)`, { room, ...a });
  }
  async sighting(room: string, s: Sighting) {
    await this.#run(
      `MERGE (p:Pack {key: $room + '/' + $pack}) ON CREATE SET p.name = $pack, p.room = $room
       MERGE (st:Station {key: $room + '/' + $station}) ON CREATE SET st.name = $station, st.room = $room
       CREATE (p)-[:SEEN_AT {at: $at, stolen: $stolen}]->(st)`, { room, ...s });
  }
  async campaigns(room: string, since: number) {
    const rows = await this.#run(
      `MATCH (start:Area {room: $room})<-[s:PROBED]-() WHERE s.last >= $since
       WITH DISTINCT start
       MATCH (other:Area {room: $room})
       MATCH SHORTEST 1 (start) ((:Area)<-[a:PROBED]-(:Device)-[b:PROBED]->(:Area) WHERE a.last >= $since AND b.last >= $since){0,6} (other)
       WITH start, min(other.name) AS campaign
       MATCH (start)<-[:AT]-(x:Attempt)<-[:MADE]-(d:Device), (x)-[:ON]->(p:Pack) WHERE x.at >= $since AND x.result > 0
       RETURN collect(DISTINCT start.name) AS areas, collect(DISTINCT d.name) AS devices, collect(DISTINCT p.name) AS packs,
              count(DISTINCT x) AS attempts, min(x.at) AS from, max(x.at) AS to, campaign`, { room, since }, true);
    return order(rows.map((r) => ({ areas: uniq(r.areas), devices: uniq(r.devices), packs: uniq(r.packs), attempts: r.attempts, from: r.from, to: r.to })));
  }
  async trace(room: string, pack: string): Promise<Trace> {
    const path = await this.#run(`MATCH (:Pack {key: $room + '/' + $pack})-[s:SEEN_AT]->(st) RETURN s.at AS at, st.name AS station ORDER BY at`, { room, pack }, true);
    const hot = await this.#run(
      `MATCH (:Pack {key: $room + '/' + $pack})-[:SEEN_AT]->(st) WITH DISTINCT st
       MATCH (st)<-[:SEEN_AT {stolen: true}]-(q:Pack) RETURN st.name AS station, collect(DISTINCT q.name) AS packs ORDER BY station`, { room, pack }, true);
    return { path: path as Trace["path"], hotspots: hot.map((h) => ({ station: h.station, stolenPacks: uniq(h.packs) })) };
  }
  async close() { await this.#d.close(); }
}

export async function openGraph(env = process.env): Promise<Graph> {
  if (!env.NEO4J_URI) return new MemoryGraph();
  try { return await Neo4jGraph.open(env.NEO4J_URI, env.NEO4J_USERNAME ?? "neo4j", env.NEO4J_PASSWORD ?? "", env.NEO4J_DATABASE); }
  catch (e) { console.error("Neo4j not reachable, using memory:", (e as Error).message); return new MemoryGraph(); }
}
