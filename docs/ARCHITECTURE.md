# Architecture

How the parts of Mohar fit together, for somebody who reads the code for the first time. The [README](../README.md) shows how to run it, and [CONFIGURATION.md](CONFIGURATION.md) lists every setting.

One idea explains most of the design: **the battery trusts nobody, so it checks everything itself.** The server, the network, the phone and the lender can each be broken into, and the battery's rules still hold.

## The parts

```mermaid
flowchart LR
  subgraph clients["Browser and phone"]
    pages["Pages<br/>web/*.html, web/*.js"]
    checks["Signature checker<br/>web/checks.js"]
    android["Owner's app<br/>android/"]
  end
  subgraph server["Server · one Node process"]
    app["Routes and limits<br/>server/src/app.ts"]
    room["One demo fleet<br/>server/src/room.ts"]
    policy["Rules engine<br/>server/src/policy.ts"]
    vault["Vault, all lender keys<br/>server/src/vault.ts"]
    guardian["Guardian, own key<br/>server/src/guardian.ts"]
    wasm["Simulated batteries<br/>firmware/mohar_agent.wasm"]
  end
  device["Separate battery<br/>ESP32 sketch or scripts/device.ts"]
  db[("Postgres or PGlite<br/>server/src/store.ts")]

  pages --> checks
  android --> pages
  pages -- "HTTPS /api" --> app --> room
  room --> policy --> vault
  room --> guardian
  room --> wasm
  room -- "MQTT" --> device
  room --> db
```

Sources: `server/src/app.ts`, `server/src/room.ts`, `server/src/agent.ts`, `server/src/link.ts`, `android/app/src/main/kotlin/me/pallabdas/mohar/MainActivity.kt`.

| Part | What it does | Status |
| --- | --- | --- |
| `firmware/src/mohar_agent.c` | The battery program. One source for the ESP32, for WebAssembly and for native tests | Works. Never run on a physical board |
| `firmware/src/mohar_login.c` | Login and encryption between a phone and a battery | Works in the simulation. Not tried over Bluetooth |
| `firmware/esp32/mohar_pack/` | The battery program with a relay, a keypad and MQTT | Compiles, and passes its tests on a stand-in board |
| `server/src/policy.ts` | The rules. Plain code, no model, no network | Works |
| `server/src/vault.ts` | Derives the lender's keys from one master secret and signs. It seals only decisions that the rules engine made | Works |
| `server/src/guardian.ts` | The second signature, appeals, days that do not count | Works. Runs in the same process as the lender's server in this demo |
| `server/src/room.ts` | One demo fleet: 24 e-rickshaws, one e-ambulance, their drivers, a clock and the log | Works. The world around the batteries is simulated |
| `server/src/connect.ts` | Companies, owners and permits | Works. The companies are invented |
| `server/src/staff.ts` | People at a lender, their roles and signed calls | Works |
| `server/src/loans.ts`, `shared.ts` | Loan book, and the register that lenders share | Works |
| `server/src/payments.ts` | Orders, proof and one-time capture of a payment | Works with a simulated bank, or Razorpay test keys |
| `server/src/advisor.ts`, `voice.ts` | Explanations by Claude, speech by Sarvam and Gnani | Works when keys are set. Nothing here can change a battery |
| `server/src/graph.ts` | Attack campaigns, in Neo4j or in memory | Works |

A **room** is one private demo fleet. A visitor gets a new one, with links for every role. Rooms are saved to the database, and leave memory after 15 minutes without a visitor.

## Outside services

```mermaid
flowchart LR
  subgraph people["People"]
    owner["Owner or driver"]
    lender["Lender's staff"]
    company["Charging company, garage,<br/>insurer, maker"]
  end
  mohar["Mohar server"]
  pay["Razorpay, test mode"]
  llm["Claude"]
  voice["Sarvam and Gnani"]
  broker["MQTT broker"]
  neo["Neo4j"]

  owner --> mohar
  lender --> mohar
  company --> mohar
  mohar -.-> pay
  mohar -.-> llm
  mohar -.-> voice
  mohar -.-> broker
  mohar -.-> neo
```

A dashed line is optional. Without it, the server uses a fallback.

| Service | What is sent | Without it |
| --- | --- | --- |
| Razorpay, test keys only | Amount, room and battery number | A simulated UPI bank with the same steps |
| Claude | A lender's question with facts from that demo fleet, or a driver's words about a payment date | The feature says that it is off, and a form remains |
| Sarvam, Gnani | The text of a warning, or a driver's recorded question | No sound. The text stays |
| MQTT broker | Sealed orders, and reports with an authentication code. The content is not encrypted | Only batteries simulated on the server |
| Neo4j | Refused commands and removed batteries | The same questions are answered in memory |

## A stop, step by step

