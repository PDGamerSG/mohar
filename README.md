# Mohar

**Keeps fishy people off your electric vehicle: fake chargers, strangers with an app, unfair lenders, thieves and lying sellers.**

*Mohar (मोहर) is the Hindi word for an official seal. Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".*

**Live:** https://mohar.pallabdas.me &nbsp;·&nbsp; **Start here:** [five moments, five cheats](https://mohar.pallabdas.me/ev) &nbsp;·&nbsp; [the battery in three minutes](https://mohar.pallabdas.me/three) &nbsp;·&nbsp; [Documentation (PDF)](docs/Mohar-Documentation.pdf) &nbsp;·&nbsp; [Every detail](docs/DETAILS.md)

![A public charger with a false payment sticker on it, and an e-rickshaw beside it](docs/images/front.png)

## The problem

In July 2026 strangers switched off e-rickshaws in Ujjain, Bhopal and Delhi in the middle of a ride. A free phone app reached the batteries over Bluetooth, and the batteries obeyed anybody in range ([Business Today](https://www.businesstoday.in/india/story/why-e-rickshaws-are-suddenly-stopping-on-the-road-the-chinese-bat-bms-app-behind-it-540746-2026-07-03)).

The stranger is one of many. A sticker on a charger can send your money elsewhere. A lender can cut a driver unfairly. A battery can be stolen, copied, or sold with a loan still on it. Each time, somebody has to be trusted without proof.

## Five moments

Open **https://mohar.pallabdas.me/ev** and play the dishonest person.

| Moment | Who is fishy | What Mohar does |
| --- | --- | --- |
| Charging | A sticker or a fake charger | The charger signs its name, its price and the phone's fresh number. The driver compares a number on its screen |
| Driving | A stranger with an app | The battery refuses every order without a seal |
| Paying | A lender or a cash collector | Rules refuse to cut paid time. Receipts are signed, so a changed amount shows as forged |
| Parking | A thief | The battery notices that it was pulled out. A swap point that asks it reads "Reported stolen" |
| Buying used | A seller | The battery signs its own record: copied, stolen, or still on a loan |

## Your EV, and every company around it

Open **https://mohar.pallabdas.me/company** on a computer and scan the first code with a phone. The phone becomes the owner's key.

1. **The company proves itself.** It has its own key. The registry checked it and signed its name. An unchecked company shows red, and the phone offers no yes.
2. **The owner decides.** The phone shows what the company needs, what is optional, for how long and up to how many rupees. Then it signs a permit.
3. **The EV proves itself.** It signs a fresh number, so the company knows that it is not a copy.
4. **Everything is listed, and ends.** The owner sees each use and can end a permit at once. A sale ends all of them.

A charging company, a garage, an insurer, a lender and an EV maker can each ask only for their own things. No permit gives anybody the owner's name, the place of the EV or a way to stop it. There is a [web app](https://mohar.pallabdas.me/my) in English and Hindi, an [Android app](android/), and an [example for a company's server](scripts/company.mjs). All companies are invented, and no real one has joined.

## Every app

Open **https://mohar.pallabdas.me/apps**. Each app opens in the browser, or on a phone with a code, and all of them share one demo fleet.

| App | For whom | What it does |
| --- | --- | --- |
| [Owner's app](web/my.js) | Somebody who owns an EV | Decides which company may use it, for what and how long |
| [Driver's app](web/phone.js) | A driver who pays off the battery | Pays without a network, objects, reports a theft |
| Hired driver's app | Somebody who drives another person's vehicle | Says if it is safe to drive, never what the owner owes |
| Technician's app | Repair and field work | Faults, alarms and waiting messages, without the debt |
| Cash agent's app | Who collects cash | Announces a visit, gives a receipt that nobody can change |
| [Simple phone](web/sms.js) | A driver without a smartphone | One word by text message. The page plays the phone |
| [Battery passport](web/battery.html) | Buyers of a used EV | Copied, stolen, or still on a loan |
| [Company desk](web/company.js) | Charging companies, garages, insurers, lenders, makers | Asks an owner for a permit |
| [Staff accounts](web/staff.js) | People at a lender | Each one signs in on their own device, and the log names who did what |
| [Lender console](web/console.html), [guardian's desk](web/guardian.js) and [more](https://mohar.pallabdas.me/business) | People at a desk | Runs a fleet, and gives the second signature |

**One Android app** holds the apps for owners, drivers, hired drivers, technicians and cash agents. The code that somebody was given says who they are. [Download it from the latest release](https://github.com/PDGamerSG/mohar/releases/latest). It is a test build, not a Play Store app.

## The battery in three minutes

This is the part we built deepest. Open **https://mohar.pallabdas.me/three**. No login. Each answer comes from the real battery code, in a private demo fleet that starts for you.

1. **Attack it.** The same command goes to an ordinary battery and to ours. The first loses power while moving. The second refuses.
2. **Pay it.** A driver is late, so the lender asks for a stop. It needs a second seal from a guardian, at least 48 hours' notice, and a parked vehicle. Then the driver pays ₹350 by UPI (simulated here) with no network at the battery. His phone carries the sealed order, and the power is back.
3. **Check it.** Your browser checks the record of what just happened. Hide one entry, and it is caught.

## How it works

```mermaid
flowchart LR
    U["UPI payment"] --> R
    L["Lender asks for a stop"] --> R["Rules engine<br/>plain code decides"]
    R --> V["Vault<br/>first seal"]
    V -->|"a stop also needs"| G["Guardian<br/>second seal, own key"]
    V -->|"payment: power on"| C["Any carrier<br/>MQTT, phone, 9-digit code"]
    G --> C
    C --> B["Battery program in C<br/>checks every seal itself"]
    B --> S["A lender's stop works only when<br/>parked, noticed and unpaid"]
```

The battery enforces the rules even against the lender's own key. With every lender key stolen, 22 batteries were attacked and none stopped. The thief could plan at most three stops, only for drivers who really are late, with 48 hours' notice. A battery pulled out of its vehicle switches off 30 minutes after the alarm.

| Challenge area | What Mohar does |
| --- | --- |
| **Smart access** (our main area) | An Ed25519 seal on every order, a role for each key, a counter against replays |
| Smart payments | A payment becomes a sealed order that works without a network. Money stuck at a bank blocks a stop. Cash receipts are signed |
| Device integration | One C program for the ESP32, the browser and the tests. It also guards an e-ambulance, which accepts no stop at all |
| Monitoring | Live fleet, heat and removal alarms, attack alerts, a record anyone can check |

## Real and simulated

| Real code | Simulated |
| --- | --- |
| Battery program, seals, offline codes, log | Vehicles, sensors, temperatures |
| Rules engine, guardian checks, record check, charger signatures, permits and their signatures | Bluetooth radio, charging points and swap points |
| Order, proof and one-time capture of a payment | The UPI bank, unless Razorpay test keys are set. No money moves |
| The battery's tests on an emulated ESP32 in [GitHub Actions](.github/workflows/esp32.yml) | A physical board. The ESP32 sketch has a keypad, a removal contact and a relay, and passes its tests on a stand-in board. It has not run on a real one, and the phone over Bluetooth is missing |

The guardian has its own key but runs on our server. In real use it must be somebody the lender does not control.

## Tests

| What | Result |
| --- | --- |
| Hostile commands against the battery program | 4,200 sent, 0 accepted |
| Random rides with a stop due | 2,000 rides, 0 cuts while moving |
| `npm run attack -- 2000`, 15 kinds of attack, 2,000 times each | 30,000 sent, 0 got through |
| The ESP32 sketch on a stand-in board: code without a network, removal, restart | 13 of 13 pass |
| Server tests on GitHub Actions, with real Postgres and Neo4j | 160 pass |

Measured on 23 and 24 December 2026. We wrote these tests ourselves. They are not a certificate.

## Run it

You need Node 24 or newer. No account or key.

```bash
npm ci
npm run dev        # then open http://localhost:8787
```

`npm run test:c`, `npm test` and `npm run attack` run the tests. To use Claude, Sarvam, Gnani, Neo4j or Razorpay test mode, copy `.env.example` to `.env`. Every one of them has a fallback. For the ESP32 in Wokwi or on a board, start at the top of [`mohar_pack.ino`](firmware/esp32/mohar_pack/mohar_pack.ino).

| Folder | What is there |
| --- | --- |
| `firmware/` | Battery program in C, ESP32 sketch, Wokwi circuit |
| `server/` | Rules, vault, guardian, payments, API |
| `web/` | Every page |
| `android/` | The Android app for owners, drivers, technicians and cash agents |

## Who would pay

Battery makers and lenders, per battery per month. Our working price is ₹49 to ₹99. This is a guess: we have asked no buyer yet.

## Who it helps

- **Drivers and owners:** nobody can switch them off on the road, and paid time cannot be taken away.
- **Buyers of a used EV:** the battery says itself if it is a copy, stolen, or still on a loan.
- **Lenders and fleets:** a stop that is fair, safe on the road, and can be checked. [Console, guardian and more](https://mohar.pallabdas.me/business).
- **Charging companies:** a sticker over their code no longer takes the money of customers who scan with Mohar.
- **Battery makers:** [a studio](https://mohar.pallabdas.me/studio) to declare when an EV may be stopped, and [India's wireless battery test](https://mohar.pallabdas.me/ais156).

## Limits

- It does not stop all hacking. Somebody with tools can rewire a battery.
- The charger check runs on our server, not in a real charger. It cannot help if you scan a sticker with another app. We found fake charger codes reported in Europe, and none confirmed in India.
- Our demo vehicle is an e-rickshaw. We have not tried a scooter or a car.
- All of the lender's keys come from one master secret in this prototype.
- Whether a lender may limit a vehicle somebody lives on is not settled law.
- The complete list is in [DETAILS.md](docs/DETAILS.md#limits-you-should-know), with [the rules we looked at](docs/DETAILS.md#rules-we-looked-at).

## Disclosures

**Made before Round 2:** the concept, the Round 1 deck, and a small JavaScript model of the battery logic (19 December 2026). None of that code is in this repository.

**Open source:** Monocypher 4.0.2, Hono, MQTT.js, node-postgres, node-qrcode, Zod, PGlite, the Neo4j driver, the Anthropic SDK, three.js, Lenis, GSAP, Arduino-ESP32, PubSubClient, and for Android the AndroidX libraries and Google's ML Kit code scanner. Fonts: Anek and Rozha One. Licences are in [DETAILS.md](docs/DETAILS.md#disclosures).

**Personal data:** all drivers and debts are invented.

MIT, see [`LICENSE`](LICENSE).
