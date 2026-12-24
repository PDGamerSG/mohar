# Threat model

What Mohar protects, from whom, how, and where that ends. This is our own analysis. No outside expert has reviewed it, and it is not a certificate.

## What we protect

1. **The person on the road.** Power must never go off while the vehicle is moving.
2. **Paid time.** No order can take back days that are paid for. The battery's own removal alarm is the exception: 30 minutes after a battery is pulled out, it cuts its power once parked, without a seal or notice.
3. **Money at a charger.** It should reach the charger's owner.
4. **Privacy.** A company sees only what the owner allowed. A lender sees a place to about 1 km, except during a removal alarm or a reported theft.
5. **The record.** Nobody can change or hide an entry unseen.

## Who attacks, and what stops them

| Attacker | What they try | What stops it | Where |
| --- | --- | --- | --- |
| Stranger with an app | Sends an order over the radio | Every order needs an Ed25519 seal | `firmware/src/mohar_agent.c` |
| Eavesdropper | Records an order and plays it again | A counter and an expiry in each order | `firmware/src/mohar_agent.c` |
| Eavesdropper | Reads live data | The phone logs in, and the battery encrypts the answer | `firmware/src/mohar_login.c` |
| Unfair lender | Stops a driver early, or without notice | The battery itself checks notice, paid time and hours. A second seal from the guardian | `mohar_agent.c`, `server/src/guardian.ts` |
| Thief with every lender key | Stops a city | The battery wants the guardian's seal. The guardian reads the battery's own report and signs at most a tenth of the fleet, or three, in 24 hours | `server/src/guardian.ts` |
| Dishonest server code | Seals an order without the rules | The vault signs only an object that the rules engine made | `server/src/policy.ts`, `vault.ts` |
| Fake charger | Puts a sticker over the code | Two signatures over the phone's fresh number, and four digits on the charger's screen | `server/src/charger.ts`, `web/checks.js` |
| Fake company | Asks an owner for a permit | The registry's signature, checked on the phone. Names that look alike count as one name | `server/src/connect.ts` |
| Company that wants more | Bills above the limit, or after the end | Checked at each use, in one database statement | `server/src/connect.ts` |
| Dismissed employee | Uses an old link, or a recorded call | Signed calls with a time, each accepted once. Links stop with the person | `server/src/staff.ts` |
| Seller of a copied battery | Prints a genuine number on a copy | The battery signs a fresh number with a key made inside it | `mohar_agent.c`, `/battery` |
| Dishonest record keeper | Changes or hides an entry | A hash chain, a count for each battery, and a signature. The browser checks them | `server/src/store.ts`, `web/checks.js` |
| Firmware thief | Sends old, changed or broken firmware | Two seals, a hash and a version number. The battery goes back if the new version is not healthy in ten minutes | `mohar_agent.c` |
| Text from a stranger | Hides an instruction for the AI in a name | Claude has no tool that changes anything, and never sees a key | `server/src/advisor.ts` |
| A payment company's script gone bad | Reaches the owner's key in the Android app | The app loads nothing from other sites and lets only the owner's page use the key. A real payment opens in the browser. In a browser this script shares our address, so there it is trusted | `android/`, `Rules.kt` |
| Forged account code | Replaces a driver's good key | A new key is tried before it is kept, and a phone with accounts asks first | `web/accounts.js`, `web/phone.js` |
| Text from a stranger | Puts a script into a page | A Content-Security-Policy on each page, with inline scripts allowed by hash | `server/src/app.ts` |

## If something fails

| What fails | What happens |
| --- | --- |
| The network | The battery keeps running. Paid codes and phone-carried orders still work |
| The company disappears | Batteries keep working, and the guardian can free all of them |
| The guardian disappears | No new limit is possible. We chose that it fails towards the driver |
| A sensor breaks | The battery counts as moving, so it does not stop |
| Nobody pays and nobody sends anything | The battery slows down after the grace period and stays on |

## What is not protected

- **Rewiring.** Somebody with tools can go around any electronic switch.
- **Guardian and lender together.** They can limit a driver who is late. They still cannot skip the notice, take back paid time or cut a moving vehicle.
- **The whole server, in this prototype.** All lender keys come from one master secret, and the guardian runs in the same process with a second secret. Whoever takes the machine has both. Real use needs a hardware module, and a guardian somewhere else.
- **The simulated batteries' own keys.** The server derives them. A real battery makes its key itself.
- **A sticker scanned with another app.** Mohar never sees it.
- **An unlocked phone or laptop.** Whoever holds it can act as that person.
- **The keypad.** Five wrong codes lock it for an hour, so a passer-by can block codes, but not payments over the network.
- **The login protocol.** Its parts are standard, from Monocypher. The exchange is our own.

## Secrets

- Signing keys are derived in `server/src/vault.ts` and `guardian.ts`. They are never stored and never returned.
- A link's key stands after the `#` in the address, so a browser does not send it to the server's log.
- `.env` is ignored by Git. The live server's secrets are kept at the host, see [deployment](../operations/deployment.md).
- Payments accept test keys only. The server refuses to start with a live Razorpay key.

## Tell us about a hole

Open an [issue](https://github.com/PDGamerSG/mohar/issues) for anything that is not dangerous to publish. This is a prototype, and it guards no real battery.
