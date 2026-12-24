# Mohar in detail

The short version is the [README](../README.md). This file has every feature, test, limit and source.

*Mohar (मोहर) is the Hindi word for an official seal.*

**Keep fishy people off your electric vehicle.** The page `/ev` has five moments when somebody can cheat a driver or a buyer. You play the dishonest person, and real code answers.

| Moment | Who is fishy | What Mohar does |
| --- | --- | --- |
| Charging | A sticker or a fake charger | The charger signs its name, its price and the phone's fresh number. The driver compares a number on its screen |
| Driving | A stranger with an app | The battery refuses every order without a seal |
| Paying | A lender or a cash collector | Rules refuse to cut paid time. Receipts are signed, so a changed amount shows as forged |
| Parking | A thief | The battery notices that it was pulled out. A swap point that asks it reads "Reported stolen" |
| Buying used | A seller | The battery signs its own record: copied, stolen, or still on a loan |

### How the charger check works

1. The phone scans the code and makes up a random number.
2. The charger signs an offer: its name, its price, who gets the money, that number, and an end time two minutes away.
3. The phone checks two signatures. The registry's says that this key belongs to this charger and this payee. The charger's says that the offer is its own.
4. The charger shows four digits, worked out from its number and the phone's. The driver compares them. This finds a genuine code that was carried over from another charger, which no signature can find.

