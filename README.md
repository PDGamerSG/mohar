# Mohar

**A battery bought on credit that obeys only sealed orders, never stops a moving vehicle, and comes back when the driver pays by UPI, even with no network.**

*Mohar (मोहर) is the Hindi word for an official seal. Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".*

**Live:** https://mohar.pallabdas.me &nbsp;·&nbsp; **Start here:** [three minutes, three steps](https://mohar.pallabdas.me/three) &nbsp;·&nbsp; [Documentation (PDF)](docs/Mohar-Documentation.pdf) &nbsp;·&nbsp; [Every detail](docs/DETAILS.md)

![Two e-rickshaws get the same switch-off command: the ordinary battery obeys, the one with Mohar refuses](docs/images/three.png)

## The problem

In July 2026 strangers switched off e-rickshaws in Ujjain, Bhopal and Delhi in the middle of a ride. A free phone app reached the batteries over Bluetooth, and the batteries obeyed anybody in range ([Business Today](https://www.businesstoday.in/india/story/why-e-rickshaws-are-suddenly-stopping-on-the-road-the-chinese-bat-bms-app-behind-it-540746-2026-07-03)).

Many of these batteries are bought on credit, and lenders want a switch of their own for late rent. If that switch is as open as the Bluetooth one, every driver carries the same risk.

## Three minutes for a judge

Open **https://mohar.pallabdas.me/three**. No login. Each answer comes from the real battery code, in a private demo fleet that starts for you.

1. **Attack it.** The same command goes to an ordinary battery and to ours. The first loses power while moving. The second refuses.
2. **Pay it.** A driver is late, so the lender asks for a stop. It needs a second seal from a guardian, at least 48 hours' notice, and a parked vehicle. Then the driver pays ₹350 by UPI (simulated here) with no network at the battery. His phone carries the sealed order, and the power is back.
3. **Check it.** Your browser checks the record of what just happened. Hide one entry, and it is caught.

Then scan the code on that page and attack the battery from your own phone.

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

Nothing between the vault and the battery is trusted. The battery enforces the rules even against the lender's own key. With every lender key stolen, 24 machines were attacked and none stopped. The thief could plan at most three stops, only for drivers who really are late, with 48 hours' notice, and one button takes them back.

One other thing switches a battery off: being pulled out of its vehicle. That works 30 minutes after the alarm, and also only while parked.

| Challenge area | What Mohar does |
| --- | --- |
| **Smart access** (our main area) | An Ed25519 seal on every order, a role for each key, a counter against replays |
| Smart payments | A payment becomes a sealed order that works without a network. Money stuck at a bank blocks a stop. Cash receipts are signed |
| Device integration | One C program for the ESP32, the browser and the tests. It also runs a pump, a meter and an oxygen machine |
| Monitoring | Live fleet, heat and removal alarms, attack alerts, a record anyone can check |

## Real and simulated

| Real code | Simulated |
| --- | --- |
| Battery program, seals, offline codes, log | Vehicles, sensors, temperatures |
| Rules engine, guardian checks, record check | Bluetooth radio (an HTTP address anyone can reach) |
| Order, proof and one-time capture of a payment | The UPI bank, unless Razorpay test keys are set. No money moves |
| The battery's tests on an emulated ESP32 in [GitHub Actions](.github/workflows/esp32.yml) | A physical board: the sketch compiles, and has not run on one |

The guardian has its own key but runs on our server. In real use it must be somebody the lender does not control.

## Tests

| What | Result |
| --- | --- |
| Hostile commands against the battery program | 4,200 sent, 0 accepted |
| Random rides with a stop due | 2,000 rides, 0 cuts while moving |
| `npm run attack -- 2000`, 15 kinds of attack | 30,000 sent, 0 got through |
| Server tests on GitHub Actions, with real Postgres and Neo4j | 129 pass |

Measured on 23 and 24 December 2026. We wrote these tests ourselves. They are not a certificate.

## Run it

You need Node 24 or newer. No account or key.

```bash
npm ci
npm run dev        # then open http://localhost:8787/three
```

`npm run test:c`, `npm test` and `npm run attack` run the tests. To use Claude, Sarvam, Gnani, Neo4j or Razorpay test mode, copy `.env.example` to `.env`. Every one of them has a fallback. For the ESP32 in Wokwi or on a board, start at the top of [`mohar_pack.ino`](firmware/esp32/mohar_pack/mohar_pack.ino).

| Folder | What is there |
| --- | --- |
| `firmware/` | Battery program in C, ESP32 sketch, Wokwi circuit |
| `server/` | Rules, vault, guardian, payments, API |
| `web/` | Every page |
| `charters/` | One small file for each kind of thing |

## Who would pay

Battery makers and lenders, per battery per month. Our working price is ₹49 to ₹99. This is a guess: we have asked no buyer yet.

## The same idea, wider

Connected is not trusted. The rule inside the battery also fits other things that listen to somebody far away.

- [`/things`](https://mohar.pallabdas.me/things): 14 things, from a front door to an oxygen machine. An AI assistant may ask, and a person who is there says yes.
- [`/letter`](https://mohar.pallabdas.me/letter): what a letter tells your AI and hides from you.
- [`/wifi`](https://mohar.pallabdas.me/wifi): what a café's Wi-Fi learns about you.
- [`/studio`](https://mohar.pallabdas.me/studio): declare when your own machine may be stopped, and test its firmware.

## Limits

- It does not stop all hacking. Somebody with tools can rewire a battery.
- All of the lender's keys come from one master secret in this prototype.
- Whether a lender may limit a vehicle somebody lives on is not settled law.
- The complete list is in [DETAILS.md](docs/DETAILS.md#limits-you-should-know), with [the rules we looked at](docs/DETAILS.md#rules-we-looked-at).

## Disclosures

**Made before Round 2:** the concept, the Round 1 deck, and a small JavaScript model of the battery logic (19 December 2026). None of that code is in this repository.

**Open source:** Monocypher 4.0.2, Hono, MQTT.js, node-postgres, node-qrcode, Zod, PGlite, the Neo4j driver, the Anthropic SDK, three.js, Lenis, GSAP, Arduino-ESP32 and PubSubClient. Fonts: Anek and Rozha One. Licences are in [DETAILS.md](docs/DETAILS.md#disclosures).

**Personal data:** all drivers and debts are invented.

MIT, see [`LICENSE`](LICENSE).