```mermaid
sequenceDiagram
  autonumber
  actor L as Lender
  participant P as Rules engine
  participant V as Vault
  participant G as Guardian
  participant B as Battery program
  L->>P: Asks for a stop
  P->>P: Checks days late, consent, disputes, fleet brake
  alt A rule says no
    P-->>L: Refused, with every rule and the reason
  else Every rule says yes
    P->>V: Decision
    V->>G: Order with the lender's seal
    B-->>G: Report signed by the battery itself
    G->>G: Counts unpaid days again, and its own daily limit
    G->>B: Order with both seals
    B->>B: Checks seals, counter, notice, paid time
    Note over B: At least 48 hours later, parked for two minutes,<br/>between 10 am and 5 pm
    B->>B: Power off
  end
```

Sources: `server/src/policy.ts` (`restrict`), `server/src/vault.ts` (`seal`), `server/src/guardian.ts` (`cosign`), `firmware/src/mohar_agent.c`.

The decision object matters: the rules engine is the only code that can create one, and the vault refuses to sign anything else. So no route can skip the rules by mistake.

## A payment without a network

```mermaid
sequenceDiagram
  autonumber
  actor D as Driver
  participant S as Server
  participant K as Bank, simulated or Razorpay test
  participant B as Battery without network
  D->>S: Pays for one day
  S->>K: Creates an order
  K-->>S: Proof of payment
  S->>S: Captures the order once
  S-->>D: Sealed order, or a 9-digit code
  D->>B: Phone carries the order, or the driver types the code
  B->>B: Checks the seal and adds a day
  B-->>D: Power back
```

Sources: `server/src/payments.ts`, `server/src/room.ts`, `firmware/src/mohar_agent.c`.

The database marks an order as paid in one statement, so two requests at the same moment cannot unlock twice.

## A company gets a permit

```mermaid
sequenceDiagram
  autonumber
  participant C as Company
  participant S as Server
  actor O as Owner's phone
  C->>S: Signed ask: what, how long, how many rupees
  C-->>O: Shows a QR code
  O->>S: Reads the ask and sends a fresh number
  O->>O: Checks the registry's and the company's signature
  S-->>C: Four digits for the company's screen
  O->>O: Owner compares the digits and says yes
  O->>S: Permit signed with the phone's own key
  C->>S: Each use is a signed call
  S->>S: Checks signature, time, money and status again
```

Sources: `server/src/connect.ts`, `web/my.js`, `web/company.js`, `scripts/company.mjs`.

The server stores permits and cannot make one, because it never has the phone's key. No permit can give the owner's name, the place of the EV, or a way to stop it: those items do not exist in the list.

## Data model

```mermaid
erDiagram
  ROOMS ||--o{ AUDIT : "is logged in"
  ROOMS ||--o{ PAYMENTS : receives
  ROOMS ||--o{ LOANS : "keeps in its book"
  LOANS ||--o{ LOAN_PAYMENTS : "is paid by"
  ROOMS ||--o{ STAFF : employs
  ROOMS ||--o{ COMPANIES : knows
  ROOMS ||--o{ OWNERS : has
  COMPANIES ||--o{ ASKS : sends
  COMPANIES ||--o{ PERMITS : holds
  OWNERS ||--o{ PERMITS : signs
  PERMITS ||--o{ USES : "is used by"
  ROOMS {
    text id PK
    text snapshot
    int version
  }
  AUDIT {
    text room PK
    int seq PK
    text entry
    text hash
  }
  PAYMENTS {
    text order_id PK
    text payment_id
    int amount
    text status
  }
  PERMITS {
    text room PK
    text id PK
    text entry
    text signature
    int spent
    int ended
  }
  STAFF {
    text room PK
    text id PK
    text role
    text key
    text status
  }
```

Source: `SCHEMA` in `server/src/store.ts`. The lines show how the data belongs together. The tables have no foreign keys: every row carries the number of its room. The tables `shared_members`, `shared_invites`, `shared_held` and `shared_asks` hold the register between lenders, and `sales` holds one-time codes for handing over an EV. The diagram leaves them out.

- The batteries and drivers of a fleet are one snapshot in `rooms`. The `version` column stops two servers from overwriting each other.
- Money is stored in paise, as whole numbers.
- Each log entry's hash covers the hash before it: SHA-256(previous hash + SHA-256(entry)). An entry about another driver can be replaced by its digest, and the chain still holds.

## Pages

There is no framework. Each page is one HTML file with its own script, and `server/src/app.ts` serves a fixed list of files. Every page gets a Content-Security-Policy that names its own inline scripts by hash.

Two scripts are bundled and committed: `web/note.js`, the 3D front page, and `web/house.js`. After a change in `web/note/`, run `npm run build:web`.

## What is not built

| Part | State |
| --- | --- |
| A physical board | The sketch passes on a stand-in board and the C tests pass on an emulated ESP32 |
| Bluetooth between phone and battery | The server plays the radio, at `/api/rooms/:room/radio/:pack` |
| Firmware updates on the ESP32 | Checked, staged and undone in the simulation, not in the sketch |
| A guardian outside the lender's server | Own key and own book, same process |
| A real bank, text-message gateway or company | Simulated. The page says so where it matters |