It does not help if the driver scans a sticker with another app, or says yes without looking. The charger is simulated on our server (`server/src/charger.ts`), and the check runs in the browser (`web/checks.js`). No money moves. Fake codes on chargers were [reported across Europe](https://ftnnews.com/travel-news/technology/qr-code-scam-at-ev-charging-stations-spreads-across-europe/). We found no confirmed case in India.

### How a company gets a permit

The code is in `server/src/connect.ts`. The pages are `/my` for the owner and `/company` for the company.

| Company | May ask for | At most |
| --- | --- | --- |
| Charging | Charge and bill up to a limit, charge level and temperature now | 30 days, ₹2,000 |
| Garage | Charge level and temperature now, battery record and repairs, add a repair | 7 days |
| Insurer | Battery record and repairs, theft reports | 1 year |
| Lender | What is open on the loan, battery record and repairs | 1 year |
| EV maker | Send safety notices, battery record and repairs | 1 year |

1. The owner's phone makes a P-256 key. In the Android app the phone's keystore holds it, in a separate chip where the phone has one. In a browser it is a key that cannot be exported.
2. The card that came with the EV makes this phone the owner's phone. One EV has one owner's phone.
3. A company makes its own key and joins. The registry's signature on its name, type and key is good for one day.
4. The company signs what it asks for. The code is good for ten minutes and for one phone.
5. The phone checks both signatures and the table above by itself. Then the company's screen shows four digits, and the owner compares them. This finds a genuine code that was carried somewhere else.
6. The phone signs the permit. Our server keeps it and cannot make one.
7. At every use the server checks the phone's signature, the end time, the company's status and that the phone is still the owner's. Two bills at the same moment cannot pass the limit together.

A new card or a sale ends the old phone and every permit. An EV with an open loan or a theft report cannot be handed over in the app. The lender's own rights come from the loan contract, so the app shows them and does not offer to end them. The lender can read the EV's log, so the log holds only fingerprints of permits and never a company's name.

**From a company's server.** `node scripts/company.mjs https://mohar.pallabdas.me` runs every step with an invented company. Each call carries `Mohar-Company` and `Mohar-Signature: time.signature`, over `MOHAR-CALL:method:path:time:sha256(body)`.

**Android.** `android/` holds one app for owners, drivers, hired drivers, technicians and cash agents. It shows the same pages as the web apps, and adds four things: the owner's key in the phone's keystore, a scanner, the phone's own voice for warnings, and its own window before a permit or a sale is signed. It starts at `/start`: somebody scans the code they were given, and the code says who they are. Only the owner's page can use the owner's key. The app loads nothing from other sites, so a real payment opens in the browser, where the payment company's script cannot reach anything of the app. We have not tried a real payment this way yet. A code can be forged, so a new key is tried before it replaces an old one, and a phone that has accounts asks before it adds another. A driver's or worker's link key stays in the app's private storage, as in a browser, and not in the keystore. That window reads the text that gets signed, asks for the fingerprint or the phone's lock, and does not trust the page. Build it with `./gradlew assembleDebug`. It needs Android 9 or newer. The scanner is Google's (ML Kit).

**The test phone.** All tests of the app run on one emulated phone, Android 16 with Google Play. It has a fingerprint, a PIN, and a camera that sees any code we hold in front of it. `npm run phone -- test` plays an owner from the first scan to the end of a permit, 14 checks in about a minute and a half, against a local server. `npm run phone -- crew` plays a technician, a cash agent, a driver and a hired driver, also without a network, in about four minutes. Add `live` for the real site. `npm run phone` lists the other commands. We have not used a real phone yet.

**Limits.** The registry is played by a button. In real use a person has to compare a company's papers with public records. The lender's desk can make a new card, so it can replace an owner's phone. The old phone sees it at once, but cannot prevent it. The battery's public record (heat, removals, theft yes or no) stays open to anybody who asks the battery, as a buyer needs it. What a company has already read cannot be taken back.

## The battery inside

We went deepest on the battery. Nobody far away should be able to switch off your EV all alone.

In July 2026, people used a free phone app to switch off e-rickshaw batteries over Bluetooth while the vehicles were moving. The batteries obeyed anyone in range.

Mohar makes a financed battery obey only sealed commands. The battery checks each seal itself, never cuts power while the vehicle is moving, and turns back on when the driver pays by UPI, even with no network.

The lender cannot stop it alone either. A limit needs a second signature from an independent guardian, 48 hours' notice, and time that is not already paid for. The battery enforces all three, even against the lender's own key. The one stop without an order is the battery's own [removal alarm](#limits-you-should-know). If the company disappears, the battery keeps working.

The same code guards an e-ambulance, which accepts no stop at all, and any EV that a maker declares.

Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".

![Front page: a public charger with a false payment sticker, and an e-rickshaw beside it](images/front.png)

![Five moments at /ev](images/ev.png)

![The front page: an order to stop needs two seals before the battery accepts it](images/battery.png)

![Lender console: the fleet, with the reason for every planned stop](images/console.png)

## Try it

**Live demo:** https://mohar.pallabdas.me

To run it yourself, you need Node 24 or newer.

```bash
npm ci
npm run dev
```

Open http://localhost:8787. The front page is one long security-printed note, like a banknote. Scroll through it and press the buttons: a charger wears a false code, a stranger switches off an ordinary e-rickshaw, a lender presses a seal and still has to wait, a paid battery comes back without a network, a stolen one gives itself away at a swap point, and a thief with every key gets nowhere. The picture is drawn in 3D and the people are invented, but every answer comes from the real battery code. From there the menu goes on in order: `/ev` lets you play five dishonest people, `/three` takes one battery through an attack, a payment and a check, `/apps` opens every app on one shared demo fleet or hands it to a phone with a code, and `/business` follows one loan from the battery maker to the last payment and opens every working page. The older addresses `/note` and `/story` lead into these pages. No account or key is needed. Features that need an outside service fall back, and `/three` lists what is live and what is simulated.

To use the outside services, copy `.env.example` to `.env` and fill in what you have.

### Take over the fleet yourself

1. Open `/business` and press **Open the lender console**. It opens your own demo fleet. In the console, press **Request pause** for Ramesh, who is two days late. The rules allow it and the battery accepts it, with at least 48 hours' notice.
2. Press **Skip 1 day** three times. The time has passed, but Ramesh is still driving, so the power stays on. Press **Park**, then **Skip 3 h** until the simulated clock is between 10 am and 5 pm. The power goes off after two minutes parked in those hours.
3. Open the driver page and pay. The power returns.
4. Press **Send the same stop to both**. An e-rickshaw waits until it is parked. An e-ambulance refuses.
5. Press **Drill: a thief has every lender key**. Nothing stops.
6. Scan the QR code with another phone and attack. Battery DL-ER-0430 is an ordinary one and stops. The sealed ones refuse.
7. Press **Send firmware that crashes** and skip three hours. One battery tries it, goes back to its old version, and the rollout stops by itself.
8. Download the evidence file and open it at `/verify`. Then backdate one warning, or hide one entry, and check it again.

## What it does

**On the battery** (`firmware/`, C99, one source for ESP32, WebAssembly and native tests)

- Checks an Ed25519 seal on every command, plus battery number, expiry, a counter against replays, and the role of the key. A payments key cannot pause a battery.
- Refuses any limit that the lender signed without the guardian. A new lender key and new firmware need two signatures as well.
- Obeys a stop only after the vehicle has been parked for two minutes with the key off, between 10 am and 5 pm. Standing in traffic with the key on does not count as parked for the first 30 minutes. A broken sensor counts as moving.
- Refuses any limit with less than 48 hours' notice, counted in hours the battery was awake. Refuses any limit inside time already paid for.
- Raises an alarm when it is pulled out of its vehicle. If nobody clears the alarm, it cuts its own power 30 minutes later, once it is parked, at any hour.
- Is never stopped by silence. If nobody pays and nobody sends anything, it slows down after the grace period and stays on.
- Works with no network: 9-digit backup codes, and a four-hour emergency unlock every 30 days.
- Accepts new firmware only if it is sealed, unchanged and newer. It installs while parked, and undoes itself if the new version does not report healthy in ten minutes.
- Raises an alarm at 60 °C or a 10 °C rise in a minute, and refuses charging. It does not cut the ride. The battery's own protection circuit stays in charge of the cells.
- Keeps a chained log and signs it with a key made on the battery. A copied label cannot sign.
- Gives live data only after a login. The phone shows a signed pass and proves it holds the key. The battery proves itself in the same step, and encrypts the answer for that phone (`firmware/src/mohar_login.c`). The parts are standard, from Monocypher. The exchange is our own and no outside expert has reviewed it.

**When an EV may be stopped**

| Vehicle | When it may stop |
| --- | --- |
| E-rickshaw | Two minutes parked with the key off, 10 am to 5 pm |
| E-ambulance | Never. It accepts no limit at all, and an unknown kind of battery is treated this way |
| An EV you declare | When its own safety profile allows it. A maker can also declare "slower, never off": no signature can then stop it completely |

**Your own battery type.** A maker declares when the battery is in use, how long it must rest, the hours, and the notice. The C code holds a floor under every profile: at least 48 hours' notice, two minutes' rest, and only between 10 am and 5 pm. A battery that cannot sense use gets a window of at most four hours, on working days. A profile below the floor is not used, and the battery is then never stopped. The profile is set once, at first start. No command can change it. Its hash is part of the battery's signed status, so the guardian refuses a battery that swapped its rules. A profile is still the maker's word: the code cannot know whether "in use" was measured honestly.

**Battery studio** (`/studio`)

- Fill in a form, and see in plain words when your battery may be stopped. The real C code says at once if a rule is too harsh.
- Test firmware against the declared rules. The test treats firmware as a closed box: up to 18 checks on who sent the stop, whether it is fair and whether it is safe now. Two faulty examples are included, and they fail.
- Makers start with [MAKERS.md](MAKERS.md) and a small example host in C.
- Test your own firmware on your own computer. Nothing is uploaded: `npm run conform -- examples/cargo-loader.json -- ./my-firmware`. The protocol is three questions in JSON lines, described at the top of `scripts/conform.mjs`.
- A pass is a self-test report, not a certificate. It can be saved as one readable page.

**Rule simulator** (`/rules`)

- Change a stop rule and see whom it would hit before anyone uses it: people who had already paid, who were using the battery, or who were stopped at night. A switch adds four days in which payment records stand still.
- The fleet is invented, from a fixed seed. It compares rules with each other and does not predict real payments. Mohar's own column reads its limits from the live rules engine.

**The guardian** (`server/src/guardian.ts`)

- Holds its own key. It signs a limit only against a fresh report signed by the battery itself, and only if that report shows enough unpaid days.
- Keeps its own count: at most a tenth of the fleet, or three batteries, in 24 hours.
- On its own it can only help a driver: protect during an appeal, a promise to pay or a medical need, and free every battery if the company disappears.
- Has a desk of its own (`/guardian`). Its link key comes from the guardian's secret, so the lender's server cannot make one. In the demo you get both links, because one visitor plays every part.
- Hears appeals. The user objects from the phone, and the battery is protected at once. The lender may answer but cannot close the appeal. The guardian reads both sides and the battery's own report, then decides with a written reason. Without an answer from the lender it can only decide for the user. A user who was right gets two weeks of protection and money back for lost hours. A second appeal within 30 days of a lost one is heard, but does not block the lender meanwhile.
- Can grant days that do not count. If the battery is broken, the vehicle was seized, or the user is ill or bereaved, the user asks from the phone and is protected at once. Nothing is forgiven: the contract ends that many days later. A fault also goes on the technician's list, and the desk sees how long the repair took.
- Can protect a whole area at once: a flood, a curfew, or a payment outage. In an outage rent still counts, but no limit can start.
- Can require a person to agree to every stop. The notice then counts from that yes.

**In the cloud** (`server/`, TypeScript)

- A rules engine in plain code decides. The vault seals only decisions made by that engine.
- Three steps, from mild to hard. **Block charging:** it keeps driving on the charge it has and will not charge. Nobody loses power at once, but the driver loses work when the battery is empty. **Speed cap.** **Pause**, only once parked. Each needs two signatures and full notice.
- Rentals can be limited after 2 days late. On a loan, a speed cap needs 30 days, and a pause needs 60 days and a week of the speed cap first.
- Fleet brake: at most a tenth of the fleet (or three batteries) can be limited in a day, and one button takes every planned limit back.
- A dispute or a promise to pay lifts the limit and blocks new ones. A warning that cannot be delivered lifts the limit too. A battery with no network hears this only when the driver's phone carries the message to it.
- A battery that is offline cannot be limited, because the guardian needs its fresh report.
- If power returns more than an hour after payment, or a limit was wrong, the driver is credited ₹250 for each started hour.
- The lender sees a driver's place to about 1 km. The exact place opens only during a removal alarm, and that is logged.
- Firmware goes to one battery, then four, then the rest. A failure stops it.

**For the driver** (`/driver`)

- Pay, listen, ask by voice, raise a dispute, in Hindi and English. Nine more languages are machine translated, and a translation that changes a number is thrown away.
- "परसों सात सौ रुपये दे दूँगा": Claude reads the date and amount and fills in a form. The driver confirms, and the rules decide.
- See, download and take back consent for each use of personal data.

**Phone app** (`/app`)

- Installs on a phone from the browser, in Hindi and English. One phone can hold several batteries.
- Opens without a network. It shows what it last knew and says how old that is. It holds paid codes and sealed commands, and keeps appeals and visit notes until the network returns.
- The technician has a work list: batteries with waiting messages, removed batteries, heat, broken sensors. A technician sees no debt and no exact place, and has no way to limit a battery.
- Paying and the simulated Bluetooth link need a network in this demo, because our server plays the radio.

**Cash, simple phones and other people** (`/sms`, `/paper`, roles in `/app`)

- A collection agent announces a visit a day ahead. The driver gets a code that the visitor must know. The driver is credited when the receipt is made, not when the agent hands the money in.
- Receipts, the fully paid certificate and a payment record for the next lender are signed. Anybody can check them, and a changed amount shows as forged. Part payments are saved towards the next day.
- **Money that left the bank and never arrived.** The driver types the 12-digit bank reference, in the app or by text message. No limit can start while the bank looks for it, for at most five days, the time [RBI's 2019 circular](https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=11693) gives banks for an unconfirmed payment to a merchant. The claim itself credits nothing. The bank's answer does, and late money still counts. A third claim in 30 days, or one after a reference nobody found, is looked up but does not protect. In this demo two buttons in the console play the bank.
- One word by text message is enough to see the balance, pay, get a code, report a fault or appeal. The page `/sms` plays the phone. No message gateway is connected.
- A hired driver sees whether it is safe to drive, and never what the owner owes.
- When a phone is lost, the lender locks the old one out: its links stop, and the battery no longer accepts its login.

**A stolen battery**

- The driver reports it in the app or by text, and gets a case number. Every station scan is added to the case, anybody who asks the battery who it is reads "Reported stolen", and the lender sees the exact place. Collection visits stop.
- One signed paper for the police and the insurer: when and where it was last, where it was seen, the police number, and a link that lets a found battery prove who it is. It says nothing about the debt.
- A report switches nothing off and blocks no limit, so a false one can neither harm a driver nor dodge a payment. When the battery is back, the guardian decides whether the days without it count.
- It does not promise recovery. A thief who never visits a station and blocks the network is not seen.

**Complaints register** (`/register`)

- Appeals, repairs, stuck payments, thefts and papers still owed, in one list with an owner, a date and the result. The lender and the guardian open the same list with their own keys, and drivers see their own cases in the app.
- Nobody types into it. It is read from what happened, so a late answer stays late. It can be downloaded for an auditor.
- Two deadlines come from RBI and name the circular: five days for a stuck payment, 30 days for the papers after the last instalment. The other deadlines are our own.
- A new kind of case is one line in `server/src/cases.ts` and one line that reads it.

**Staff accounts** (`/staff`, `server/src/staff.ts`)

- Before, everybody at a lender shared one link, and the log could not say who asked for a stop. Now each person signs in on their own device.
- There is no password. The person's browser makes a P-256 key that no page can read out, and signs each call: method, address, time and body. A recorded call is refused.
- A manager invites a person with a name and a role. The invitation works once, for one day. A lost device stops the moment a manager says so.
- Four roles: a manager does everything a lender can do, an officer asks for stops and writes down loans, an approver decides on loans, a reader changes nothing. A server address without a rule is refused, and a test fails if somebody adds one and forgets the rule.
- The first sign-in closes the shared lender link and the second person's link of that lender for good. One manager with a device always stays.
- Each log entry carries the person's number inside the locked text, so it cannot be changed later. Only the lender sees the name. A driver's evidence file shows the number.
- What the battery, the guardian or the demo world did carries no name. The lender's own software shows as "API".
- Handing out a phone link is logged. If somebody who took the technicians' or cash agents' link leaves, those links stop, and the crew gets new ones. A driver's link stays valid until the lender gives the driver a new phone link.
- Before it went live, a separate review tried to break it and found six ways, among them a held-back request that let a dismissed manager in again. All six are closed, each with a test.
- Not solved: whoever holds an unlocked device can act as that person, and a manager could invent a second person, which the log then shows. Technicians, cash agents and the guardian keep links of their own. If the only manager loses the device, nobody gets in.

**Financing day** (`/finance`)

- No battery, no loan. The battery signs a fresh number, so a number on paper is not enough. A battery that this lender has financed already is refused. If the lender is in a shared register, a battery that another lender finances is refused too.
- The driver gets the terms on their own phone and tells the fitter a code from it. The desk never sees that code.
- A second person with their own link decides. The desk alone cannot approve. A list from a spreadsheet can be read in, line by line, with a reason for each refused line.
- With staff accounts, the person who wrote an application down cannot decide on it, also if their role would allow it.
- In the demo one visitor plays everybody. The desk can also create the fitter's link, so the second person is the control that counts.

**Loan book** (`/loans`, `/api/v1/loans`)

- A lender brings the loans they have already: as a list from a spreadsheet, or from their own software. Good lines go in. Every other line comes back with all its reasons, and can be downloaded, repaired and sent again.
- A loan in the book gives no power over a battery. To connect one, the battery proves itself, the driver agrees, and a second person says yes. The battery then starts with a clean clock: days that were late before do not count against the driver.
- Sending a list again can only help the driver: the total, the instalment and the payments made cannot get worse, and a due date cannot move earlier. A column we do not know, such as a phone number, is not read and not kept.
- Payments the lender took elsewhere are reported with a reference. The same reference counts once.
- Late loans are grouped by days, as lenders report them: 1 to 30, 31 to 60, 61 to 90, and more than 90. Each group shows its loans, the overdue money, and everything still to pay on them. The list of a group can be downloaded and put next to the lender's own sheet. A group stops no battery, and it does not replace the lender's official classification.
- `npm test` works out the groups a second time from the list itself, with separate code, and compares every total. It also loads a list of 1,000 invented loans with 12 wrong lines, and checks the reason for each.

**Shared register** (`/shared`)

- Lenders invite each other. An invitation lets in one lender, once, within a day.
- If a battery proved itself to one lender, every other lender in the register is refused until that loan is paid. If two approve at the same moment, exactly one gets through.
- A loan that is only written in a loan book is weaker, because anybody can write down a number. Its lender gets a question. "Still open" refuses the second loan. "Not open", or two days without an answer, lets it go on.
- The other lender's name, the driver and the money stay private. Both lenders see which batteries in their own book are financed twice.
- It cannot know who is right if a lender answers wrongly, and it only covers lenders who joined. It does not replace CERSAI, the official registry for secured loans in India.

**For other software** (`/developers`, `/api/v1`)

- Read batteries, ask for a stop, take it back, follow events. A test key comes with every demo fleet, with no account.
- It goes through the same rules, guardian and battery as the console. A refusal lists every rule and why.
- The event feed is signed page by page. There are no webhooks, on purpose: the server never calls an address somebody typed in.

**For everyone else**

- `/battery`: is this battery genuine, and how was it used? The browser checks the signatures.
- `/verify`: check a lender's evidence file without uploading it. It finds changed entries, entries hidden as "about somebody else", and commands the battery obeyed that the lender did not show. The same check runs offline with `npm run verify -- file.json`.

## How a command travels

```
lender or payment
      |
rules engine      plain code; returns a decision with every rule it checked
      |
vault             seals that decision for one battery, with a counter and an expiry
      |
guardian          for a limit: reads the battery's own report, then signs too, or refuses
      |
any carrier       MQTT, or the driver's own phone; none of them is trusted
      |
battery agent     checks both seals, the counter, the role, the notice and the paid time
      |
two minutes parked, then the switch moves
```

Claude is not in this path. It can read the fleet and explain it, and it can fill in a form. It has no tool that changes anything.

| Folder | What is there |
| --- | --- |
| `firmware/src` | Battery agent and its WebAssembly surface |
| `firmware/esp32` | Arduino sketch and Wokwi circuit. `firmware/test/board` is the stand-in board for its tests |
| `server/src` | Rules, vault, fleet, payments, voice, graph, API |
| `web` | Front page, the five EV moments, the demo, the page for business, working pages, and `checks.js`, the shared verifier |
| `web/note` | Source of the front page. `npm run build:web` bundles it into `web/note.js`, which is kept in the repository |
| `web/house`, `web/home.html`, `web/index.html` | Two earlier front pages. They are kept but no longer served. The note still uses `web/house/build.js` for the charger and the thief |
| `web/note/blender` | Python scripts that build the 3D models in Blender and export them to `web/models` |
| `scripts` | Attack run, benchmark, separate device, evidence check, conformance test |
| `examples` | A declared safety profile |

Postgres holds rooms, payments and the log. Without a server, an embedded Postgres is used. Neo4j groups refused commands into attack campaigns and traces removed batteries; without it, the same questions are answered in memory.

## Real and simulated

| Real | Simulated |
| --- | --- |
| Battery agent, seals, codes, log chain | Vehicles, chargers, motion, cells and temperatures |
| Rules engine, vault, guardian checks, audit log, evidence check | Bluetooth radio (an HTTP endpoint anyone can reach) |
| Postgres, Neo4j, MQTT | UPI payment, unless Razorpay test keys are set. Live keys are refused |
| Sarvam and Gnani speech, Claude, when keys are set | Running the new firmware image. It is hashed, staged and rolled back, not executed |

The ESP32 sketch compiles (951,221 bytes of flash, 72%). The battery's C test suite also passes on an emulated ESP32 (QEMU) on every change to the firmware: 4,200 hostile commands and none accepted, 1,200 of 1,200 genuine ones accepted, and 2,000 random rides with no power cut while moving. See `.github/workflows/esp32.yml`. The emulator does not copy the chip's speed, so the signature-check time is still unknown. The sketch takes sealed orders over MQTT and the nine-digit code from a keypad, without a network. A contact raises the alarm when the battery is out of its vehicle for a second. The load runs through the closed contact of a relay, and the coil is powered only to cut it, so a dead chip or a restart leaves the vehicle running.

The sketch file itself runs in `npm run test:c`, on a stand-in for the board that plays pins, keys and time: 13 tests, among them two days without a network, five wrong codes, a bump in the road and a restart in the middle of a ride. That does not show timing on the chip, wiring or radio. The circuit was loaded in Wokwi once, with a small test program: contact and keypad answered. The sketch has not run on a real board. The driver's phone over Bluetooth is not in the sketch. Firmware updates are not wired up on the ESP32.

## Tests

```bash
npm run test:c     # battery agent, with address and undefined-behaviour checks
npm run check      # types
npm test           # server
npm run attack     # attack the agent and print what got through
npm run bench      # throughput on this machine
```

Measured on 23 December 2026 on an Apple M1 Max that was busy with other work:

| What | Result |
| --- | --- |
| Hostile commands against the native agent | 4,200 sent, 0 accepted |
| Genuine commands | 1,200 sent, 1,200 accepted |
| Random stop-and-go rides with a stop due | 2,000 rides, 0 cuts while moving, 0 cuts before two minutes parked |
| `npm run attack -- 2000`, 15 kinds of attack | 30,000 sent, 0 got through |
| Server tests, 24 December 2026 | 162 on GitHub Actions with real Postgres 17 and Neo4j 5. Without a Neo4j server, 161 pass and one is skipped |
| The ESP32 sketch on a stand-in board | 13 of 13 pass |
| Conformance test | Our agent passes with all four built-in profiles and a declared one. Three faulty firmwares are caught |
| Sealing in the cloud, one process | about 660 commands a second while the computer was heavily loaded, and 2,600 in an earlier, quieter run |

These are software tests we wrote ourselves. They are not a certificate.

## Limits you should know

- All signing keys come from one master secret in this prototype, including the key meant to stay offline. The guardian has its own secret, but in the demo it runs in the same process. A real deployment needs a hardware module, a separate offline root key, and a guardian that the lender does not control. The best model we found is an independent dispute-resolution body that sets the rules and hears appeals, with a separate trustee holding the key. We have asked nobody, and no law gives anyone this job.
- A guardian and a lender who work together can limit a driver who is late. They still cannot skip the notice, take back paid time or cut a moving vehicle.
- The removal alarm is an exception to the stop rules. It needs no seal and no notice, and it also cuts a battery inside paid time and at night, 30 minutes after the battery was pulled out and once it is parked. The service desk or the guardian has to clear it: putting the battery back is not enough. A driver who takes the battery out for a good reason can be stopped by this. The four-hour emergency unlock still works. An e-ambulance and a battery that is paid off only raise the alarm.
- The guardian checks that every battery gets the same firmware image. It does not check what is in the image.
- If the guardian disappears, no new limit is possible. We chose that it fails towards the driver.
- Someone with tools can bypass any electronic switch by rewiring the cells. Mohar can raise an alarm, not prevent that.
- Anyone near the keypad can lock it for an hour with five wrong codes. Payment over the network still works during that time.
- The battery's clock never runs backwards, but a forged time source could push it forward. Time messages carry a code made with the battery's secret for this reason.
- Whether a lender may limit a vehicle someone lives on is not settled law. Mohar's rules are a floor we chose.
- The idea of a notice before a cut is not ours. For consumer vehicles, Nevada law already asks lenders to wait 30 days, to give 48 hours' notice, and never to cut a vehicle in use ([NRS 598.9715](https://nevada.public.law/statutes/nrs_598.9715)). Its 30 days are stricter than our rental plan. Mohar makes the battery enforce it.

## Rules we looked at

- **AIS-156 Amendment 5**, dated 18 August 2026, adds clause 6.12: seven tests for any wireless link to a battery controller in an L-category vehicle ([text on ARAI's site](https://hmr.araiindia.com/storage/ais-details/1787889123_AIS_156_with_Amd%201%20to%205.pdf)). They are discovery, pairing and login, commands from strangers, replay, fake batteries, flooding and malformed messages. The text gives no start date, and we found no gazette notice that sets one. Our self-test covers five of the seven at message level. Discovery needs a radio. Battery data now needs a login and is encrypted, but that has run only in our simulation, not over Bluetooth. The page `/ais156` lists every gap. We claim no compliance.
- **RBI's 2026 directions** on financed phones, tablets and laptops ([RBI](https://rbi.org.in/Scripts/NotificationUser.aspx?Id=13672)): gradual limits from 30 days past due, full limits only from 60, work not blocked, reversal within an hour, ₹250 an hour for delay, no use of location history. They do not cover vehicle batteries. We use them as a benchmark by choice. Our daily rental plan is prepaid and starts earlier, at 2 days.
- **Battery Pack Aadhaar (BPAN)**: a December 2026 draft would give every traction battery an identity and a record from April 2028 ([Autocar Professional](https://www.autocarpro.in/news/centre-proposes-unique-digital-id-for-electric-vehicle-batteries-to-be-phased-in-from-april-2028-136551)). Our passport is a demo of the idea, not an official number.
- **Digital Personal Data Protection Rules, 2025**: the driver page has an itemised notice, consent for each use, a way to take it back and a download. This is not legal advice or a compliance claim.

## Disclosures

**Made before Round 2:** the concept, the Round 1 deck, and a small JavaScript model of the battery logic (19 December 2026). None of that code is in this repository. The battery agent was written again in C, and everything else here is new.

**Fonts:** [Anek](https://github.com/EkType/Anek) by Ek Type and [Rozha One](https://github.com/itfoundry/rozha) by Indian Type Foundry (both SIL Open Font Licence, in `web/fonts`).

**Libraries on the front page:** [three.js](https://threejs.org) and [Lenis](https://github.com/darkroomengineering/lenis) (MIT), [GSAP](https://gsap.com) (GSAP standard licence, free to use). The 3D models are our own.

**Open source used:** [Monocypher](https://monocypher.org) 4.0.2 (BSD-2-Clause or CC0, copied into `firmware/vendor`), Hono, `@hono/node-server`, MQTT.js, node-postgres, node-qrcode and Zod (MIT), PGlite, the Neo4j driver and the Anthropic SDK (Apache-2.0). The ESP32 sketch uses Arduino-ESP32 and PubSubClient. Tests use Aedes.

**Services used when configured:** Claude, Sarvam, Gnani, Neo4j, Razorpay test mode, and the public EMQX broker.

**Personal data:** all drivers and debts in the demo are invented.

## Licence

MIT, see [`LICENSE`](../LICENSE). Monocypher keeps its own licence.
