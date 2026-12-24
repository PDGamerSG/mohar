# Mohar

- Pallab Das
- Aditya Arnav

Live link: [mohar.pallabdas.me](https://mohar.pallabdas.me/)

Demo video, 2:24: [youtu.be/PKJv-H73yy8](https://youtu.be/PKJv-H73yy8)

<p align="center">
  <img src="docs/images/hero.jpg" width="760"
       alt="The Mohar front page: an e-rickshaw in front of a large Hindi sign that says Mohar, with the headline: Keep fishy people off your EV">
</p>

Mohar keeps dishonest people away from an electric vehicle: fake chargers, strangers with an app, unfair lenders, thieves and lying sellers. Its core is a small program inside the battery. The battery obeys only sealed orders, never cuts power while the vehicle is moving, and comes back when the driver pays, even with no network. *Mohar (मोहर) is the Hindi word for an official seal.*

This repository holds the battery program in C, an ESP32 sketch, the server, the website with an app for everybody around the EV, and one Android app for owners, drivers, technicians and cash agents. It was built for Baloon National Hackathon 2.0, theme "Smartify the Physical World". Judges can start with [five moments, five cheats](https://mohar.pallabdas.me/ev), then [the battery in three minutes](https://mohar.pallabdas.me/three), and use the [judge guide](JUDGING.md) to check every claim. No login is needed.

## The problem

In July 2026 strangers switched off e-rickshaws in Ujjain, Bhopal and Delhi in the middle of a ride. A free phone app reached the batteries over Bluetooth, and the batteries obeyed anybody in range ([Business Today](https://www.businesstoday.in/india/story/why-e-rickshaws-are-suddenly-stopping-on-the-road-the-chinese-bat-bms-app-behind-it-540746-2026-07-03)).

The stranger is one of many. A sticker on a charger can send your money elsewhere. A lender can cut a driver unfairly. A battery can be stolen, copied, or sold with a loan still on it. Each time, somebody has to be trusted without proof.

## Features

| Feature | What it does |
| --- | --- |
| Charger check | The charger signs its name, its price and the phone's fresh number. The driver compares four digits on its screen. A sticker or a copied code fails |
| Sealed battery orders | The battery checks an Ed25519 signature, a counter and the role of the key on every order. A stranger with an app gets "not a sealed command" |
| Fair limits for late payers | A lender's stop needs the lender's seal and a guardian's seal, at least 48 hours' notice, and a parked vehicle. No order can take back paid time |
| Payment without a network | A payment becomes a sealed order. The driver's phone carries it to the battery, or the driver types a 9-digit code |
| Theft and resale check | A battery that was pulled out raises an alarm, and cuts its own power 30 minutes later ([the one exception](#known-limits)). A buyer can ask any battery if it is a copy, stolen, or still on a loan |
| Permits for companies | A charging company, a garage, an insurer, a lender or a maker proves who it is. Then the owner's phone signs what it may do, for how long and up to how many rupees |
| Lender console and staff accounts | A lender runs a fleet, each person signs in on their own device, and the log names who did what |
| A record anyone can check | Every order, warning and payment is chained to the one before it. Your own browser finds a changed or hidden entry |

There is an app for each person around the EV: owner, driver, hired driver, technician, cash agent, buyer, and a text-message version for a simple phone. [Open any of them](https://mohar.pallabdas.me/apps) on one shared demo fleet, or read the [user guide](docs/user-guide.md).

## How it works

A request goes through plain rules, one or two signatures and an untrusted carrier, and the battery checks everything again itself.

```mermaid
flowchart TB
  pay["UPI payment<br/>server/src/payments.ts"]
  lender["Lender asks for a stop<br/>web/console.html"]
  subgraph server["Server · Node 24, Hono"]
    direction LR
    rules["Rules engine decides<br/>policy.ts"] --> vault["Vault adds the first seal<br/>vault.ts"]
    vault -- "only for a stop" --> guardian["Guardian adds the second seal<br/>guardian.ts"]
  end
  carrier["Any carrier, none is trusted<br/>MQTT, phone, 9-digit code"]
  battery["Battery program checks every seal<br/>firmware/src/mohar_agent.c"]
  power["Power switch<br/>cuts only when parked, noticed and unpaid"]
  db[("Postgres<br/>fleets, payments, permits, log")]

  pay --> server
  lender --> server
  server -- "sealed order" --> carrier
  server --> db
  carrier --> battery --> power
```

A payment needs one seal and goes straight to the carrier. A stop also needs the guardian, which reads a report that the battery itself signed. The battery then checks the seals, the notice, the paid time and its own sensors, so the rules hold even against the lender's own key. One stop needs no order at all: the battery's own removal alarm, described under [known limits](#known-limits). In our break-in drill a thief with every lender key attacked 22 batteries and stopped none at once. The most the thief could do was plan three stops, only for drivers who really are late, with 48 hours' notice. Claude is not in this path: it can explain a fleet and fill in a form, and has no tool that changes anything.

[The architecture notes](docs/ARCHITECTURE.md) have the component diagram, the payment flow, the permit flow and the data model.

### How it answers the challenge

| Challenge area | What Mohar does |
| --- | --- |
| **Smart access** (our main area) | A seal on every order, a role for each key, and a counter against replays |
| Smart payments | A payment becomes a sealed order that works without a network. Money stuck at a bank blocks a stop. Cash receipts are signed |
| Device integration | One C program for the ESP32, the browser and the tests. It also guards an e-ambulance, which accepts no stop at all |
| Monitoring | Live fleet, heat and removal alarms, attack alerts, and a record anyone can check |

## Screenshots

Taken at 1440 × 900 in Chrome on 24 December 2026, from this version running on a local server. All drivers, companies and debts are invented.

<p align="center">
  <img src="docs/images/three-attack.png" width="860"
       alt="The demo page after pressing Switch both off: the ordinary battery obeyed and lost power while moving, the battery with Mohar refused with the words: not a sealed command">
  <br><em>The three-minute demo. The same command goes to an ordinary battery and to ours.</em>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/console.png"
         alt="The lender console: 25 vehicles, one stop planned, a map of Delhi, and the driver Ramesh with a stop planned in 60 hours"></td>
    <td width="50%"><img src="docs/images/ev-charger.png"
         alt="The page Your EV: a payment sticker on a charger was scanned, and the answer is a red stamp that says Do not pay"></td>
  </tr>
  <tr>
    <td><em>Lender console. A stop was allowed, but it waits 60 hours and the driver can still pay.</em></td>
    <td><em>A false payment sticker on a charger. Nothing behind the code can prove who it is.</em></td>
  </tr>
  <tr>
    <td><img src="docs/images/apps.png"
         alt="The page Apps with the headline: An app for everybody around the EV, and buttons for the owner's web app and Android app"></td>
    <td><img src="docs/images/company.png"
         alt="The company desk, where a company proves who it is and asks an EV owner for a permit"></td>
  </tr>
  <tr>
    <td><em>Every app, on one demo fleet. Each opens in the browser, or on a phone with a code.</em></td>
    <td><em>Company desk. A company proves itself, then asks an owner for a permit.</em></td>
  </tr>
</table>

## Tech stack

| Component | Purpose | License |
| --- | --- | --- |
| C99 with Monocypher 4.0.2 | Battery program for ESP32, WebAssembly and native tests | BSD-2-Clause or CC0 (Monocypher) |
| Node.js 24, TypeScript, Hono | Server and API. Node runs the TypeScript files directly, with no build step | MIT, Apache-2.0, MIT |
| Postgres 17, or PGlite when no server is set | Fleets, payments, permits, loans and the log | PostgreSQL License, Apache-2.0 |
| Neo4j 5 (optional) | Groups refused commands into attack campaigns. Answered in memory without it | GPL-3.0 server, Apache-2.0 driver |
| MQTT.js | Orders to separate batteries through any broker | MIT |
| Plain HTML, CSS and JavaScript | Every page. No framework | MIT (this repository) |
| three.js, Lenis, GSAP | The 3D front page | MIT, MIT, GSAP standard license |
| Kotlin and AndroidX | The Android app, with the owner's key in the phone's keystore | Apache-2.0 |
| Claude, Sarvam, Gnani, Razorpay test mode (all optional) | Explanations, Hindi speech, test payments. Each has a fallback | Hosted services |

## Quick start

You need [Node.js 24](https://nodejs.org) or newer. No account, key or database. If a step fails, see [the troubleshooting guide](docs/TROUBLESHOOTING.md).

```bash
git clone https://github.com/PDGamerSG/mohar.git
cd mohar
npm ci
npm run dev        # http://localhost:8787
```

Or with Docker:

```bash
docker build -t mohar .
docker run --rm -p 8787:8787 --env-file .env.example mohar
```

To use a real database, Claude, Sarvam, Gnani, Neo4j or Razorpay test mode, copy `.env.example` to `.env` and fill in what you have. [CONFIGURATION.md](docs/CONFIGURATION.md) lists every setting. For the ESP32, in Wokwi or on a board, start at the top of [`mohar_pack.ino`](firmware/esp32/mohar_pack/mohar_pack.ino). For Android, [download the test build](https://github.com/PDGamerSG/mohar/releases/latest) or build [`android/`](android/).

### Checks

Run every check of the main workflow with one command: `scripts/verify.sh`. It needs a C compiler, and Docker unless you set `SKIP_DOCKER=1`. Or one at a time:

```bash
npm run test:c     # battery program, with address and undefined-behaviour checks
npm run check      # types
npm test           # server
npm run attack     # attack the battery program and print what got through
```

| What | Result on 24 December 2026 |
| --- | --- |
| Hostile commands against the battery program | 4,200 sent, 0 accepted |
| Random rides with a stop due | 2,000 rides, 0 cuts while moving |
| `npm run attack -- 2000`, 15 kinds of attack | 30,000 sent, 0 got through |
| The ESP32 sketch on a stand-in board | 13 of 13 pass |
| Server tests on GitHub Actions, with real Postgres and Neo4j | 162 pass |

We wrote these tests ourselves. They are not a certificate. [`test.yml`](.github/workflows/test.yml) runs them and the Docker build on every push. [`esp32.yml`](.github/workflows/esp32.yml) runs the battery tests on an emulated ESP32 when the firmware changes, and [`android.yml`](.github/workflows/android.yml) tests and builds the app when it changes.

### Deploy

The live site runs on Render from [`render.yaml`](render.yaml). Every push to `main` deploys. The server needs two secrets, `MOHAR_MASTER_KEY` and `MOHAR_GUARDIAN_KEY`, and refuses to start in production without them. See [the deployment guide](docs/operations/deployment.md).

## Repository map

| Path | What it holds |
| --- | --- |
| `firmware/src/` | The battery program in C, the phone login, and the WebAssembly surface |
| `firmware/esp32/` | Arduino sketch, Wokwi circuit, and the tests for the emulated ESP32 |
| `server/src/` | Rules, vault, guardian, fleet, payments, permits, staff accounts, loans, voice, API |
| `server/test/`, `firmware/test/` | Server tests, and the C tests with the stand-in board |
| `web/` | Every page, and `checks.js`, the signature checker shared by browser and command line |
| `android/` | The Android app for owners, drivers, technicians and cash agents, Android 9 and newer |
| `scripts/` | Attack run, benchmark, evidence check, conformance test, company example, `verify.sh` |
| `examples/` | A declared safety profile, and a minimal host in C for battery makers |
| `docs/` | The guides below, the documentation PDF and the screenshots |

## Documentation

- [Judge guide](JUDGING.md): each judging area with a command or page and the expected result.
- [Documentation (PDF)](docs/Mohar-Documentation.pdf): the whole project in one file.
- [Every detail](docs/DETAILS.md): all features, measurements, limits, rules we looked at and sources.
- [Architecture](docs/ARCHITECTURE.md): the parts, the flows and the data model.
- [User guide](docs/user-guide.md): each page and app, and who it is for.
- [Configuration](docs/CONFIGURATION.md): every environment variable and what reads it.
- [API](docs/api/README.md): endpoints for lenders and companies, with examples.
- [Threat model](docs/security/threat-model.md): what is protected, how, and what is not.
- [Test plan](docs/testing/test-plan.md): what each test proves.
- [Deployment](docs/operations/deployment.md) and [troubleshooting](docs/TROUBLESHOOTING.md).
- [For battery makers](docs/MAKERS.md): how to put the program into a battery.
- [Glossary](docs/glossary.md): seal, guardian, permit and other words we use.

## Who it helps and who would pay

- **Drivers and owners:** nobody can switch them off on the road, and no order can take back paid time.
- **Buyers of a used EV:** the battery itself says if it is a copy, stolen, or still on a loan.
- **Lenders and fleets:** a stop that is fair, safe on the road, and can be checked.
- **Charging companies:** a sticker over their code no longer takes the money of customers who scan with Mohar.
- **Battery makers:** [a studio](https://mohar.pallabdas.me/studio) to declare when an EV may be stopped, and [a self-test](https://mohar.pallabdas.me/ais156) for India's AIS-156 wireless rules.

Battery makers and lenders would pay per battery per month. Our working price is ₹49 to ₹99. This is a guess: we have asked no buyer yet.

## Known limits

- **Much of the world around the code is simulated:** vehicles, sensors, temperatures, the Bluetooth radio, charging points, swap points, and the UPI bank unless Razorpay test keys are set. No money moves. The seals, rules, codes, permits, log and checks are real code.
- **No physical board yet.** The ESP32 sketch compiles and passes its tests on a stand-in board, and the battery tests pass on an emulated ESP32. It has not run on a real one, and the phone over Bluetooth and firmware updates are not in the sketch.
- **The removal alarm is an exception to the stop rules.** A battery that is pulled out of its vehicle cuts its own power after 30 minutes, once it is parked. This needs no seal and no notice, and it also happens inside paid time and at night. It stays off until the service desk or the guardian clears the alarm. The four-hour emergency unlock still works. It never cuts a moving vehicle, and it does not apply to an e-ambulance or a battery that is paid off.
- **The guardian runs on our server.** It has its own key, but in real use it must be somebody the lender does not control.
- **One master secret** makes all of the lender's keys in this prototype. A real deployment needs a hardware module.
- **It does not stop all hacking.** Somebody with tools can rewire a battery.
- **The charger check runs on our server,** not in a real charger, and cannot help if you scan a sticker with another app. We found fake charger codes reported in Europe, and none confirmed in India.
- **Only an e-rickshaw was modelled in depth.** We have not tried a scooter or a car.
- **The law is open.** Whether a lender may limit a vehicle that somebody lives on is not settled.
- **All companies are invented,** and no real one has joined.

The complete list is in [DETAILS.md](docs/DETAILS.md#limits-you-should-know).

## Disclosures

**Made before Round 2:** the concept, the Round 1 deck, and a small JavaScript model of the battery logic (19 December 2026). None of that code is in this repository.

**Personal data:** all drivers and debts are invented.

## License

MIT. See [LICENSE](LICENSE) and the [third-party notices](THIRD_PARTY_NOTICES.md).
