import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { MemoryGraph } from "../src/graph.ts";
import { Guardian } from "../src/guardian.ts";
import { readSms, smsParts } from "../src/sms.ts";
import { openStore } from "../src/store.ts";
import { Vault } from "../src/vault.ts";

const NOW = 1_800_007_200; // 15 January 2027
test("one word is enough, in both scripts and with Hindi digits", () => {
  for (const [t, want] of [["BAL", "balance"], ["बाकी", "balance"], ["बाक़ी कितना", "balance"], ["pay 2", "pay"], ["पैसा २", "pay"], ["CODE", "code"], ["कौन आ रहा", "who"], ["galat", "wrong"], ["ग़लत", "wrong"], ["खराब", "broken"], ["ख़राब है", "broken"], ["बीमार ३", "ill"], ["UNLOCK", "unlock"], ["hello", "help"], ["payment kab", "help"]] as const) assert.equal(readSms(t, NOW).do, want, t);
  assert.equal(readSms("पैसा २", NOW).n, 2); assert.deepEqual([readSms("LATER 25 700", NOW).date, readSms("LATER 25 700", NOW).rupees], ["2027-01-25", 700]); assert.equal(readSms("LATER 5 700", NOW).date, "2027-02-05", "a day that has passed means next month"); assert.equal(readSms("LATER 31 700", NOW + 31 * 86400).date, null, "there is no 31 February");
  assert.equal(smsParts("a".repeat(160)), 1); assert.equal(smsParts("a".repeat(161)), 2); assert.equal(smsParts("क".repeat(70)), 1); assert.equal(smsParts("क".repeat(71)), 2);
});

test("a simple phone pays, gets a code without network, appeals; a hired driver sees no debt; a lost phone is locked out", async (t) => {
  const s = createApp({ db: await openStore("", ""), vault: new Vault("test-master-key-test-master-key-0"), guardian: new Guardian("test-guardian-key-test-guardian-0"), graph: new MemoryGraph() }); t.after(() => s.close());
  const go = async (path: string, key: string, body?: unknown) => { const r = await s.app.request(path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-mohar-key": key }, ...(body !== undefined && { body: JSON.stringify(body) }) }); return { status: r.status, json: (await r.json()) as any }; };
  const f = (await go("/api/rooms", "", {})).json, R = `/api/rooms/${f.room}`, id = "DL-ER-0412", link = async (pack: string, w: string) => (await go(`${R}/packs/${pack}/${w}`, f.consoleKey, {})).json.key, key = await link(id, "driver-link"), sms = async (text: string, pack = id, k = key) => (await go(`${R}/driver/${pack}/sms`, k, { text })).json;
  assert.match((await sms("BAL")).en, /On\. Due Rs 700/); assert.match((await sms("PAY 2")).en, /Rs 700 received\. 2 day/); assert.match((await sms("BAL")).en, /Paid until/); assert.match((await sms("WHO")).en, /No agent is coming/);
  const k2 = await link("DL-ER-0415", "driver-link"), off = await sms("PAY 1", "DL-ER-0415", k2); assert.match(off.en, /Code \d{3} \d{3} \d{3}/, "her battery has no network, so she gets a code"); const room = s.rooms.get(f.room)!; assert.equal(room.code("DL-ER-0415", /Code ([\d ]+)/.exec(off.en)![1]!.replace(/\D/g, "")).accepted, true);
  for (const w of ["BAL", "WHO", "CODE", "UNLOCK", "LATER 1 1"]) assert.ok((await sms(w)).parts <= 2, w); assert.match((await sms("खराब")).en, /Sent to the guardian/); assert.equal(room.workJson().jobs.some((j) => j.pack === id && j.what === "fault"), true);
  assert.match((await sms("SENT")).en, /12-digit/); assert.match((await sms("SENT 512345678901 350")).en, /looking for 350 rupees.*No limit can start/); assert.match((await sms("भेजा 350 512345678901")).en, /looking for 350/); assert.equal(room.stuck.length, 1);
  assert.equal((await go(`${R}/bank/${room.stuck[0]!.id}`, key, { arrived: true })).status, 403, "the driver cannot play the bank"); assert.equal((await go(`${R}/bank/${room.stuck[0]!.id}`, f.consoleKey, { arrived: true })).json.days, 1); assert.equal((await go(`${R}/driver/${id}/stuck`, key, { ref: "12", rupees: 5 })).status, 400);
  assert.match((await sms("चोरी")).en, /Theft noted, case [0-9A-F]{8}/); assert.equal((await go(`${R}/driver/${id}/dispute`, key, { reason: "stolen" })).status, 400, "only a recovered battery asks for these days"); assert.match((await go(`${R}/driver/${id}/theft-file`, key)).json.path, /^\/paper#d=/); assert.equal((await go(`${R}/driver/${id}/stolen/back`, key, {})).status, 200);
  const h = await link(id, "hired-link"), view = (await go(`${R}/hired/${id}`, h)).json; assert.equal(view.on, true); assert.doesNotMatch(JSON.stringify(view), /loan|principal|"due"|Ramesh/); assert.equal((await go(`${R}/driver/${id}`, h)).status, 403); assert.equal((await go(`${R}/hired/${id}`, key)).status, 403);
  const fresh = (await go(`${R}/packs/${id}/new-phone`, f.consoleKey, {})).json; assert.equal(fresh.battery, "accepted"); assert.equal((await go(`${R}/driver/${id}`, key)).status, 403); assert.equal((await go(`${R}/hired/${id}`, h)).status, 403); assert.equal((await go(`${R}/driver/${id}`, fresh.key)).status, 200);
});
