# API

Two interfaces are meant for other software: one for a lender, one for a company that wants an owner's permit. Both live under `/api/v1`. The website itself uses the addresses under `/api/rooms`, which may change at any time.

You can try the lender's calls at [`/developers`](https://mohar.pallabdas.me/developers), with a test key that comes with your demo fleet.

## Rules for every call

- Send and receive JSON. An error is `{"error": "..."}` with a matching HTTP status.
- **Money is in paise.** `70000` is ₹700. Times are seconds since 1970.
- Limits count for each visitor and minute. Too many calls give status 429.
- A demo fleet is private to you. Start one:

```bash
curl -X POST https://mohar.pallabdas.me/api/rooms
```

The answer holds the number of the fleet (`room`) and its keys. `apiKey` starts with `mohar_test_`. `eventsKey` starts with `mohar_read_`: it can only read, and sees loans without the drivers' names.

## For a lender

Send `Authorization: Bearer mohar_test_...` with every call. At most 120 calls a minute for each fleet.

| Method and path | What it does |
| --- | --- |
| `GET /api/v1/machines` | All batteries of the fleet |
| `GET /api/v1/machines/:id` | One battery |
| `POST /api/v1/machines/:id/limit` | Asks for a limit: `{"type": "stop"}`, `"reduce"` or `"block_charging"` |
| `DELETE /api/v1/machines/:id/limit` | Takes every limit back. Always allowed |
| `GET /api/v1/cases` | Complaints: appeals, repairs, stuck payments, thefts |
| `GET /api/v1/events?after=0` | What happened, 100 entries at a time |
| `GET /api/v1/loans` | The loan book. `?late=1` gives late loans, `?late=1-30`, `31-60`, `61-90` or `over-90` one group |
| `GET /api/v1/loans/:id` | One loan |
| `POST /api/v1/loans` | Adds or updates loans. Each refused line comes back with its reasons |
| `POST /api/v1/loans/:id/payments` | Reports a payment with a reference. The same reference counts once |
| `POST /api/v1/loans/:id/connect` | Starts connecting a loan to a battery that proves itself |

There is no shortcut: a call goes through the same rules, guardian and battery as the console.

```bash
curl -X POST "https://mohar.pallabdas.me/api/v1/machines/DL-AM-0301/limit" \
  -H "Authorization: Bearer $MOHAR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"type":"stop"}'
```

`DL-AM-0301` is an e-ambulance, so the answer has status 422 and names the rule (shortened here):

```json
{
  "status": "refused",
  "delivery": null,
  "checks": [
    { "rule": "A battery that may be limited", "ok": false, "detail": "Someone's health depends on it. No stop command exists for it." }
  ]
}
```

| Status | Meaning |
| --- | --- |
| 200, `accepted` | Allowed, sealed twice and sent. It starts after the notice, not now |
| 202, `waiting_for_guardian` | Every rule passed, and a person at the guardian's desk has to agree |
| 422, `refused` | At least one rule said no. `checks` lists all of them |

Each page of events is signed. The headers `Mohar-Signature` and `Mohar-Public-Key` hold an Ed25519 signature and its key. There are no webhooks, on purpose: the server never calls an address that somebody typed in.

## For a company that wants a permit

There is no password and no API key. The company makes a P-256 key and signs every call. [`scripts/company.mjs`](../../scripts/company.mjs) does the whole path and is the best starting point:

```bash
node scripts/company.mjs https://mohar.pallabdas.me
```

It starts a demo fleet, joins as an invented charging company, and prints a link that lets you play the owner.

| Method and path | Who calls | What it does |
| --- | --- | --- |
| `GET /api/v1/connect/:room` | Anybody | The registry's public key, the companies, and what each type may ask for |
| `POST /api/v1/connect/:room/companies` | Company | Joins with a name, a type and a key |
| `POST /api/v1/connect/:room/asks` | Company | Sends a signed ask. Good for ten minutes and one phone |
| `GET /api/v1/connect/:room/asks/:id/answer` | Company | Waits: `waiting`, `opened` with four digits, `allowed`, `declined` or `too old` |
| `GET /api/v1/connect/:room/permits/:id` | Company | The permit with the owner's signature |
| `GET .../permits/:id/live`, `/history`, `/theft`, `/loan` | Company | Reads what the permit allows |
| `POST .../permits/:id/charge` | Company | Bills an amount within the limit. The same reference counts once |
| `POST .../permits/:id/service`, `/notice` | Company | Adds a repair, or sends a safety notice |

A signed call carries the header `Mohar-Signature: <time>.<signature>`. The signature is ECDSA P-256 with SHA-256, as 128 hex digits, over this text:

```text
MOHAR-CALL:<METHOD>:<path and query>:<time>:<SHA-256 of the body, in hex>
```

The time may differ from the server's by at most two minutes.

| Company | May ask for | At most |
| --- | --- | --- |
| Charging | `charge`, `live` | 30 days, ₹2,000 |
| Garage (`service`) | `live`, `history`, `service` | 7 days |
| Insurer (`insurance`) | `history`, `theft` | 366 days |
| Lender | `loan`, `history` | 366 days |
| EV maker | `history`, `notice` | 366 days |

Sources: `server/src/public-api.ts`, `server/src/connect.ts`, `server/src/loans.ts`.

## State of the server

| Path | Answer |
| --- | --- |
| `GET /api/health` | `{"ok": true, "liveRooms": 1}` when the database answers |
| `GET /api/capabilities` | Which services are connected, and what is simulated |
| `GET /api/selftest` | Attacks the battery program now and counts what got through |
