# Third-party notices

Code, fonts and services by others that Mohar uses. Mohar's own code is [MIT](LICENSE).

## Copied into this repository

| Component | Where | License |
| --- | --- | --- |
| [Monocypher](https://monocypher.org) 4.0.2 | `firmware/vendor/monocypher`, and inside `firmware/mohar_agent.wasm` | BSD-2-Clause or CC0-1.0, see [LICENCE.md](firmware/vendor/monocypher/LICENCE.md) |
| [Anek](https://github.com/EkType/Anek) by Ek Type | `web/fonts/anek-*.woff2` | SIL Open Font License 1.1, see [OFL.txt](web/fonts/OFL.txt) |
| [Rozha One](https://github.com/itfoundry/rozha) by Indian Type Foundry | `web/fonts/rozha-*.woff2` | SIL Open Font License 1.1, see [OFL-RozhaOne.txt](web/fonts/OFL-RozhaOne.txt) |
| [three.js](https://threejs.org) | Bundled into `web/note.js` and `web/house.js` | MIT |
| [Lenis](https://github.com/darkroomengineering/lenis) | Bundled into the front page | MIT |
| [GSAP](https://gsap.com) | Bundled into the front page | [GSAP standard license](https://gsap.com/standard-license), free of charge. Not an open source license |
| Gradle wrapper | `android/gradle/wrapper` | Apache-2.0 |

The 3D models and drawings are our own.

## Installed by npm

| Package | Purpose | License |
| --- | --- | --- |
| `hono`, `@hono/node-server` | Web server | MIT |
| `zod` | Checks what comes in | MIT |
| `pg` | Postgres | MIT |
| `@electric-sql/pglite` | Embedded Postgres | Apache-2.0 |
| `neo4j-driver` | Attack graph | Apache-2.0 |
| `mqtt` | Separate devices | MIT |
| `qrcode` | QR codes | MIT |
| `@anthropic-ai/sdk` | Claude | Apache-2.0 |
| `aedes`, `esbuild`, `@types/*` | Tests and builds | MIT |
| `typescript` | Type check | Apache-2.0 |

## Firmware and Android

| Component | Purpose | License |
| --- | --- | --- |
| Arduino-ESP32 | Board support for the sketch | LGPL-2.1 |
| PubSubClient | MQTT on the ESP32 | MIT |
| AndroidX activity, fragment, biometric, core, webkit | Owner's app | Apache-2.0 |
| Google Play services code scanner (ML Kit) | Scans a code | Google's terms for Play services and ML Kit |

## Services, only when configured

Claude by Anthropic, Sarvam, Gnani, Razorpay in test mode, Neo4j, and the public MQTT broker of EMQX. Each has its own terms.
