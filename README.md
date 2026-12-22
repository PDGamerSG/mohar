# Mohar

*Mohar (मोहर) is the Hindi word for an official seal.*

In July 2026, people used a free phone app to switch off e-rickshaw batteries over Bluetooth while the vehicles were moving. The batteries obeyed anyone in range.

Mohar makes a financed battery obey only sealed commands. The battery checks each seal itself, never cuts power while the vehicle is moving, and turns back on when the driver pays by UPI, even with no network.

Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".

![Lender console with a fleet of simulated batteries](docs/images/console.png)

## Try it

**Live demo:** https://mohar-pg4v.onrender.com

To run it yourself, you need Node 24 or newer.

```bash
npm ci
npm run dev
```

Open http://localhost:8787 and press **Start demo fleet**. No account or key is needed. Features that need an outside service fall back, and the home page lists what is live and what is simulated.

To use the outside services, copy `.env.example` to `.env` and fill in what you have.

### Two-minute tour

1. In the console, press **Request pause** for Ramesh, who is two days late. The rules allow it and the battery accepts it, with at least 48 hours' notice.
2. Skip three days. The time has passed, but Ramesh is still driving, so the power stays on. Press **Park**. Two minutes later it goes off.
3. Open the driver page and pay. The power returns.
4. Scan the QR code with another phone and attack. Battery DL-ER-0430 is an ordinary one and stops. The sealed ones refuse.
5. Press **Send firmware that crashes** and skip three hours. One battery tries it, goes back to its old version, and the rollout stops by itself.
6. Download the evidence file and open it at `/verify`. Then backdate one warning and check it again.

## What it does

**On the battery** (`firmware/`, C99, one source for ESP32, WebAssembly and native tests)

- Checks an Ed25519 seal on every command, plus battery number, expiry, a counter against replays, and the role of the key. A payments key cannot pause a battery.
- Cuts power in one place only, after the vehicle has been parked for two minutes. A broken sensor or ten seconds of silence counts as moving.
- Refuses any limit with less than 48 hours' notice, measured from delivery. A pause sealed before the latest payment is refused.
- Works with no network: 9-digit backup codes, and a four-hour emergency unlock every 30 days.
- Accepts new firmware only if it is sealed, unchanged and newer. It installs while parked, and undoes itself if the new version does not report healthy in ten minutes.
- Raises an alarm at 60 °C or a 10 °C rise in a minute, and refuses charging. It does not cut the ride. The battery's own protection circuit stays in charge of the cells.
- Keeps a chained log and signs it with a key made on the battery. A copied label cannot sign.

**In the cloud** (`server/`, TypeScript)

- A rules engine in plain code decides. The vault seals only decisions made by that engine.
- Rentals can be limited after 2 days late. On a loan, a speed cap needs 30 days, and a pause needs 60 days and a week of the speed cap first.
- Fleet brake: at most a tenth of the fleet (or three batteries) can be limited in a day, and one button takes every planned limit back.
- A dispute, a promise to pay or a warning that cannot be delivered lifts the limit.
- If power returns more than an hour after payment, or a limit was wrong, the driver is credited ₹250 for each started hour.
- The lender sees a driver's place to about 1 km. The exact place opens only during a removal alarm, and that is logged.
- Firmware goes to one battery, then four, then the rest. A failure stops it.

**For the driver** (`/driver`)

- Pay, listen, ask by voice, raise a dispute, in Hindi and English. Nine more languages are machine translated, and a translation that changes a number is thrown away.
- "परसों सात सौ रुपये दे दूँगा": Claude reads the date and amount and fills in a form. The driver confirms, and the rules decide.
- See, download and take back consent for each use of personal data.

**For everyone else**

- `/battery`: is this battery genuine, and how was it used? The browser checks the signatures.
- `/verify`: check a lender's evidence file without uploading it. The same check runs offline with `npm run verify -- file.json`.

## How a command travels

```
lender or payment
      |
rules engine      plain code; returns a decision with every rule it checked
      |
vault             seals that decision for one battery, with a counter and an expiry
      |
any carrier       MQTT, or the driver's own phone; none of them is trusted
      |
battery agent     checks the seal, the counter, the role and the notice
      |
two minutes parked, then the switch moves
```

Claude is not in this path. It can read the fleet and explain it, and it can fill in a form. It has no tool that changes anything.

| Folder | What is there |
| --- | --- |
| `firmware/src` | Battery agent and its WebAssembly surface |
| `firmware/esp32` | Arduino sketch and Wokwi circuit |
| `server/src` | Rules, vault, fleet, payments, voice, graph, API |
| `web` | Working pages and `checks.js`, the shared verifier |
| `scripts` | Attack run, benchmark, separate device, evidence check |

