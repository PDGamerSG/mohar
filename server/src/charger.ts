// A charging point that proves who it is before anybody pays. The charger itself is simulated here; the signatures are real.
import { createHash, randomBytes, sign } from "node:crypto";
import { privateKey, type Vault } from "./vault.ts";

export type Charger = { id: string; name: string; place: string; payee: string; /** paise for one unit (kWh) */ price: number };
/** Two invented operators in a demo town. */
export const CHARGERS: Charger[] = [
  { id: "CP-LAXMI-02", name: "Laxmi Nagar metro, plug 2", place: "Laxmi Nagar", payee: "Yamuna Charging", price: 1400 },
  { id: "CP-ROHINI-05", name: "Rohini sector 10, plug 5", place: "Rohini", payee: "Uttar Plug Points", price: 1650 },
];
/** What a dishonest person can put on or in front of a charging point. "none" is the honest one. */
export const TRICKS = ["none", "sticker", "copy", "price", "other"] as const;
export type Trick = (typeof TRICKS)[number];
/** An answer is good for this long. After that the phone asks again. */
export const OFFER_SECONDS = 120;

/** The number the charger shows on its own screen. It depends on the phone's random number, so two chargers never agree by habit. */
export const screenNumber = (id: string, nonce: string) => String(createHash("sha256").update(`MOHAR-SCREEN:${id}:${nonce}`).digest().readUInt32BE() % 10_000).padStart(4, "0");

/** Everything the phone hears after scanning the code at the first charger, with one trick played on it.
 *  `screen` is what the driver sees with their own eyes on the battery in front of them. */
export function answer(vault: Vault, room: string, nonce: string, trick: Trick, now: number) {
  const here = CHARGERS[0]!, screen = (c: Charger) => screenNumber(c.id, nonce);
  // A plain payment sticker. Nothing behind it can sign, so there is nothing to check.
  if (trick === "sticker") return { room, nonce, standingAt: here.name, screen: null, answer: null, sticker: { asksFor: "Fast EV Charge Helpdesk" } };
  const c = trick === "other" ? CHARGERS[1]! : here;
  const { chargerKey, certificate } = vault.certifyCharger(room, c);
  const offer = JSON.stringify({ kind: "charge-offer", room, id: c.id, name: c.name, payee: c.payee, price: c.price, nonce, until: now + OFFER_SECONDS });
  // A copied label brings the right number and the right certificate, but not the key inside the charger.
  const signature = (trick === "copy" ? sign(null, Buffer.from(`MOHAR-OFFER:${offer}`), privateKey(randomBytes(32))) : vault.signOffer(room, c.id, offer)).toString("hex");
  return {
    room, nonce, standingAt: here.name, sticker: null,
    // The honest charger was never asked when the sticker belongs to another one, so its screen shows no number.
    screen: trick === "other" || trick === "copy" ? null : screen(here),
    answer: { registryKey: vault.auditPublic(room).toString("hex"), chargerKey, certificate, offer: trick === "price" ? offer.replace(`"price":${c.price}`, `"price":${c.price * 3}`) : offer, signature },
  };
}
