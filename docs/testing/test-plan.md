# Test plan

What each group of tests proves, how to run it, and what stays untested. We wrote the tests ourselves. They are not a certificate.

## Run them

```bash
scripts/verify.sh                 # everything below except Android and the emulated ESP32
SKIP_DOCKER=1 scripts/verify.sh   # the same without Docker
```

| Command | What it proves | Expected result |
| --- | --- | --- |
| `npm run test:c` | The battery program refuses strangers and never cuts a ride. Compiled with address and undefined-behaviour checks | `hostileAccepted: 0`, `cutsWhileMoving: 0`, `sketch: 13 of 13` |
| `npm run check` | The TypeScript types fit | No output |
| `npm test` | Rules, guardian, payments, permits, staff accounts, loans, pages | 161 pass and 1 is skipped. With Postgres and Neo4j, as on GitHub, 162 pass |
| `npm run attack -- 2000` | 15 kinds of attack on the battery program | `0` in the column "got through" |
| `scripts/docker-check.sh` | The image builds and starts with `.env.example` | `PASS  the image serves /api/health` |
| `npm run conform -- examples/cargo-loader.json` | The battery program keeps to a declared safety profile | Every check passes |
| `npm run bench` | How many orders one processor core can seal and check | A table of numbers for your computer |

## What each file covers

| File | Tests | Subject |
| --- | --- | --- |
| `firmware/test/agent_test.c` | 4,200 hostile orders, 1,200 genuine ones, 2,000 random rides | Seals, counters, notice, parking |
| `firmware/test/login_test.c` | 1,000 false logins | Login and encryption between phone and battery |
| `firmware/test/charter_test.c` | 4,000 hostile and 1,000 proper orders | An earlier, more general guard. The website no longer uses it |
| `firmware/test/sketch_test.cpp` | 13 | The ESP32 sketch: codes without a network, removal, restart |
| `server/test/core.test.ts` | 12 | Rules engine, vault, battery program |
| `server/test/room.test.ts`, `features.test.ts` | 56 | One fleet over time: warnings, appeals, thefts, cash, firmware |
| `server/test/api.test.ts`, `pages.test.ts` | 22 | Routes, payments, a separate device over MQTT, page headers |
| `server/test/connect.test.ts` | 18 | Companies, permits, bills at the same moment |
| `server/test/staff.test.ts` | 21 | Staff sign-in, roles, replays, dismissed people |
| `server/test/loans.test.ts`, `shared.test.ts` | 10 | Loan book, shared register |
| `server/test/charger.test.ts`, `login.test.ts`, `sms.test.ts`, `simulate.test.ts`, `conform.test.ts` | 14 | Charger check, phone login, text messages, simulator, conformance |
| `server/test/graph.test.ts` | 1 | Neo4j and memory give the same answers. Needs a Neo4j server |

The numbers for the server count test blocks in each file. The runner reports a few more, because some blocks run more than once.

## On GitHub

| Workflow | When | What |
| --- | --- | --- |
| [`test.yml`](../../.github/workflows/test.yml) | Every push and pull request | C tests, types, server tests with Postgres 17 and Neo4j 5, attack run, Docker image |
| [`esp32.yml`](../../.github/workflows/esp32.yml) | When `firmware/` changes | Compiles the sketch, and runs the battery tests on an emulated ESP32 |
| [`android.yml`](../../.github/workflows/android.yml) | When `android/` changes | Unit tests, lint, and a debug build |

`npm run phone -- test` plays an owner on an Android emulator, from the first scan to the end of a permit. `npm run phone -- crew` plays a technician, a cash agent, a driver and a hired driver, also without a network and with forged codes. Both run only by hand.

## Not tested

- A physical ESP32: timing, wiring and radio.
- Bluetooth between a phone and a battery.
- A real bank, a text-message gateway, or a real phone call in the automatic tests.
- Other vehicles than an e-rickshaw and an e-ambulance, both simulated.
- Many visitors at once on the live server. `npm run bench` measures only the signatures.