Postgres holds rooms, payments and the log. Without a server, an embedded Postgres is used. Neo4j groups refused commands into attack campaigns and traces removed batteries; without it, the same questions are answered in memory.

## Real and simulated

| Real | Simulated |
| --- | --- |
| Battery agent, seals, codes, log chain | Vehicles, motion, cells and temperatures |
| Rules engine, vault, audit log, evidence check | Bluetooth radio (an HTTP endpoint anyone can reach) |
| Postgres, Neo4j, MQTT | UPI payment, unless Razorpay test keys are set. Live keys are refused |
| Sarvam and Gnani speech, Claude, when keys are set | Running the new firmware image. It is hashed, staged and rolled back, not executed |

The ESP32 sketch compiles (995,925 bytes of flash, 75%). It has **not** been run on a board or in Wokwi yet, so its signature-check time is unknown. Firmware updates are not wired up on the ESP32.

## Tests

```bash
npm run test:c     # battery agent, with address and undefined-behaviour checks
npm run check      # types
npm test           # server
npm run attack     # attack the agent and print what got through
npm run bench      # throughput on this machine
```

Measured on 23 December 2026 on an Apple M1 Max that was busy with other work:

| What | Result |
| --- | --- |
| Hostile commands against the native agent | 2,700 sent, 0 accepted |
| Genuine commands | 1,200 sent, 1,200 accepted |
| Random stop-and-go rides with a stop due | 2,000 rides, 0 cuts while moving, 0 cuts before two minutes parked |
| `npm run attack -- 2000`, 11 kinds of attack | 22,000 sent, 0 got through |
| Server tests | 52 passed on GitHub Actions with real Postgres 17 and Neo4j 5. Without a Neo4j server, 51 pass and one is skipped |
| Sealing in the cloud, one process | about 2,600 commands a second |

These are software tests we wrote ourselves. They are not a certificate.

## Limits you should know

- All signing keys come from one master secret in this prototype, including the key meant to stay offline. A real deployment needs a hardware module and a separate offline root key.
- Someone with tools can bypass any electronic switch by rewiring the cells. Mohar can raise an alarm, not prevent that.
- Anyone near the keypad can lock it for an hour with five wrong codes. Payment over the network still works during that time.
- The battery's clock never runs backwards, but a forged time source could push it forward. Time messages carry a code made with the battery's secret for this reason.
- Whether a lender may limit a vehicle someone lives on is not settled law. Mohar's rules are a floor we chose.

## Rules we looked at

- **AIS-156 Amendment 5** is reported to add a wireless security test for battery management systems in L-category vehicles, covering discovery, pairing, command injection, replay, spoofing, denial of service and fuzzing ([Autocar Professional](https://www.autocarpro.in/news/ev-bms-cybersecurity-testing-now-mandatory-in-india-134593), [Energetica India](https://www.energetica-india.net/news/morth-mandates-cybersecurity-testing-for-wireless-enabled-ev-bms)). We have not seen the official text. Our self-test follows the reported areas, except discovery and pairing, which need a radio.
- **RBI's 2026 directions** on financed phones, tablets and laptops ([RBI](https://rbi.org.in/Scripts/NotificationUser.aspx?Id=13672)): gradual limits from 30 days past due, full limits only from 60, work not blocked, reversal within an hour, ₹250 an hour for delay, no use of location history. They do not cover vehicle batteries. We use them as a benchmark by choice. Our daily rental plan is prepaid and starts earlier, at 2 days.
- **Battery Pack Aadhaar (BPAN)**: a December 2026 draft would give every traction battery an identity and a record from April 2028 ([Autocar Professional](https://www.autocarpro.in/news/centre-proposes-unique-digital-id-for-electric-vehicle-batteries-to-be-phased-in-from-april-2028-136551)). Our passport is a demo of the idea, not an official number.
- **Digital Personal Data Protection Rules, 2025**: the driver page has an itemised notice, consent for each use, a way to take it back and a download. This is not legal advice or a compliance claim.

## Disclosures

**Made before Round 2:** the concept, the Round 1 deck, and a small JavaScript model of the battery logic (19 December 2026). None of that code is in this repository. The battery agent was written again in C, and everything else here is new.

**Open source used:** [Monocypher](https://monocypher.org) 4.0.2 (BSD-2-Clause or CC0, copied into `firmware/vendor`), Hono, `@hono/node-server`, MQTT.js, node-postgres, node-qrcode and Zod (MIT), PGlite, the Neo4j driver and the Anthropic SDK (Apache-2.0). The ESP32 sketch uses Arduino-ESP32 and PubSubClient. Tests use Aedes.

**Services used when configured:** Claude, Sarvam, Gnani, Neo4j, Razorpay test mode, and the public EMQX broker.

**Personal data:** all drivers and debts in the demo are invented.

## Licence

MIT, see `LICENSE`. Monocypher keeps its own licence.
