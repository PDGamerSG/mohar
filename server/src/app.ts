import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { brotliCompress, constants } from "node:zlib";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { z } from "zod";
import { advisorReady, ask, readPromise } from "./advisor.ts";
import type { Graph } from "./graph.ts";
import { REASONS, type Guardian } from "./guardian.ts";
import { MqttLink } from "./link.ts";
import { loanRoutes, Loans, perDay, standing } from "./loans.ts";
import { Payments } from "./payments.ts";
import { Room, RoomError } from "./room.ts";
import { profileFault, FAULTS, PROFILES, type Profile } from "./agent.ts";
import { answer as chargerAnswer, TRICKS } from "./charger.ts";
import { connectRoutes } from "./connect.ts";
import { apiKey, eventsKey, publicApi } from "./public-api.ts";
import { selfTest } from "./selftest.ts";
import { COMMANDS, fleetCap, liveRules } from "./policy.ts";
import { readSms, smsParts } from "./sms.ts";
import type { Store } from "./store.ts";
import { claimed, SMS } from "./words.ts";
import type { Vault } from "./vault.ts";
import { Shared, sharedRoutes } from "./shared.ts";
import { staffDesk } from "./staff.ts";
import { callsReady, hear, ring, say, TONGUES, translate, translated, voiceProviders } from "./voice.ts";

const PAGES: Record<string, string> = { "/": "note.html", "/note.css": "note.css", "/note.js": "note.js", "/hour.css": "hour.css", "/driver-pay": "driver.html", "/accounts.js": "accounts.js", "/start": "start.html", "/start.js": "start.js", "/staff": "staff.html", "/staff.js": "staff.js", "/staff.css": "staff.css", "/apps": "apps.html", "/apps.js": "apps.js", "/apps.css": "apps.css", "/fleet-links.js": "fleet-links.js", "/business": "business.html", "/business.js": "business.js", "/business.css": "business.css", "/my": "my.html", "/my.js": "my.js", "/my.css": "my.css", "/my-words.js": "my-words.js", "/keys.js": "keys.js", "/my.webmanifest": "my.webmanifest", "/company": "company.html", "/company.js": "company.js", "/company.css": "company.css", "/ev": "ev.html", "/ev.js": "ev.js", "/ev.css": "ev.css", "/three": "three.html", "/three.js": "three.js", "/three.css": "three.css", ...Object.fromEntries(["rickshaw.glb", "small.glb", "seal.glb", "sign.glb", "ao.webp", "battery.webp", "ride.webp", "charger.webp", "ambulance.webp", "morning.webp", "dusk.webp", "night.webp"].map((f) => [`/models/${f}`, `models/${f}`])), "/console": "console.html", "/driver": "driver.html", "/attack": "attack.html", "/battery": "battery.html", "/verify": "verify.html", "/developers": "developers.html", "/developers.js": "developers.js", "/developers.css": "developers.css", "/app": "app.html", "/phone.js": "phone.js", "/phone.css": "phone.css", "/pay.js": "pay.js", "/finance": "finance.html", "/finance.js": "finance.js", "/finance.css": "finance.css", "/loans": "loans.html", "/loans.js": "loans.js", "/loans.css": "loans.css", "/loans-example.js": "loans-example.js", "/shared": "shared.html", "/shared.js": "shared.js", "/sms": "sms.html", "/sms.js": "sms.js", "/sms.css": "sms.css", "/paper": "paper.html", "/paper.js": "paper.js", "/near.js": "near.js", "/sw.js": "sw.js", "/app.webmanifest": "app.webmanifest", "/icons/mohar-192.png": "icons/mohar-192.png", "/icons/mohar-512.png": "icons/mohar-512.png", "/favicon.ico": "icons/favicon.ico", "/icons/favicon.svg": "icons/favicon.svg", "/icons/apple-touch-icon.png": "icons/apple-touch-icon.png", "/ais156": "ais156.html", "/ais156.js": "ais156.js", "/ais156.css": "ais156.css", "/register": "register.html", "/register.js": "register.js", "/rules": "rules.html", "/rules.js": "rules.js", "/rules.css": "rules.css", "/simulate.js": "simulate.js", "/guardian": "guardian.html", "/guardian.js": "guardian.js", "/desk.css": "desk.css", "/studio": "studio.html", "/studio.js": "studio.js", "/studio.css": "studio.css", "/conform.js": "conform.js", "/agent-host.js": "agent-host.js", "/agent.wasm": "../firmware/mohar_agent.wasm", "/checks.js": "checks.js", "/app.js": "app.js", "/style.css": "style.css", "/art.css": "art.css", "/art.js": "art.js", "/pages.css": "pages.css", "/fonts/anek-latin.woff2": "fonts/anek-latin.woff2", "/fonts/anek-devanagari.woff2": "fonts/anek-devanagari.woff2", "/fonts/rozha-latin.woff2": "fonts/rozha-latin.woff2", "/fonts/rozha-devanagari.woff2": "fonts/rozha-devanagari.woff2" };
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", woff2: "font/woff2", wasm: "application/wasm", png: "image/png", svg: "image/svg+xml", ico: "image/x-icon", webmanifest: "application/manifest+json", glb: "model/gltf-binary", webp: "image/webp" };
/** What a page may load. Text from a stranger can then never fetch a picture or script from somewhere else and carry data out in its address.
 *  Scripts written inside a page are allowed by their hash, so an injected one is not. The payment window needs its maker's address on three pages. */
const OUTSIDE: Record<string, { script?: string; connect?: string; frame?: string; img?: string }> = { "/app": { script: "https://checkout.razorpay.com", connect: "https://*.razorpay.com", frame: "https://*.razorpay.com", img: "https://*.razorpay.com" } };
OUTSIDE["/driver"] = OUTSIDE["/driver-pay"] = OUTSIDE["/three"] = OUTSIDE["/app"]!;
export const policyFor = (path: string, html: string) => {
  const o = OUTSIDE[path] ?? {}, own = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]!).digest("base64")}'`), line = (...x: (string | undefined)[]) => x.filter(Boolean).join(" ");
  return [line("default-src 'self'"), line("script-src 'self' 'wasm-unsafe-eval'", ...own, o.script), "style-src 'self' 'unsafe-inline'", line("img-src 'self' data: blob:", o.img), "media-src 'self' data: blob:", line("connect-src 'self' data: blob:", o.connect), line("frame-src", o.frame ?? "'none'"), "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join("; ");
};
const IDLE = 15 * 60_000, MAX_LIVE = 150;

