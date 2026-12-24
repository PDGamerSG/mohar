import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, CHARGERS, OFFER_SECONDS, screenNumber, type Trick } from "../src/charger.ts";
import { Vault } from "../src/vault.ts";
// @ts-expect-error plain JavaScript shared with the browser
import { chargerNumber, checkCharger } from "../../web/checks.js";

const vault = new Vault("test-master-key-test-master-key-0"), ROOM = "roomroom22", NOW = 1_800_000_000, NONCE = "ab".repeat(32);
const ask = (trick: Trick, nonce = NONCE) => answer(vault, ROOM, nonce, trick, NOW);
const failed = async (x: unknown, nonce = NONCE, now = NOW) => { const r = await checkCharger(x, nonce, now); return r.checks.filter((c: any) => !c.ok).map((c: any) => c.what); };

test("an honest charger passes, and its screen shows the phone's number", async () => {
  const x = ask("none"), r = await checkCharger(x, NONCE, NOW);
  assert.equal(r.genuine, true); assert.equal(r.offer.payee, CHARGERS[0]!.payee); assert.equal(r.offer.price, CHARGERS[0]!.price);
  assert.equal(r.offer.number, x.screen); assert.equal(await chargerNumber("CP-X", NONCE), screenNumber("CP-X", NONCE));
});
test("a payment sticker, a copied label and a changed price all fail", async () => {
  assert.equal((await failed(ask("sticker"))).length, 1);
  assert.deepEqual(await failed(ask("copy")), ["The charger itself signed this price"]);
  assert.deepEqual(await failed(ask("price")), ["The charger itself signed this price"]);
  for (const t of ["sticker", "copy", "price"] as const) assert.equal((await checkCharger(ask(t), NONCE, NOW)).offer, null, "no price is shown to pay");
});
test("a sticker from another genuine charger has good signatures, so only the screen gives it away", async () => {
  const x = ask("other"), r = await checkCharger(x, NONCE, NOW);
  assert.equal(r.genuine, true); assert.notEqual(r.offer.name, x.standingAt); assert.equal(x.screen, null);
});
test("yesterday's answer and an answer for another phone are refused", async () => {
  assert.deepEqual(await failed(ask("none"), "cd".repeat(32)), ["It answered this phone, just now"]);
  assert.deepEqual(await failed(ask("none"), NONCE, NOW + OFFER_SECONDS + 1), ["It answered this phone, just now"]);
});
test("nobody can redirect the money, not even with a genuine charger's certificate", async () => {
  const x = ask("none"), offer = x.answer!.offer.replace(CHARGERS[0]!.payee, "Helpdesk"), thief = ask("other");
  assert.equal((await failed({ ...x, answer: { ...x.answer!, offer } })).length, 2);
  assert.ok((await failed({ ...x, answer: { ...x.answer!, chargerKey: thief.answer!.chargerKey } })).length);
  assert.ok((await failed({ ...x, answer: { ...x.answer!, offer: "not json" } })).length);
});
