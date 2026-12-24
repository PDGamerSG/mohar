# Configuration

Every setting the server reads. All of them are optional for a local run: without a setting, the matching feature falls back.

`npm run dev` loads `.env` when the file exists. `npm start` does not: there the settings come from the host. Copy [`.env.example`](../.env.example) to `.env`. Git ignores `.env`. An empty value counts as not set, except for the four numbers under Hosting: give those a number, or delete the line.

`GET /api/capabilities` tells you what a running server uses, and what it simulates.

## Keys that sign

| Variable | Default | What it does | Read in |
| --- | --- | --- | --- |
| `MOHAR_MASTER_KEY` | A new random key at each start | Every key of the lender is derived from it. At least 32 characters | `server/src/main.ts`, `vault.ts` |
| `MOHAR_GUARDIAN_KEY` | A new random key at each start | The guardian's own secret. Must differ from the one above | `server/src/main.ts`, `guardian.ts` |

With `NODE_ENV=production` the server refuses to start without both. Make one with `openssl rand -hex 32`. If you change either key, the demo fleets and links that exist already stop working.

## Storage

| Variable | Default | What it does | Read in |
| --- | --- | --- | --- |
| `DATABASE_URL` | None | Address of a Postgres server. It wins over `DATA_DIR` | `server/src/store.ts` |
| `DATA_DIR` | None (`./data/pg` in `.env.example`) | Folder for the built-in Postgres. Without both, data lives in memory only | `server/src/store.ts` |
| `NEO4J_URI` | None | Attack campaigns in Neo4j. Without it, or if it cannot be reached, they are worked out in memory | `server/src/graph.ts` |
| `NEO4J_USERNAME`, `NEO4J_PASSWORD`, `NEO4J_DATABASE` | `neo4j`, empty, the server's default | Sign-in for Neo4j | `server/src/graph.ts` |

The tables are created at the first start.

## Devices

| Variable | Default | What it does | Read in |
| --- | --- | --- | --- |
| `MQTT_URL` | None (the public EMQX broker in `.env.example`) | Connects separate batteries: an ESP32, or `npm run device`. The broker is not trusted | `server/src/main.ts`, `link.ts` |

## Services

| Variable | Default | What it does | Read in |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` | None | Claude answers questions about a fleet, and reads a payment date out of a driver's words | `server/src/advisor.ts` |
| `ANTHROPIC_MODEL` | The model named in `advisor.ts` | Another Claude model | `server/src/advisor.ts` |
| `SARVAM_API_KEY` | None | Speech, hearing and translation in Indian languages | `server/src/voice.ts` |
| `GNANI_API_KEY` | None | A second voice | `server/src/voice.ts` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | None | Razorpay in test mode. The server refuses to start with a live key | `server/src/payments.ts` |
| `RAZORPAY_WEBHOOK_SECRET` | None | Checks the signature on Razorpay's webhook | `server/src/payments.ts` |
| `INYA_API_KEY`, `INYA_BOT_ID`, `INYA_ENVIRONMENT` | None, none, `development` | Real phone calls through a Gnani agent | `server/src/voice.ts` |
| `CALL_ALLOWLIST` | None | The only numbers that may be called: 10 digits each, with commas between them. No list, no calls | `server/src/voice.ts` |

## Hosting

| Variable | Default | What it does | Read in |
| --- | --- | --- | --- |
| `PORT` | `8787` | Port of the server | `server/src/main.ts` |
| `NODE_ENV` | None | `production` makes the two signing keys mandatory | `server/src/main.ts` |
| `PUBLIC_URL` | The address of the request | Printed in QR codes. On Render, `RENDER_EXTERNAL_URL` is used when this is empty | `server/src/app.ts` |
| `PROXY_HOPS` | `0` | How many proxies stand in front, so limits count visitors and not the proxy | `server/src/main.ts` |
| `ASK_PER_DAY`, `SPEECH_PER_DAY` | `300`, `600` | Daily ceilings for calls that cost money, for all visitors together | `server/src/app.ts` |

## Tests and tools

| Variable | What it does |
| --- | --- |
| `TEST_DATABASE_URL` | `npm test` uses this Postgres in place of the embedded one |
| `TEST_NEO4J_URI`, `TEST_NEO4J_PASSWORD` | `npm test` also runs the Neo4j test |
| `ANDROID_HOME` | Where `npm run phone` looks for the Android SDK |
| `SKIP_DOCKER=1` | `scripts/verify.sh` leaves out the Docker image |