export function createApp(o: { db: Store; vault: Vault; guardian: Guardian; graph: Graph; mqttUrl?: string; ip?: (c: Context) => string }) {
  const { db, vault, guardian, graph } = o, trust = { vault, guardian, graph }, payments = new Payments(db, vault), loans = new Loans(db), app = new Hono(), rooms = new Map<string, Room>(), loading = new Map<string, Promise<Room | null>>();
  const link = o.mqttUrl ? new MqttLink(o.mqttUrl, (r, p) => vault.packSecret(r, p)) : null;
  if (link) link.onReport = (r, p, v, e, s, proof) => rooms.get(r)?.remoteReport(p, v, e, s, proof);

  const attach = (r: Room) => {
    r.link = link;
    for (const p of r.packs.values()) if (p.kind === "remote") link?.watch(r.id, p.id);
    rooms.set(r.id, r);
    return r;
  };
  /** Counts every payment the database marked as paid but the room has not seen, for example after a crash in between. */
  async function settle(r: Room) {
    for (const p of await payments.paid(r.id)) credit(r, p, p.payment_id);
  }
  const credit = (r: Room, p: { pack: string; amount: number; channel: "app" | "code" }, ref: string) => (r.hasPayment(ref) ? null : r.paid(p.pack, p.amount, p.channel, ref));
  async function open(id: string) {
    let r: Room | null | undefined = rooms.get(id);
    if (r?.stale) { rooms.delete(id); r.dispose(); r = null; } // another server saved it since: read it again
    if (!r && /^[a-z2-9]{10}$/.test(id)) {
      if (!loading.has(id)) loading.set(id, Room.load(db, id, trust).then(async (x) => { if (x) { attach(x); await settle(x); } return x; }).finally(() => loading.delete(id)));
      r = await loading.get(id);
    }
    if (!r) throw new HTTPException(404, { message: "This demo room does not exist." });
    r.touched = Date.now();
    return r;
  }
  const shared = new Shared(db, loans, open), before = (r: Room, machine: string) => shared.before(r, machine);

  // ---- limits: this is a public demo that can spend on speech and Claude ----
  const buckets = new Map<string, { n: number; until: number }>();
  const limit = (key: string, max: number, ms: number) => {
    const t = Date.now(), b = buckets.get(key);
    if (buckets.size > 20_000) for (const [k, v] of buckets) if (v.until < t) buckets.delete(k);
    if (!b || b.until < t) buckets.set(key, { n: 1, until: t + ms });
    else if (++b.n > max) throw new HTTPException(429, { message: "Too many requests. Please wait a little." });
  };
  const ip = o.ip ?? (() => "local"), DAY = 86_400_000;
  const paidCall = (c: Context, kind: string, perMinute: number, perDay: number) => { limit(`${kind}:${ip(c)}`, perMinute, 60_000); limit(`${kind}:all`, perDay, DAY); };
  const body = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => {
    const r = s.safeParse(await c.req.json().catch(() => ({})));
    if (!r.success) throw new HTTPException(400, { message: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    return r.data;
  };
  const staff = staffDesk({ vault, db, open, limit, ip });
  const consoleRoom = async (c: Context) => {
    const id = c.req.param("room")!;
    if (!staff.me(c) && !(await staff.sharedLink(id, "console", c.req.header("x-mohar-key")))) throw new HTTPException(403, { message: "Lender link needed." });
    return open(id);
  };
  const driverRoom = async (c: Context) => {
    const id = c.req.param("room")!, pack = c.req.param("pack")!;
    // The fleet knows how often this battery's phone was replaced, and so which link still counts.
    const room = await open(id), key = c.req.header("x-mohar-key"); room.get(pack);
    if (!vault.checkLink(id, room.linkFor(pack, "driver"), key)) throw new HTTPException(403, { message: "Driver link needed. If the phone was replaced, ask the lender for a new link." });
    return { room, pack };
  };

  const deskRoom = async (c: Context) => {
    const id = c.req.param("room")!;
    if (!guardian.checkDesk(id, c.req.header("x-mohar-key"))) throw new HTTPException(403, { message: "Guardian link needed." });
    return open(id);
  };

  app.onError((e, c) => {
    if (e instanceof RoomError) return c.json({ error: e.message }, e.status as 400);
    if (e instanceof HTTPException) return e.res ?? c.json({ error: e.message }, e.status);
    console.error(e);
    return c.json({ error: "Something went wrong on our side." }, 500);
  });
  app.use(async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Frame-Options", "DENY");
  });
  app.use("/api/*", bodyLimit({ maxSize: 1_500_000 }));
  // The people at a lender. Everything below this line knows who is calling.
  app.use("/api/rooms/:room/*", staff.door); app.route("/api/rooms", staff.api);
  // The models shrink by a third to a half, but the network in front of us does not know their type and leaves them as they are.
  const models = new Map<string, Promise<Uint8Array<ArrayBuffer>>>(), packed = (file: string, bytes: Uint8Array) => { let b = models.get(file); if (!b) models.set(file, b = new Promise((ok, no) => brotliCompress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }, (e, x) => (e ? no(e) : ok(new Uint8Array(x)))))); return b; };
  for (const [path, file] of Object.entries(PAGES))
    app.get(path, async (c) => { const bytes = await readFile(new URL(`../../web/${file}`, import.meta.url)); const small = file.endsWith(".glb") && /\bbr\b/.test(c.req.header("accept-encoding") ?? ""); return c.body(small ? await packed(file, bytes) : bytes, 200, { ...(file.endsWith(".html") && { "Content-Security-Policy": policyFor(path, bytes.toString()) }), "Content-Type": TYPES[file.split(".").at(-1)!]!, "Cache-Control": /\.(woff2|glb|webp)$/.test(file) ? "public, max-age=604800" : "no-cache", ...(small && { "Content-Encoding": "br" }), ...(file.endsWith(".glb") && { Vary: "Accept-Encoding" }) }); });

  for (const gone of ["/wifi", "/letter", "/things"]) app.get(gone, (c) => c.redirect("/ev", 301)); // these pages are gone, old links may not be
  // Two addresses from before: the banknote is the front page now, and the older story became the demo.
  app.get("/note", (c) => c.redirect("/", 301)); app.get("/story", (c) => c.redirect("/three", 301));
  app.get("/api/health", async (c) => { await db.query("SELECT 1"); return c.json({ ok: true, liveRooms: rooms.size }); });
  app.get("/api/capabilities", (c) => c.json({
    database: db.kind, graph: graph.engine, payments: payments.provider, speech: voiceProviders(), hearing: voiceProviders().includes("Sarvam"),
    advisor: advisorReady(), languages: voiceProviders().includes("Sarvam") ? TONGUES : {}, phoneCalls: callsReady(), mqtt: link ? { broker: link.url.replace(/\/\/.*@/, "//"), connected: link.connected } : null,
    simulated: ["vehicles and GPS", "battery hardware, cells and temperatures", "Bluetooth radio", "charging points", "firmware images (checked and staged, not executed)", "the guardian as a separate organisation (here it has its own key but runs on the same server)", ...(payments.provider === "simulated" ? ["UPI payment"] : []), ...(callsReady() ? [] : ["phone calls"])],
  }));
  app.get("/api/selftest", (c) => { limit(`self:${ip(c)}`, 10, 60_000); return c.json(selfTest(vault)); });

  app.post("/api/rooms", async (c) => {
    limit(`room:${ip(c)}`, 40, 3_600_000); // a hall full of visitors shares one address
    if (rooms.size >= MAX_LIVE) throw new HTTPException(503, { message: "The demo is full. Try again in a few minutes." });
    const abc = "abcdefghijkmnpqrstuvwxyz23456789", id = [...randomBytes(10)].map((b) => abc[b % 32]).join("");
    const r = attach(Room.create(id, trust));
    await r.save(db);
    // One visitor plays every part in the demo, so the visitor gets both links. In real use the lender would never see the guardian's.
    return c.json({ room: id, consoleKey: vault.linkKey(id, "console"), guardianKey: guardian.deskKey(id), apiKey: apiKey(vault, id), eventsKey: eventsKey(vault, id), secondKey: vault.linkKey(id, "second"), registryKey: vault.linkKey(id, "registry") });
  });
  app.get("/api/rooms/:room/public", async (c) => c.json((await open(c.req.param("room"))).publicJson()));

  // The open radio. No key on purpose: Bluetooth range is all an attacker needs.
  app.post("/api/rooms/:room/radio/:pack", async (c) => {
    limit(`radio:${ip(c)}`, 240, 60_000);
    const b = await body(c, z.object({ command: z.string().max(200).optional(), token: z.string().max(400).optional(), device: z.string().trim().min(1).max(40).default("unknown phone") }));
    const r = await open(c.req.param("room"));
    return c.json(r.radio(c.req.param("pack"), { device: b.device, ...(b.command !== undefined && { command: b.command }), ...(b.token !== undefined && { token: Buffer.from(b.token, "base64url") }) }));
  });
  // Live data over the same open radio. A battery with our agent answers only a phone that logged in, and encrypts the answer.
  const hexOf = (n: number) => z.string().regex(new RegExp(`^[0-9a-f]{${n * 2}}$`));
  app.post("/api/rooms/:room/radio/:pack/challenge", async (c) => { limit(`radio:${ip(c)}`, 240, 60_000); return c.json({ challenge: (await open(c.req.param("room"))).loginStart(c.req.param("pack")) }); });
  app.post("/api/rooms/:room/radio/:pack/login", async (c) => { limit(`radio:${ip(c)}`, 240, 60_000); const b = await body(c, z.object({ hello: hexOf(216) })); return c.json((await open(c.req.param("room"))).login(c.req.param("pack"), Buffer.from(b.hello, "hex"))); });
  app.get("/api/rooms/:room/radio/:pack/data", async (c) => { limit(`radio:${ip(c)}`, 240, 60_000); return c.json((await open(c.req.param("room"))).data(c.req.param("pack"))); });
  // What a sniffer near the vehicle would have recorded: the last sealed token this battery accepted.
  app.get("/api/rooms/:room/sniff/:pack", async (c) => {
    const r = await open(c.req.param("room")), id = c.req.param("pack");
    r.get(id);
    const row = r.audit.rows.findLast((x) => x.entry.includes('"kind":"sealed"') && x.entry.includes(`"pack":"${id}"`));
    return c.json({ token: row ? JSON.parse(row.entry).data.token : null });
  });

  // Anyone may ask a battery who it is: a buyer, a swap station, the police. No name, debt or place is in the answer.
  app.get("/api/passport/:room/:pack", async (c) => {
    limit(`passport:${ip(c)}`, 60, 60_000);
    const nonce = c.req.query("nonce") ?? "";
    if (!/^[0-9a-f]{64}$/.test(nonce)) throw new HTTPException(400, { message: "Send a fresh random number: nonce, 64 hex digits." });
    return c.json((await open(c.req.param("room"))).passport(c.req.param("pack"), Buffer.from(nonce, "hex"), c.req.query("copy") === "1"));
  });

  // What a phone hears after it scans the code on a charging point. `trick` plays the dishonest person.
  app.get("/api/charger/:room", async (c) => {
    limit(`charger:${ip(c)}`, 60, 60_000);
    const nonce = c.req.query("nonce") ?? "", trick = TRICKS.find((t) => t === (c.req.query("trick") ?? "none"));
    if (!/^[0-9a-f]{64}$/.test(nonce)) throw new HTTPException(400, { message: "Send a fresh random number: nonce, 64 hex digits." });
    if (!trick) throw new HTTPException(400, { message: "Unknown trick." });
    const r = await open(c.req.param("room"));
    return c.json(chargerAnswer(vault, r.id, nonce, trick, Math.floor(Date.now() / 1000)));
  });

  // ---- lender console ----
  app.get("/api/rooms/:room/state", async (c) => c.json((await consoleRoom(c)).stateJson()));
  app.post("/api/rooms/:room/clock", async (c) => {
    const r = await consoleRoom(c), b = await body(c, z.object({ speed: z.union([z.literal(0), z.literal(1), z.literal(10), z.literal(60)]).optional(), skipMinutes: z.number().int().min(1).max(20160).optional() }));
    if (b.speed !== undefined) r.speed = b.speed;
    if (b.skipMinutes) { limit(`skip:${r.id}`, 20, 60_000); r.advance(b.skipMinutes * 60); }
    r.dirty = true;
    return c.json({ now: r.now, speed: r.speed });
  });
  app.post("/api/rooms/:room/packs/:pack/:action", async (c) => {
    const r = await consoleRoom(c), id = c.req.param("pack"), p = r.get(id);
    switch (c.req.param("action")) {
      case "pause": return c.json(r.restrict(id, "SCHEDULE_PAUSE"));
      case "no-charge": return c.json(r.restrict(id, "NO_CHARGE"));
      case "limp": return c.json(r.restrict(id, "LIMP"));
      case "lift": return c.json(r.lift(id, "Lender lifted the limit."));
      case "answer-appeal": return c.json(r.answerAppeal(id, (await body(c, z.object({ words: z.string().trim().min(3).max(600) }))).words));
      case "clear-tamper": return c.json(r.clearTamper(id, (await body(c, z.object({ inspected: z.boolean() }))).inspected));
      case "tamper": r.tamper(id); return c.json({ ok: true });
      case "scan": { const b = await body(c, z.object({ station: z.string(), copy: z.boolean().default(false) })); return c.json(await r.scan(id, b.station, b.copy)); }
      case "technician-link": r.linkGiven("technician", id); return c.json({ key: vault.linkKey(r.id, r.crewLink("technician")) });
      case "collector-link": r.linkGiven("collector", id); return c.json({ key: vault.linkKey(r.id, r.crewLink("collector")) });
      case "papers-given": return c.json(r.papersGiven(id));
      case "theft-file": return c.json({ path: r.theftFile(id) });
      case "theft-back": return c.json(r.theftBack(id));
      case "driver-link": r.linkGiven("driver", id); return c.json({ key: vault.linkKey(r.id, r.linkFor(id, "driver")) });
      case "hired-link": r.linkGiven("hired", id); return c.json({ key: vault.linkKey(r.id, r.linkFor(id, "hired")) });
      case "new-phone": return c.json({ ...r.newPhone(id), key: vault.linkKey(r.id, r.linkFor(id, "driver")) });
      case "simulate": {
        const b = await body(c, z.object({ mode: z.enum(["auto", "drive", "park", "jam"]).optional(), online: z.boolean().optional(), reachable: z.boolean().optional(), sensorsOk: z.boolean().optional(), overheat: z.boolean().optional() }));
        if (b.mode) p.mode = b.mode;
        if (b.reachable !== undefined) p.reachable = b.reachable;
        if (b.sensorsOk !== undefined) p.sensorsOk = b.sensorsOk;
        if (b.overheat !== undefined) p.overheat = b.overheat;
        if (b.online !== undefined && p.kind !== "remote") r.setOnline(id, b.online);
        r.dirty = true;
        return c.json(r.packJson(p));
      }
      default: throw new HTTPException(404, { message: "Unknown action." });
    }
  });
  app.post("/api/rooms/:room/rotate-key", async (c) => { const r = await consoleRoom(c); return c.json(r.rotateKey((await body(c, z.object({ role: z.enum(["payments", "lender", "service"]) }))).role)); });
  app.post("/api/rooms/:room/freeze", async (c) => { const r = await consoleRoom(c), b = await body(c, z.object({ on: z.boolean(), why: z.string().trim().max(200).default("") })); return c.json(r.freeze(b.on, b.why)); });
  app.post("/api/rooms/:room/rollout", async (c) => { const r = await consoleRoom(c); return c.json(r.startRollout((await body(c, z.object({ kind: z.enum(["good", "crashes", "tampered"]) }))).kind)); });
  app.post("/api/rooms/:room/cash-settled", async (c) => { const r = await consoleRoom(c); return c.json(r.settleCash((await body(c, z.object({ agent: z.string().max(12) }))).agent)); });
  // Plays the payment provider's answer about money that is stuck. In real use this comes from the provider, not from a button.
  app.post("/api/rooms/:room/bank/:id", async (c) => { const r = await consoleRoom(c), x = r.bankAnswer(c.req.param("id"), (await body(c, z.object({ arrived: z.boolean() }))).arrived); await r.save(db); return c.json(x); });
  app.post("/api/rooms/:room/drill", async (c) => { const r = await consoleRoom(c); limit(`drill:${r.id}`, 6, 60_000); return c.json(r.drill()); });
  app.post("/api/rooms/:room/company-gone", async (c) => c.json((await consoleRoom(c)).companyGone()));
  // ---- a maker's own battery: a safety profile, checked by the same C code that later enforces it ----
  const count = z.number().int().min(0).max(0x7fff_ffff);
  const PROFILE = z.object({ busyActivity: count, busyMa: count, rest: count, restInUse: count, open: count, close: count, notice: count, workdays: z.boolean(), mayLimit: z.boolean(), onlySlower: z.boolean().default(false) }) satisfies z.ZodType<Profile>;
  app.get("/api/rules", (c) => c.json({ ...liveRules(), brake: fleetCap(500), hours: PROFILES.battery }));
  app.get("/api/commands", (c) => c.json(Object.values(COMMANDS)));
  app.get("/api/profiles", (c) => c.json(PROFILES));
  app.post("/api/profiles/check", async (c) => { limit(`profile:${ip(c)}`, 120, 60_000); const fault = profileFault(await body(c, PROFILE)); return c.json({ ok: !fault, why: FAULTS[fault] }); });
  app.post("/api/rooms/:room/machines", async (c) => {
    const r = await consoleRoom(c), b = await body(c, z.object({ title: z.string().trim().min(2).max(40), busyWord: z.string().trim().min(2).max(40), profile: PROFILE }));
    return c.json(r.addCustom(b));
  });
  app.post("/api/rooms/:room/devices", async (c) => {
    const r = await consoleRoom(c);
    if (!link) throw new HTTPException(503, { message: "No MQTT broker is configured on this server." });
    const d = r.addRemote("Edge device");
    link.watch(r.id, d.id);
    return c.json({ ...d, broker: link.url });
  });
  app.get("/api/rooms/:room/audit", async (c) => { const r = await consoleRoom(c); return c.json({ ...r.audit.verify(), names: staff.me(c) ? await staff.namesOf(r.id) : {}, rows: r.audit.rows.slice(-100).reverse().map((x) => ({ ...JSON.parse(x.entry), hash: x.hash })) }); });
  app.get("/api/rooms/:room/evidence/:pack", async (c) => { const r = await consoleRoom(c), id = c.req.param("pack"); return c.json(r.evidence(id), 200, { "Content-Disposition": `attachment; filename="mohar-evidence-${r.get(id).id}.json"` }); });
  app.get("/api/rooms/:room/campaigns", async (c) => { const r = await consoleRoom(c); return c.json({ engine: graph.engine, campaigns: await graph.campaigns(r.id, r.now - 86400) }); });
  app.get("/api/rooms/:room/trace/:pack", async (c) => { const r = await consoleRoom(c); return c.json({ engine: graph.engine, ...(await graph.trace(r.id, r.get(c.req.param("pack")).id)) }); });
  app.post("/api/rooms/:room/ask", async (c) => {
    const r = await consoleRoom(c), b = await body(c, z.object({ question: z.string().trim().min(3).max(400) }));
    if (advisorReady()) paidCall(c, "ask", 6, Number(process.env.ASK_PER_DAY ?? 300));
    return c.json(await ask(r, b.question));
  });
  app.post("/api/rooms/:room/ring", async (c) => {
    const r = await consoleRoom(c), b = await body(c, z.object({ phone: z.string().regex(/^\d{10}$/) }));
    paidCall(c, "ring", 1, 10);
    try { await ring(b.phone, "Fleet owner"); } catch (e) { throw new HTTPException(409, { message: (e as Error).message }); }
    r.audit.add(r.now, "call.placed", null, { reason: "attack alert", numberEnding: b.phone.slice(-2) });
    return c.json({ ok: true });
  });
  app.get("/api/rooms/:room/notices/:id/audio", async (c) => {
    const r = await consoleRoom(c), n = r.notices.find((x) => x.id === c.req.param("id"));
    if (!n) throw new HTTPException(404, { message: "No such notice." });
    if (voiceProviders().length) paidCall(c, "say", 20, Number(process.env.SPEECH_PER_DAY ?? 600));
    return c.json({ text: n.text, lang: n.lang, speech: await say(n.text, n.lang) });
  });
  const qr = async (c: Context, p: string) => {
    if (!/^\/[\w\-/?=&#.%]*$/.test(p) || p.startsWith("//")) throw new HTTPException(400, { message: "Only links to this site." });
    const origin = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || new URL(c.req.url).origin; // empty in a copied .env.example counts as not set
    return c.body(await QRCode.toString(origin + p, { type: "svg", margin: 1 }), 200, { "Content-Type": "image/svg+xml" });
  };
  app.get("/api/qr", (c) => qr(c, c.req.query("path") ?? "/"));
  // A link with a key goes in the body, so the key never lands in a server log.
  app.post("/api/qr", async (c) => qr(c, (await body(c, z.object({ path: z.string().max(1200) }))).path));

  // ---- financing day: three people, three links. The desk writes, the field proves, a second person decides ----
  const F = "/api/rooms/:room/finance";
  const financeRoom = async (c: Context, ...may: ("desk" | "field" | "second")[]) => {
    const id = c.req.param("room")!, key = c.req.header("x-mohar-key"), role = ([["desk", "console"], ["field", (await open(id)).crewLink("technician")], ["second", "second"]] as const).find(([, who]) => vault.checkLink(id, who, key))?.[0];
    if (staff.me(c) && may.length === 1 && may[0] === "field") throw new HTTPException(403, { message: "This step belongs to the technician's phone." });
    if (staff.me(c)) return { room: await open(id), role: may.includes("second") ? "second" as const : "desk" as const }; // the rules for each role were checked at the door
    if (role === "desk" || role === "second") await staff.sharedLink(id, role === "desk" ? "console" : "second", key);
    if (!role || (may.length && !may.includes(role))) throw new HTTPException(403, { message: role ? "Somebody else has to do this step." : "Link needed." });
    return { room: await open(id), role };
  };
  const APPLY = z.object({ pack: z.string().trim().regex(/^[A-Z0-9-]{4,16}$/, "a serial number of 4 to 16 letters, digits and dashes"), driver: z.string().trim().min(2).max(40), area: z.string().max(40), rupees: z.number().int().min(1000).max(500_000), rent: z.number().int().min(10).max(5000) });
  const applied = async (r: Room, b: z.infer<typeof APPLY>) => { const other = await loans.on(r.id, b.pack); if (other) throw new RoomError(409, `${b.pack} already carries loan ${other} in the loan book. Connect it from there.`); await before(r, b.pack); const { code, ...a } = r.apply({ pack: b.pack, driver: b.driver, area: b.area, principal: b.rupees * 100, dailyRent: b.rent * 100 }); return a; };
  app.get(F, async (c) => { const { room, role } = await financeRoom(c); return c.json(room.financeJson(role)); });
  app.post(F, async (c) => { const { room } = await financeRoom(c, "desk"); return c.json(await applied(room, await body(c, APPLY))); });
  app.post(`${F}/list`, async (c) => {
    const { room } = await financeRoom(c, "desk"), rows = (await body(c, z.object({ rows: z.array(z.unknown()).min(1).max(12) }))).rows;
    const read = async (x: unknown, i: number) => { const p = APPLY.safeParse(x); if (!p.success) return { line: i + 1, ok: false, why: p.error.issues.map((e) => (e.code === "invalid_type" ? `${e.path.join(".")} is missing or not a number.` : `${e.path.join(".")}: ${e.message}.`)).join(" ") }; try { return { line: i + 1, ok: true, why: (await applied(room, p.data)).id }; } catch (e) { return { line: i + 1, ok: false, why: (e as Error).message }; } }, out = [];
    for (const [i, x] of rows.entries()) out.push(await read(x, i)); // one after the other, so a number that is there twice is caught
    return c.json({ rows: out });
  });
  // The driver's phone is played by the page. In real use this code goes to the driver by text message and to nobody else.
  app.get(`${F}/:id/driver-phone`, async (c) => { const { room } = await financeRoom(c, "field"), a = room.applications.find((x) => x.id === c.req.param("id")); if (!a) throw new HTTPException(404, { message: "No such application." }); return c.json({ text: `${a.driver}: ${a.pack}, ₹${a.principal / 100}, ${a.terms ?? `₹${a.dailyRent / 100} a day`}. Any limit comes with 48 hours' notice, and a stop never starts while you drive. If you agree, tell the fitter ${a.code}.` }); });
  app.post(`${F}/:id/prove`, async (c) => { const { room } = await financeRoom(c, "field"); const { code, ...a } = room.proveNew(c.req.param("id")); return c.json(a); });
  app.post(`${F}/:id/agree`, async (c) => { const { room } = await financeRoom(c, "field"); limit(`agree:${room.id}`, 30, 60_000); const { code, ...a } = room.agreeNew(c.req.param("id"), (await body(c, z.object({ code: z.string().max(8) }))).code.trim()); return c.json(a); });
  app.post(`${F}/:id/fit`, async (c) => { const { room } = await financeRoom(c, "field"); const { code, ...a } = room.fitNew(c.req.param("id"), (await body(c, z.object({ note: z.string().trim().max(300).default("") }))).note); return c.json(a); });
  app.post(`${F}/:id/decide`, async (c) => { const { room } = await financeRoom(c, "second"), b = await body(c, z.object({ ok: z.boolean(), why: z.string().trim().max(300).default("") })); const { code, ...a } = await loans.alone(room.id, async () => {
    const no = b.ok && room.applications.find((x) => x.id === c.req.param("id"))?.loan, l = no ? await loans.find(room.id, no) : null, next = l && standing(l, room.now).nextDue;
    if (l && !next) throw new RoomError(409, "This loan was fully paid in the meantime. Nothing has to be connected.");
    const decide = () => room.decideNew(c.req.param("id"), b.ok, b.why, l && next ? { principal: l.total, paid: l.paid, dailyRent: perDay(l), paidUntil: Date.parse(`${next.date}T23:59:59+05:30`) / 1000 } : undefined), a = room.applications.find((x) => x.id === c.req.param("id") && !x.decided);
    return b.ok && a?.proved && a.agreed && a.fitted ? shared.take(room, a.pack, decide) : decide();
  }); await room.save(db); return c.json(a); });

  // ---- the loan book: what the lender has lent already ----
  app.route("/api/rooms/:room/loans", loanRoutes({ loans, before, db, limit, door: async (c) => ({ room: await consoleRoom(c), names: true }) }));

  // ---- lenders who warn each other about a battery that carries a loan already ----
  app.route("/api/rooms/:room/shared", sharedRoutes({ shared, db, limit, door: consoleRoom }));

  // ---- the collection agent's phone: plans a visit, takes cash, gives a receipt. It cannot limit anything ----
  const K = "/api/rooms/:room/collector";
  const cashRoom = async (c: Context) => {
    const id = c.req.param("room")!;
    const r = await open(id); if (!vault.checkLink(id, r.crewLink("collector"), c.req.header("x-mohar-key"))) throw new HTTPException(403, { message: "Agent link needed. If it worked before, ask the lender for a new one." });
    return r;
  };
  app.get(K, async (c) => c.json((await cashRoom(c)).collectJson()));
  app.post(`${K}/visits`, async (c) => { const r = await cashRoom(c), b = await body(c, z.object({ pack: z.string().max(16) })), v = r.planVisit(b.pack); return c.json({ from: v.from, until: v.until }); });
  app.post(`${K}/cash`, async (c) => { const r = await cashRoom(c), b = await body(c, z.object({ id: z.uuid(), pack: z.string().max(16), rupees: z.number().int().min(1).max(20_000) })), x = r.takeCash({ id: b.id, pack: b.pack, amount: b.rupees * 100 }); await r.save(db); return c.json(x); });

  // ---- the technician's phone: finds work, carries sealed commands, and cannot limit anything ----
  const T = "/api/rooms/:room/technician";
  const techRoom = async (c: Context) => {
    const id = c.req.param("room")!;
    const r = await open(id); if (!vault.checkLink(id, r.crewLink("technician"), c.req.header("x-mohar-key"))) throw new HTTPException(403, { message: "Technician link needed. If it worked before, ask the lender for a new one." });
    return r;
  };
  app.get(T, async (c) => c.json((await techRoom(c)).workJson()));
  app.post(`${T}/visits`, async (c) => { const r = await techRoom(c), b = await body(c, z.object({ id: z.uuid(), pack: z.string().max(16), inspected: z.boolean(), note: z.string().trim().max(600).default(""), at: z.number().int() })); return c.json(r.visit(b)); });

  // ---- the complaints register: the lender and the guardian read the same list ----
  app.get("/api/rooms/:room/register", async (c) => {
    const id = c.req.param("room"), key = c.req.header("x-mohar-key");
    if (!staff.me(c) && !guardian.checkDesk(id, key) && !(await staff.sharedLink(id, "console", key))) throw new HTTPException(403, { message: "Lender or guardian link needed." });
    return c.json((await open(id)).registerJson());
  });

  // ---- the guardian's desk: its own link, which the lender's key does not open ----
  const G = "/api/rooms/:room/guardian";
  app.get(G, async (c) => c.json((await deskRoom(c)).deskJson()));
  app.post(`${G}/desk`, async (c) => { const r = await deskRoom(c); r.setDesk((await body(c, z.object({ on: z.boolean() }))).on); return c.json(r.deskJson()); });
  app.post(`${G}/asks/:id`, async (c) => { const r = await deskRoom(c), b = await body(c, z.object({ agree: z.boolean(), why: z.string().trim().max(600).default("") })); return c.json(r.decideAsk(c.req.param("id"), b.agree, b.why)); });
  app.post(`${G}/appeals/:id`, async (c) => { const r = await deskRoom(c), b = await body(c, z.object({ favour: z.enum(["user", "lender"]), why: z.string().trim().min(3).max(600), days: z.number().int().min(1).max(31).optional() })); return c.json(r.rule(c.req.param("id"), b.favour, b.why, b.days)); });
  app.post(`${G}/area`, async (c) => { const r = await deskRoom(c), b = await body(c, z.object({ area: z.string().max(40), why: z.enum(["flood", "curfew", "payments down"]), days: z.number().int().min(1).max(7) })); return c.json(r.protectArea(b.area, b.why, b.days)); });
  app.get(`${G}/evidence/:pack`, async (c) => { const r = await deskRoom(c); return c.json(r.evidence(c.req.param("pack"))); });

  // ---- the owner's app and the companies: each side proves itself, then the owner signs a permit ----
  app.route("/api/v1/connect", connectRoutes({ vault, db, open, limit, ip }));
  app.route("/api/v1", publicApi({ vault, db, loans, before, open, limit }));

  // ---- a hired driver: sees whether it is safe to drive, never what the owner owes ----
  const H = "/api/rooms/:room/hired/:pack";
  const hiredRoom = async (c: Context) => {
    const id = c.req.param("room")!, pack = c.req.param("pack")!, room = await open(id); room.get(pack);
    if (!vault.checkLink(id, room.linkFor(pack, "hired"), c.req.header("x-mohar-key"))) throw new HTTPException(403, { message: "Hired driver's link needed." });
    return { room, pack };
  };
  app.get(H, async (c) => { const { room, pack } = await hiredRoom(c); return c.json(room.hiredJson(pack)); });
  app.post(`${H}/emergency`, async (c) => { const { room, pack } = await hiredRoom(c); return c.json(room.emergency(pack)); });

  // ---- driver ----
  const D = "/api/rooms/:room/driver/:pack";
  app.get(D, async (c) => {
    const { room, pack } = await driverRoom(c), p = room.packJson(room.get(pack));
    const want = c.req.query("lang"), explain = room.explain(pack, want === "hi" || want === "en" ? want : undefined), tongue = c.req.query("tongue") ?? "";
    let spoken: string | null = null;
    if (TONGUES[tongue]) { if (!translated(explain.en, tongue)) paidCall(c, "translate", 20, Number(process.env.SPEECH_PER_DAY ?? 600)); spoken = await translate(explain.en, tongue); }
    return c.json({ now: room.now, pack: p, explain: spoken ? { ...explain, text: spoken, lang: tongue, machine: true } : explain, notices: room.notices.filter((n) => n.pack === pack && n.delivered).slice(-5).reverse(), codes: room.openCodes(pack), provider: payments.provider, razorpayKey: payments.publicKey });
  });
  app.post(`${D}/order`, async (c) => {
    const { room, pack } = await driverRoom(c), b = await body(c, z.object({ days: z.number().int().min(1).max(31), channel: z.enum(["app", "code"]).default("app") }));
    limit(`order:${ip(c)}`, 30, 60_000);
    const { loan } = room.get(pack), left = loan.principal - loan.paid;
    if (!room.view(room.get(pack))) throw new HTTPException(409, { message: "This battery has not reported yet. Nothing was charged. Try again in a minute." });
    if (left <= 0) throw new HTTPException(409, { message: "This battery is fully paid." });
    if (b.channel === "code") {
      const bad = room.canIssueCodes(pack, b.days).find((x) => !x.ok);
      if (bad) throw new HTTPException(409, { message: `${bad.rule}. ${bad.detail} Use those first.` });
    }
    return c.json(await payments.create({ room: room.id, pack, amount: Math.min(left, b.days * loan.dailyRent), channel: b.channel }));
  });
  app.post(`${D}/stuck`, async (c) => {
    const { room, pack } = await driverRoom(c), b = await body(c, z.object({ ref: z.string().trim().regex(/^\d{12}$/, "the bank's reference has 12 digits"), rupees: z.number().int().min(1).max(100_000) })), x = room.claimPaid(pack, b.ref, b.rupees * 100);
    return c.json({ ...x, text: claimed(room.get(pack).lang, x), en: claimed("en", x) });
  });
  // One text message. A payment by text stands in for UPI 123PAY, which lets a simple phone pay by calling a number.
  app.post(`${D}/sms`, async (c) => {
    const { room, pack } = await driverRoom(c), { text } = await body(c, z.object({ text: z.string().trim().min(1).max(160) })), p = room.get(pack), cmd = readSms(text, room.now), out = (r: { text: string; en: string }) => c.json({ ...r, parts: smsParts(r.text) });
    limit(`sms:${ip(c)}`, 60, 60_000);
    if (cmd.do !== "pay") return out(room.sms(pack, cmd));
    const no = (why: [string, string]) => out({ text: SMS.cannotPay(p.lang, p.lang === "hi" ? why[0] : why[1]), en: SMS.cannotPay("en", why[1]) }), left = p.loan.principal - p.loan.paid;
    if (payments.provider !== "simulated") return no(["123PAY अभी नहीं जुड़ा।", "123PAY is not connected yet."]);
    if (left <= 0) return no(["कुछ बाकी नहीं।", "Nothing is due."]);
    const days = Math.min(31, cmd.n && cmd.n <= 31 ? cmd.n : 0), amount = Math.min(left, cmd.n && cmd.n > 31 ? cmd.n * 100 : Math.max(1, days) * p.loan.dailyRent), channel = p.online ? "app" : "code" as const;
    if (channel === "code" && room.canIssueCodes(pack, Math.max(1, Math.floor(amount / p.loan.dailyRent))).some((x) => !x.ok)) return no(["पहले पुराने कोड डालें।", "Use your old codes first."]);
    const o = await payments.create({ room: room.id, pack, amount, channel }), proof = payments.simulatePay(o.orderId), paid = await payments.capture(o.orderId, proof.paymentId), r = paid && credit(room, paid, proof.paymentId);
    await room.save(db); if (!r) return no(["फिर कोशिश करें।", "Try again."]);
    const say = (l: "hi" | "en") => SMS.paid(l, { rupees: amount / 100, days: r.days }) + (r.codes.length ? ` ${SMS.codes(l, r.codes)}` : "");
    return out({ text: say(p.lang), en: say("en") });
  });
  app.post(`${D}/simulate-upi`, async (c) => { await driverRoom(c); return c.json(payments.simulatePay((await body(c, z.object({ orderId: z.string().startsWith("sim_") }))).orderId)); });
  app.post(`${D}/confirm`, async (c) => {
    const { room, pack } = await driverRoom(c), b = await body(c, z.object({ orderId: z.string().max(80), paymentId: z.string().max(80), signature: z.string().max(200) }));
    if (!payments.proofOk(b.orderId, b.paymentId, b.signature)) throw new HTTPException(400, { message: "Payment proof did not check out." });
    const order = await payments.order(b.orderId);
    if (order?.room !== room.id || order.pack !== pack) throw new HTTPException(400, { message: "This payment is for another battery." });
    const paid = await payments.capture(b.orderId, b.paymentId);
    if (!paid) { await settle(room); await room.save(db); return c.json({ already: true }); }
    const r = credit(room, paid, b.paymentId);
    await room.save(db);
    return c.json(r ?? { already: true });
  });
  app.post(`${D}/code`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.code(pack, (await body(c, z.object({ code: z.string().max(20) }))).code)); });
  app.post(`${D}/phone-pass`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.phonePass(pack, (await body(c, z.object({ phone: hexOf(32) }))).phone)); });
  app.post(`${D}/emergency`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.emergency(pack)); });
  app.post(`${D}/dispute`, async (c) => { const { room, pack } = await driverRoom(c); const b = await body(c, z.object({ reason: z.enum(REASONS).exclude(["stolen"]).default("other"), words: z.string().trim().max(600).default(""), days: z.number().int().min(1).max(31).optional() })), a = room.appeal(pack, b.reason, b.words, b.days ?? null); return c.json({ ok: true, protects: a.protects }); });
  app.post(`${D}/medical`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.medical(pack)); });
  // The driver holds the same proof as the lender, and does not have to ask the lender for it.
  app.get(`${D}/evidence`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.evidence(pack), 200, { "Content-Disposition": `attachment; filename="mohar-evidence-${room.get(pack).id}.json"` }); });
  app.post(`${D}/stolen`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.reportStolen(pack, (await body(c, z.object({ words: z.string().trim().max(600).default("") }))).words)); });
  app.post(`${D}/stolen/police`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.theftFir(pack, (await body(c, z.object({ fir: z.string().trim().regex(/^[\w/ .-]{2,40}$/, "letters, digits, dashes and slashes only") }))).fir)); });
  app.post(`${D}/stolen/back`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.theftBack(pack)); });
  app.get(`${D}/theft-file`, async (c) => { const { room, pack } = await driverRoom(c); return c.json({ path: room.theftFile(pack) }); });
  app.get(`${D}/closing`, async (c) => { const { room, pack } = await driverRoom(c); return c.json({ path: room.closing(pack) }); });
  app.get(`${D}/record`, async (c) => { const { room, pack } = await driverRoom(c); return c.json({ path: room.record(pack) }); });
  app.get(`${D}/privacy`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.privacy(pack)); });
  app.post(`${D}/consent`, async (c) => { const { room, pack } = await driverRoom(c), b = await body(c, z.object({ item: z.enum(["limits", "location", "voice"]), on: z.boolean() })); return c.json(room.consent(pack, b.item, b.on)); });
  app.get(`${D}/my-data`, async (c) => { const { room, pack } = await driverRoom(c); return c.json(room.myData(pack), 200, { "Content-Disposition": `attachment; filename="my-data-${room.get(pack).id}.json"` }); });
  /** Speech from the request, or null when there is none. The driver must have agreed to it first. */
  const listen = async (c: Context, room: Room, pack: string) => {
    if (!c.req.header("content-type")?.includes("multipart/form-data")) return null;
    if (!room.get(pack).consents.voice) throw new HTTPException(403, { message: "Agree to voice first, under My data." });
    const f = (await c.req.formData()).get("audio");
    if (!(f instanceof Blob)) throw new HTTPException(400, { message: "No audio." });
    paidCall(c, "hear", 10, Number(process.env.SPEECH_PER_DAY ?? 600));
    try { return await hear(f); } catch (e) { console.error("hearing:", (e as Error).message); return null; }
  };
  // Two steps on purpose. This one only fills in a form from the driver's words.
  app.post(`${D}/promise/read`, async (c) => {
    const { room, pack } = await driverRoom(c), heard = await listen(c, room, pack);
    const words = heard?.text ?? (c.req.header("content-type")?.includes("json") ? (await body(c, z.object({ words: z.string().trim().min(2).max(400) }))).words : "");
    if (!words) throw new HTTPException(422, { message: "I could not hear that. Pick a date instead." });
    if (advisorReady()) paidCall(c, "ask", 6, Number(process.env.ASK_PER_DAY ?? 300));
    const r = await readPromise(words, room.now).catch((e) => { console.error("promise:", (e as Error).message); return null; });
    return c.json({ heard: words, read: r && { ...r, date: r.date && /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : null } });
  });
  // This one asks the rules. No model is involved.
  app.post(`${D}/promise`, async (c) => {
    const { room, pack } = await driverRoom(c), b = await body(c, z.object({ amountRupees: z.number().int().min(1).max(100_000), date: z.iso.date() }));
    return c.json(room.promise(pack, b.amountRupees * 100, Date.parse(`${b.date}T20:00:00+05:30`) / 1000));
  });
  app.post(`${D}/ask`, async (c) => {
    const { room, pack } = await driverRoom(c), heard = await listen(c, room, pack), tongue = c.req.query("tongue") ?? "";
    if (voiceProviders().length) paidCall(c, "say", 20, Number(process.env.SPEECH_PER_DAY ?? 600));
    const a = room.explain(pack, heard?.lang);
    const other = TONGUES[tongue] ? await translate(a.en, tongue) : null, text = other ?? a.text, lang = other ? tongue : a.lang;
    return c.json({ heard: heard?.text ?? null, text, lang, speech: await say(text, lang) });
  });

  app.post("/api/webhooks/razorpay", async (c) => {
    const raw = await c.req.text();
    if (!payments.webhookOk(raw, c.req.header("x-razorpay-signature") ?? "")) return c.json({ error: "bad signature" }, 401);
    const e = JSON.parse(raw), pay = e.payload?.payment?.entity;
    if (e.event === "payment.captured" && pay?.order_id) {
      const order = await payments.order(pay.order_id);
      if (order && order.status === "created" && order.amount === pay.amount) {
        const room = await open(order.room), paid = await payments.capture(pay.order_id, pay.id);
        if (paid) { credit(room, paid, pay.id); await room.save(db); }
      }
    }
    return c.json({ ok: true });
  });

  // ---- heartbeat ----
  let ticks = 0, saving = false;
  const beat = setInterval(() => {
    ticks++;
    for (const r of rooms.values()) {
      if (r.speed && Date.now() - r.touched < 60_000) { const carry = (r as { carry?: number }).carry ?? 0, s = carry + r.speed; r.advance(s - (s % 5)); (r as { carry?: number }).carry = s % 5; }
      if (link && ticks % 5 === 0) for (const p of r.packs.values()) if (p.kind === "remote") { link.time(r.id, p.id, r.now); if (p.online && Date.now() - p.remoteSeen > 20_000) p.online = false; }
    }
    if (ticks % 10 === 0 && !saving) { saving = true; void saveAll().finally(() => (saving = false)); }
  }, 1000);
  async function saveAll() {
    for (const [id, r] of rooms) {
      try {
        if (r.stale) continue;
        await r.save(db);
        if (Date.now() - r.touched > IDLE && !r.dirty) { rooms.delete(id); r.dispose(); }
      } catch (e) { console.error("save:", (e as Error).message); }
    }
  }
  return { app, rooms, async close() { clearInterval(beat); await saveAll(); await link?.close(); await graph.close(); await db.close(); } };
}
