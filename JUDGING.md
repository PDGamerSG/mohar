# Judge guide

Each judging area of the hackathon, what to open or run, and what you should see. No key or account is needed. Commands run from the root of a clean checkout.

## Fastest path

| Time | What to do | What you should see |
| --- | --- | --- |
| 2:24 | Watch the [demo video](https://youtu.be/PKJv-H73yy8) | The attack, the charger, a fair stop, a payment without a network, and every app, recorded on the live site |
| 1 minute | Open [`/three`](https://mohar.pallabdas.me/three) and press **Switch both off** | The ordinary battery loses power while moving. The one with Mohar answers "not a sealed command" |
| 3 minutes | Finish that page: pay, then check the record | Power comes back without a network. Hide one entry, and your browser finds it |
| 3 minutes | Open [`/ev`](https://mohar.pallabdas.me/ev) and play the dishonest person | Five moments, five answers |
| About 1 minute | `scripts/verify.sh`, or `SKIP_DOCKER=1 scripts/verify.sh` | Every check of the main workflow, ending with `All checks passed` |

`scripts/verify.sh` needs Node 24 or newer, a C and C++ compiler, and Docker unless it is skipped. The first run also downloads packages and the Docker base image.

## Judging areas

| Area | Evidence | Where to look | What you should see |
| --- | --- | --- | --- |
| Problem understanding | E-rickshaws were switched off by strangers in July 2026. The wider problem: charging, driving, paying, parking and buying used all need trust without proof | [README](README.md#the-problem), [`/ev`](https://mohar.pallabdas.me/ev) | A named source, and what we did not find: no confirmed Indian case of a fake charger code |
| Innovation | The battery enforces fairness itself, even against the lender's own key. A second signature comes from a guardian, and a payment works with no network | [Threat model](docs/security/threat-model.md), **Drill: a thief has every lender key** in the console | The drill stops no battery |
| Technical implementation | One C program for the ESP32, the browser and the tests | `npm run test:c` | `"hostile":4200,"hostileAccepted":0`, `"cutsWhileMoving":0`, `13 of 13 tests passed` |
| | 15 kinds of attack | `npm run attack -- 2000` | `0` in every row of "got through" |
| | Rules, payments, permits, staff accounts | `npm test` | 161 pass, 1 skipped. On GitHub, with Postgres and Neo4j: 162 pass |
| Functional prototype | The live site, an [Android test build](https://github.com/PDGamerSG/mohar/releases/latest) for owners, drivers, technicians and cash agents, and an app for each person on one demo fleet | [`/apps`](https://mohar.pallabdas.me/apps) | What one person does, the others see |
| Feasibility | About 1 KB of state in the battery, and no operating system calls. A test for any maker's firmware | [For battery makers](docs/MAKERS.md), `npm run conform -- examples/cargo-loader.json` | `18 of 18 checks passed` |
| Scalability | Rules are fixed-time code, and the battery checks for itself | `npm run bench` | 5,344 orders sealed a second on one core of an Apple M1 Max on 24 December 2026. Your number will differ |
| | A new kind of EV is a declared profile, not new code | [`/studio`](https://mohar.pallabdas.me/studio) | The C code refuses a profile that is too harsh |
| User experience | An app for each person, English and Hindi, a voice for warnings, and text messages for a simple phone | [User guide](docs/user-guide.md) | A hired driver never sees the owner's debt |
| Real-world impact | Who it helps, who would pay, and which rules we compared | [README](README.md#who-it-helps-and-who-would-pay), [rules we looked at](docs/DETAILS.md#rules-we-looked-at) | A price that we call a guess, because no buyer was asked yet |
| Presentation | One document with everything | [Documentation (PDF)](docs/Mohar-Documentation.pdf), [docs index](docs/README.md) | |

## Repository

| What | Where |
| --- | --- |
| Continuous integration | [`test.yml`](.github/workflows/test.yml), [`esp32.yml`](.github/workflows/esp32.yml), [`android.yml`](.github/workflows/android.yml) |
| Container and host | [`Dockerfile`](Dockerfile), [`render.yaml`](render.yaml), [deployment guide](docs/operations/deployment.md) |
| Settings | [`.env.example`](.env.example), [configuration](docs/CONFIGURATION.md) |
| Licenses | [`LICENSE`](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md) |
| Made before Round 2 | [Disclosures](README.md#disclosures) |

## Known limits

The world around the code is simulated: vehicles, radio, chargers and the bank. The ESP32 sketch has not run on a physical board. The guardian has its own key but runs on our server. The [README](README.md#known-limits) lists the rest.
