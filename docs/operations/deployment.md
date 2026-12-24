# Deployment

The website, the API and the simulated fleets are one Node process with one Postgres database.

```mermaid
flowchart LR
  push["Push to main"] --> render["Render builds it<br/>npm ci --omit=dev"]
  push --> ci["GitHub Actions<br/>test.yml"]
  render --> web["Web service<br/>npm start"]
  web --> domain["mohar.pallabdas.me"]
  web --> db[("Postgres on Render<br/>mohar-db")]
  web -.-> mqtt["MQTT broker<br/>broker.emqx.io"]
```

Sources: [`render.yaml`](../../render.yaml), [`.github/workflows/test.yml`](../../.github/workflows/test.yml).

## On Render

1. Create a Blueprint from this repository. Render reads `render.yaml` and makes the web service and the database in Singapore.
2. Render generates `MOHAR_MASTER_KEY` and `MOHAR_GUARDIAN_KEY`. Type in the keys for Claude, Sarvam and Gnani if you have them. Without them, those features are off.
3. Point your domain at the service, and set `PUBLIC_URL` to it. QR codes carry that address.
4. Open `/api/health`, then `/api/capabilities` to see what is connected.

Every push to `main` deploys. Render does not wait for GitHub Actions, so merge only when the tests are green.

## With Docker

```bash
docker build -t mohar .
docker run -d --name mohar -p 8787:8787 \
  -e NODE_ENV=production \
  -e MOHAR_MASTER_KEY="$(openssl rand -hex 32)" \
  -e MOHAR_GUARDIAN_KEY="$(openssl rand -hex 32)" \
  -e DATA_DIR=./data/pg -v mohar-data:/app/data \
  -e PUBLIC_URL=https://mohar.example.com \
  mohar
```

Keep the two keys somewhere safe. With new keys, the fleets in the database can no longer be used. For more than a demo, set `DATABASE_URL` to a Postgres server in place of `DATA_DIR`.

## Things to know

- **Proxies.** Set `PROXY_HOPS` to the number of proxies in front. With a wrong number, all visitors share one limit. The server logs once how many addresses it sees.
- **Limits.** At most 150 demo fleets are in memory at a time, and one address can start 40 in an hour.
- **More than one server.** Fleets carry a version number, so two servers do not overwrite each other. Request limits are counted in each process.
- **HTTPS is needed.** Browsers allow signing keys, the camera and the installable apps only over HTTPS or on `localhost`.

## The Android app

The file on the [releases page](https://github.com/PDGamerSG/mohar/releases/latest) is a debug build. To make a new one, raise `versionCode` in `android/app/build.gradle.kts`, run `npm run phone -- test live` and `npm run phone -- crew live`, run `./gradlew assembleDebug` in `android/`, and attach the file as `mohar-android.apk`. The page `/apps` links to that name in the latest release.
