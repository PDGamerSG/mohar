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

## The same idea at home

**Connected is not trusted.**

Your phone joins any Wi-Fi. Your AI assistant reads any letter. Your door, car and pump take orders from far away. Being connected says nothing about being honest. Mohar answers three questions:

| Question | Page | What it does |
| --- | --- | --- |
| What does this network learn about me? | `/wifi` | Shows which site names and messages a stranger, the owner of the Wi-Fi or your provider could read, from a recording of your own device |
| What is my AI being told? | `/letter` | Shows text that an assistant reads and you do not see, and what happens if the assistant believes it |
| What can it make my things do? | `/things` | Puts the rules inside the thing. A genuine key is not enough for a risky order: somebody who is there has to say yes |

It does not stop all hacking, and nothing does. It shows what gets out, and it limits what a stolen key or a fooled assistant can do. Investment scams, about 77% of the reported losses from online fraud in India in 2025 ([I4C figures, in the press](https://www.fastbull.com/brokersview/news/indians-lost-over-%E2%82%B9198-billion-to-financial-fraud-in-2025-i4c-ncrp-data-show-319040)), are outside its reach. So are fake apps and shared screens.

We went deepest on one thing, a battery. Nobody far away should be able to switch off your things all alone.

In July 2026, people used a free phone app to switch off e-rickshaw batteries over Bluetooth while the vehicles were moving. The batteries obeyed anyone in range.

Mohar makes a financed battery obey only sealed commands. The battery checks each seal itself, never cuts power while the vehicle is moving, and turns back on when the driver pays by UPI, even with no network.

The lender cannot stop it alone either. A limit needs a second signature from an independent guardian, 48 hours' notice, and time that is not already paid for. The battery enforces all three, even against the lender's own key. If the company disappears, the battery keeps working.

The same code guards a water pump, an electricity meter, an oxygen machine, and any machine a maker declares. A second, more general guard decides about any order to any thing.

Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".

![Front page: a public charger with a false payment sticker, and an e-rickshaw beside it](images/front.png)

![Five moments at /ev](images/ev.png)

![Guided story: an order needs two seals before the battery accepts it](images/story.png)

![Lender console: a stop is due, but the pump keeps running because it is watering](images/console.png)

## Try it

**Live demo:** https://mohar.pallabdas.me

To run it yourself, you need Node 24 or newer.

```bash
npm ci
npm run dev
```

Open http://localhost:8787. The front page is one day in one street. Scroll from the morning to the night: a charger wears a false code, names leave a phone at a tea stall, a letter hides a line, a door waits for your yes, and nine machines answer “switch everything off”. The picture is drawn in 3D and the people are invented, but every answer comes from the code behind the pages above. The battery has its own page, `/note`: one long security-printed note. Scroll through it and press the buttons: send a stranger's order, hold to press the lender's seal, carry a paid order with no network. The picture is an illustration, and every answer beside it comes from the real battery code. The older step-by-step story, with **Play the whole story**, is at `/story`. No account or key is needed. Features that need an outside service fall back, and `/note` lists what is live and what is simulated.

To use the outside services, copy `.env.example` to `.env` and fill in what you have.

### Take over the fleet yourself

1. Open `/note` and press **Lender** at the top. It opens your own demo fleet. In the console, press **Request pause** for Ramesh, who is two days late. The rules allow it and the battery accepts it, with at least 48 hours' notice.
2. Skip three days. The time has passed, but Ramesh is still driving, so the power stays on. Press **Park**. Two minutes later it goes off.
3. Open the driver page and pay. The power returns.
4. Press **Send the same stop to all four**. A battery, a water pump, an electricity meter and an oxygen machine each answer in their own way.
5. Press **Drill: a thief has every lender key**. Nothing stops.
6. Scan the QR code with another phone and attack. Battery DL-ER-0430 is an ordinary one and stops. The sealed ones refuse.
7. Press **Send firmware that crashes** and skip three hours. One battery tries it, goes back to its old version, and the rollout stops by itself.
8. Download the evidence file and open it at `/verify`. Then backdate one warning, or hide one entry, and check it again.

## What it does

**On the battery** (`firmware/`, C99, one source for ESP32, WebAssembly and native tests)

- Checks an Ed25519 seal on every command, plus battery number, expiry, a counter against replays, and the role of the key. A payments key cannot pause a battery.
- Refuses any limit that the lender signed without the guardian. A new lender key and new firmware need two signatures as well.
- Cuts power in one place only, after the vehicle has been parked for two minutes with the key off, between 10 am and 5 pm. Standing in traffic with the key on does not count as parked for the first 30 minutes. A broken sensor counts as moving.
- Refuses any limit with less than 48 hours' notice, counted in hours the battery was awake. Refuses any limit inside time already paid for.
- Is never stopped by silence. If nobody pays and nobody sends anything, it slows down after the grace period and stays on.
- Works with no network: 9-digit backup codes, and a four-hour emergency unlock every 30 days.
- Accepts new firmware only if it is sealed, unchanged and newer. It installs while parked, and undoes itself if the new version does not report healthy in ten minutes.
- Raises an alarm at 60 °C or a 10 °C rise in a minute, and refuses charging. It does not cut the ride. The battery's own protection circuit stays in charge of the cells.
- Keeps a chained log and signs it with a key made on the battery. A copied label cannot sign.
- Gives live data only after a login. The phone shows a signed pass and proves it holds the key. The battery proves itself in the same step, and encrypts the answer for that phone (`firmware/src/mohar_login.c`). The parts are standard, from Monocypher. The exchange is our own and no outside expert has reviewed it.

**The same agent on other machines**

| Machine | When it may stop |
| --- | --- |
| Battery | Parked two minutes with the key off, 10 am to 5 pm |
| Water pump | Ten minutes idle, never during a watering turn, 10 am to 5 pm |
| Electricity meter | 10 am to 2 pm, never on Sunday |
| Care machine, such as an oxygen concentrator | Never. It accepts no limit at all, and an unknown machine type is treated this way |
| A machine you declare | When its own safety profile allows it. A maker can also declare "slower, never off": no signature can then stop it completely |

**Your own machine type.** A maker declares when the machine is in use, how long it must rest, the hours, and the notice. The C code holds a floor under every profile: at least 48 hours' notice, two minutes' rest, and only between 10 am and 5 pm. A machine that cannot sense use gets a window of at most four hours, on working days. A profile below the floor is not used, and the machine is then never stopped. The profile is set once, at first start. No command can change it. Its hash is part of the machine's signed status, so the guardian refuses a machine that swapped its rules. A profile is still the maker's word: the code cannot know whether "in use" was measured honestly.

**Machine studio** (`/studio`)

- Fill in a form, and see in plain words when your machine may be stopped. The real C code says at once if a rule is too harsh.
- Test firmware against the declared rules. The test treats firmware as a closed box: up to 18 checks on who sent the stop, whether it is fair and whether it is safe now. Two faulty examples are included, and they fail.
- Makers start with [MAKERS.md](MAKERS.md) and a small example host in C.
- Test your own firmware on your own computer. Nothing is uploaded: `npm run conform -- examples/cold-store.json -- ./my-firmware`. The protocol is three questions in JSON lines, described at the top of `scripts/conform.mjs`.
- A pass is a self-test report, not a certificate. It can be saved as one readable page.

**Rule simulator** (`/rules`)

- Change a stop rule and see whom it would hit before anyone uses it: people who had already paid, who were using the machine, or who were stopped at night. A switch adds four days in which payment records stand still.
- The fleet is invented, from a fixed seed. It compares rules with each other and does not predict real payments. Mohar's own column reads its limits from the live rules engine.

**The guardian** (`server/src/guardian.ts`)

- Holds its own key. It signs a limit only against a fresh report signed by the machine itself, and only if that report shows enough unpaid days.
- Keeps its own count: at most a tenth of the fleet, or three machines, in 24 hours.
- On its own it can only help a driver: protect during an appeal, a promise to pay or a medical need, and free every machine if the company disappears.
- Has a desk of its own (`/guardian`). Its link key comes from the guardian's secret, so the lender's server cannot make one. In the demo you get both links, because one visitor plays every part.
- Hears appeals. The user objects from the phone, and the machine is protected at once. The lender may answer but cannot close the appeal. The guardian reads both sides and the machine's own report, then decides with a written reason. Without an answer from the lender it can only decide for the user. A user who was right gets two weeks of protection and money back for lost hours. A second appeal within 30 days of a lost one is heard, but does not block the lender meanwhile.
- Can grant days that do not count. If the machine is broken, the vehicle was seized, or the user is ill or bereaved, the user asks from the phone and is protected at once. Nothing is forgiven: the contract ends that many days later. A fault also goes on the technician's list, and the desk sees how long the repair took.
- Can protect a whole area at once: a flood, a curfew, or a payment outage. In an outage rent still counts, but no limit can start.
- Can require a person to agree to every stop. The notice then counts from that yes.

**In the cloud** (`server/`, TypeScript)

- A rules engine in plain code decides. The vault seals only decisions made by that engine.
- Three steps, from mild to hard. **Block charging:** it keeps driving on the charge it has and will not charge. Nobody loses power at once, but the driver loses work when the battery is empty. **Speed cap.** **Pause**, only once parked. Each needs two signatures and full notice.
- Rentals can be limited after 2 days late. On a loan, a speed cap needs 30 days, and a pause needs 60 days and a week of the speed cap first.
- Fleet brake: at most a tenth of the fleet (or three batteries) can be limited in a day, and one button takes every planned limit back.
- A dispute or a promise to pay lifts the limit and blocks new ones. A warning that cannot be delivered lifts the limit too. A battery with no network hears this only when the driver's phone carries the message to it.
- A machine that is offline cannot be limited, because the guardian needs its fresh report.
- If power returns more than an hour after payment, or a limit was wrong, the driver is credited ₹250 for each started hour.
- The lender sees a driver's place to about 1 km. The exact place opens only during a removal alarm, and that is logged.
- Firmware goes to one battery, then four, then the rest. A failure stops it.

**For the driver** (`/driver`)

- Pay, listen, ask by voice, raise a dispute, in Hindi and English. Nine more languages are machine translated, and a translation that changes a number is thrown away.
- "परसों सात सौ रुपये दे दूँगा": Claude reads the date and amount and fills in a form. The driver confirms, and the rules decide.
- See, download and take back consent for each use of personal data.

**Phone app** (`/app`)

- Installs on a phone from the browser, in Hindi and English. One phone can hold several machines.
- Opens without a network. It shows what it last knew and says how old that is. It holds paid codes and sealed commands, and keeps appeals and visit notes until the network returns.
- The technician has a work list: machines with waiting messages, removed batteries, heat, broken sensors. A technician sees no debt and no exact place, and has no way to limit a machine.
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

**Any thing, any order** (`/things`)

- Doors, cars, tractors, robot arms, stoves, meters, chargers: each is one small file in `charters/` that lists its orders. Each order has one of five kinds. *Safe* always works at once. *Plain* needs one signature and stays inside limits. *Risky* needs a person who is there to say yes. *Takes away* needs the owner and the guardian, a signed reason, two days' notice and a machine at rest. *Never* means nobody.
- The rules run inside the machine, in `firmware/src/mohar_charter.c`. An AI assistant has a key of its own. It can ask, but it can never confirm and never take a machine away. So a tricked assistant is only a tricked asker.
- The C code refuses a file below the floor: a machine without a safe order, a notice under 48 hours, a user locked out of safety.
- The page asks the real code in your browser for every cell of its table. The native test sends 4,000 hostile orders. None is obeyed.
- **Connect your own AI assistant.** The page gives an address for the Model Context Protocol. The assistant reads the rules and sends orders with its own key. When an order is risky, the page asks you, and only you can say yes: the assistant never has that key. Whoever has the address can ask too, so it is for a demo and closes after an hour without use.
- **If the assistant is fooled anyway.** The question on your phone uses the machine's own words. The assistant's reason stands below it, marked as not checked, with invisible characters made visible. Fifty questions make one card, and after a No nobody is asked again for ten minutes. Text that looks like an Aadhaar number, a card number, a PAN or an API key is stopped at the exit, and only its kind is kept. A secret in words, in a code or split over several orders passes.
- Every page has a content policy, so text from an assistant or a stranger cannot load a picture or a script from another address and carry data out that way.
- What it does not do: it cannot stop a maker who writes bad code into the machine, bring back a cloud service that was shut down, or replace a stop button on the machine. We leave out medicine doses and cameras on purpose: for the first the answer is "never", and for the second the harm is being watched.

**What your Wi-Fi learns about you** (`/wifi`)

- Open a recording of your own phone or laptop (`.pcap` or `.pcapng`), or our made-up sample. The page lists every site name that could be read on the way: in lookups, at the start of encrypted connections, inside the first packet of HTTP/3, and in pages without encryption. It also shows the name your device announces.
- Choose who is looking (a stranger, another guest, the owner of the Wi-Fi, the provider) and what you turn on. In the sample, encrypted DNS alone hides none of the eight sites, because the name is sent a second time.
- The file stays in the browser. Only the device that made the recording is read. Packets of other devices are counted and left alone, and recordings made by listening to the air are refused.
- `web/netcheck.mjs` is one file for a Mac, Linux or Windows computer, without installation or administrator rights. It looks for a weak Wi-Fi, changed lookups, rewritten pages, opened encryption, and programs of yours that talk without encryption.
- What it does not do: it never says that a network is safe, it cannot recognise a fake Wi-Fi with certainty, and it does not test whether guests are kept apart, because that would mean touching other people's devices. It was run on a Mac. The Linux and Windows parts are written but have not been tried on such a computer.
- We checked the reader against first messages of a real Chrome, over TLS and HTTP/3. We have not yet tried a recording from a real phone.

**What your AI reads that you do not see** (`/letter`)

- Paste a message or drop a page. It shows what you see beside what an assistant may read, and marks invisible characters, comments, see-through, tiny or white text, turned reading order, links that lead elsewhere and pictures that report back. Nothing is uploaded, and nothing in the letter can run or load.
- Ordinary Hindi, Bengali, Malayalam, Kannada, Persian and emoji use invisible joiners too. Tests make sure they raise no alarm.
- **It does not find an order written in plain sight.** In [a study of real web pages](https://unit42.paloaltonetworks.com/ai-agent-prompt-injection/) from March 2026 that was the largest group, at 37.8%. So the page goes on: the assistant believes everything, and the exit check, the door's own code and a person still stand in the way.

**Complaints register** (`/register`)

- Appeals, repairs, stuck payments, thefts and papers still owed, in one list with an owner, a date and the result. The lender and the guardian open the same list with their own keys, and drivers see their own cases in the app.
- Nobody types into it. It is read from what happened, so a late answer stays late. It can be downloaded for an auditor.
- Two deadlines come from RBI and name the circular: five days for a stuck payment, 30 days for the papers after the last instalment. The other deadlines are our own.
- A new kind of case is one line in `server/src/cases.ts` and one line that reads it.

**Financing day** (`/finance`)

- No battery, no loan. The battery signs a fresh number, so a number on paper is not enough. A battery that this lender has financed already is refused. If the lender is in a shared register, a battery that another lender finances is refused too.
- The driver gets the terms on their own phone and tells the fitter a code from it. The desk never sees that code.
- A second person with their own link decides. The desk alone cannot approve. A list from a spreadsheet can be read in, line by line, with a reason for each refused line.
- In the demo one visitor plays everybody. The desk can also create the fitter's link, so the second person is the control that counts.

**Loan book** (`/loans`, `/api/v1/loans`)

- A lender brings the loans they have already: as a list from a spreadsheet, or from their own software. Good lines go in. Every other line comes back with all its reasons, and can be downloaded, repaired and sent again.
- A loan in the book gives no power over a machine. To connect one, the machine proves itself, the driver agrees, and a second person says yes. The machine then starts with a clean clock: days that were late before do not count against the driver.
- Sending a list again can only help the driver: the total, the instalment and the payments made cannot get worse, and a due date cannot move earlier. A column we do not know, such as a phone number, is not read and not kept.
- Payments the lender took elsewhere are reported with a reference. The same reference counts once.
- Late loans are grouped by days, as lenders report them: 1 to 30, 31 to 60, 61 to 90, and more than 90. Each group shows its loans, the overdue money, and everything still to pay on them. The list of a group can be downloaded and put next to the lender's own sheet. A group stops no machine, and it does not replace the lender's official classification.
- `npm test` works out the groups a second time from the list itself, with separate code, and compares every total. It also loads a list of 1,000 invented loans with 12 wrong lines, and checks the reason for each.

**Shared register** (`/shared`)

- Lenders invite each other. An invitation lets in one lender, once, within a day.
- If a battery proved itself to one lender, every other lender in the register is refused until that loan is paid. If two approve at the same moment, exactly one gets through.
- A loan that is only written in a loan book is weaker, because anybody can write down a number. Its lender gets a question. "Still open" refuses the second loan. "Not open", or two days without an answer, lets it go on.
- The other lender's name, the driver and the money stay private. Both lenders see which machines in their own book are financed twice.
- It cannot know who is right if a lender answers wrongly, and it only covers lenders who joined. It does not replace CERSAI, the official registry for secured loans in India.

**For other software** (`/developers`, `/api/v1`)

- Read machines, ask for a stop, take it back, follow events. A test key comes with every demo fleet, with no account.
- It goes through the same rules, guardian and machine as the console. A refusal lists every rule and why.
- The event feed is signed page by page. There are no webhooks, on purpose: the server never calls an address somebody typed in.

**For everyone else**

- `/battery`: is this machine genuine, and how was it used? The browser checks the signatures.
- `/verify`: check a lender's evidence file without uploading it. It finds changed entries, entries hidden as "about somebody else", and commands the machine obeyed that the lender did not show. The same check runs offline with `npm run verify -- file.json`.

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
| `firmware/esp32` | Arduino sketch and Wokwi circuit |
| `server/src` | Rules, vault, fleet, payments, voice, graph, API |
| `web` | Front page, Wi-Fi, letters, things, step-by-step story, working pages, and `checks.js`, the shared verifier |
| `web/note` | Source of the battery's page `/note`. `npm run build:web` bundles it into `web/note.js`, which is kept in the repository |
| `web/note/blender` | Python scripts that build the 3D models in Blender and export them to `web/models` |
| `scripts` | Attack run, benchmark, separate device, evidence check, conformance test |
| `examples` | A declared safety profile |

Postgres holds rooms, payments and the log. Without a server, an embedded Postgres is used. Neo4j groups refused commands into attack campaigns and traces removed batteries; without it, the same questions are answered in memory.

## Real and simulated

| Real | Simulated |
| --- | --- |
| Battery agent, seals, codes, log chain | Vehicles, pumps, meters, motion, cells and temperatures |
| Rules engine, vault, guardian checks, audit log, evidence check | Bluetooth radio (an HTTP endpoint anyone can reach) |
| Postgres, Neo4j, MQTT | UPI payment, unless Razorpay test keys are set. Live keys are refused |
| Sarvam and Gnani speech, Claude, when keys are set | Running the new firmware image. It is hashed, staged and rolled back, not executed |

The ESP32 sketch compiles (949,377 bytes of flash, 72%). The battery's C test suite also passes on an emulated ESP32 (QEMU) on every change to the firmware: 4,200 hostile commands and none accepted, 1,200 of 1,200 genuine ones accepted, and 2,000 random rides with no power cut while moving. See `.github/workflows/esp32.yml`. The emulator does not copy the chip's speed, so the signature-check time is still unknown. The sketch itself, with its Bluetooth, sensor and relay, has not run on a real board. Firmware updates are not wired up on the ESP32.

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
| Server tests, 24 December 2026 | 134 on GitHub Actions with real Postgres 17 and Neo4j 5. Without a Neo4j server, 133 pass and one is skipped |
| Conformance test | Our agent passes with all four built-in profiles and a declared one. Three faulty firmwares are caught |
| Sealing in the cloud, one process | about 660 commands a second while the computer was heavily loaded, and 2,600 in an earlier, quieter run |

These are software tests we wrote ourselves. They are not a certificate.

## Limits you should know

- All signing keys come from one master secret in this prototype, including the key meant to stay offline. The guardian has its own secret, but in the demo it runs in the same process. A real deployment needs a hardware module, a separate offline root key, and a guardian that the lender does not control. The best model we found is an independent dispute-resolution body that sets the rules and hears appeals, with a separate trustee holding the key. We have asked nobody, and no law gives anyone this job.
- A guardian and a lender who work together can limit a driver who is late. They still cannot skip the notice, take back paid time or cut a moving vehicle.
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

**Libraries on `/note`:** [three.js](https://threejs.org) and [Lenis](https://github.com/darkroomengineering/lenis) (MIT), [GSAP](https://gsap.com) (GSAP standard licence, free to use). The 3D models are our own.

**Open source used:** [Monocypher](https://monocypher.org) 4.0.2 (BSD-2-Clause or CC0, copied into `firmware/vendor`), Hono, `@hono/node-server`, MQTT.js, node-postgres, node-qrcode and Zod (MIT), PGlite, the Neo4j driver and the Anthropic SDK (Apache-2.0). The ESP32 sketch uses Arduino-ESP32 and PubSubClient. Tests use Aedes.

**Services used when configured:** Claude, Sarvam, Gnani, Neo4j, Razorpay test mode, and the public EMQX broker.

**Personal data:** all drivers and debts in the demo are invented.

## Licence

MIT, see [`LICENSE`](../LICENSE). Monocypher keeps its own licence.
