# Troubleshooting

## Setup

| What you see | Why | What to do |
| --- | --- | --- |
| `Unknown file extension ".ts"`, or a syntax error in a `.ts` file | Node is older than 24 | `node -v`, then install Node 24 or newer |
| `Cannot find package 'hono'` | The packages are not installed | `npm ci` |
| `EADDRINUSE: address already in use :::8787` | Another program uses the port | `PORT=8788 npm run dev` |
| `MOHAR_MASTER_KEY is not set. Using a throwaway key` | Normal on your computer | Nothing. Set both keys in `.env` if demo fleets should survive a restart |
| `MOHAR_GUARDIAN_KEY must differ from MOHAR_MASTER_KEY` | Both have the same value | Make a second one with `openssl rand -hex 32` |
| `Only Razorpay test keys (rzp_test_...) are allowed` | A live key is set | Use test keys. The prototype must not move money |
| `Neo4j not reachable, using memory` | The address or the password is wrong, or it is not running | Nothing breaks. Fix `NEO4J_URI`, or leave it empty |
| `npm run test:c` stops at `cc: not found` | No C compiler | macOS: `xcode-select --install`. Debian or Ubuntu: `sudo apt install build-essential` |
| `scripts/verify.sh` stops at Docker | Docker is not running | Start it, or use `SKIP_DOCKER=1 scripts/verify.sh` |

## On the website

| What you see | Why | What to do |
| --- | --- | --- |
| A working page sends you back to `/business` | It was opened without its key | Open it from `/apps` or `/business` |
| `This demo room does not exist` | The server was restarted without a database or with new keys | Start again from `/business` |
| `Too many requests` | A limit for each visitor | Wait a minute |
| No voice, or the advisor is off | No key for Sarvam, Gnani or Claude | See `/api/capabilities` and [CONFIGURATION.md](CONFIGURATION.md) |
| The front page shows no 3D picture | The browser has no WebGL | Turn on hardware acceleration. `/ev` and `/three` work without it |

## On a phone

| What you see | Why | What to do |
| --- | --- | --- |
| A code from your computer does not open on the phone | The code says `localhost`, which is the phone itself | Set `PUBLIC_URL`, or use the live site |
| The owner's app cannot make a key over your home network | Browsers allow signing keys only over HTTPS or on `localhost` | Use the live site, or an HTTPS tunnel, and set `PUBLIC_URL` to its address |
| Android blocks the app file | It is not from the Play Store | Allow this source when Android asks |

## Separate devices

| What you see | Why | What to do |
| --- | --- | --- |
| `npm run device` connects, but the console shows nothing | `MQTT_URL` is empty on the server, so it does not listen | Set `MQTT_URL` in `.env` and start the server again |
| The ESP32 sketch does not compile: `provision.h` is missing | It is made for each device | Press **Add separate device** in the console, then `node firmware/esp32/provision.mjs device.json` |

If your problem is not here, open an [issue](https://github.com/PDGamerSG/mohar/issues) with your Node version and the message.
