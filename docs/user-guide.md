# User guide

Every page of [mohar.pallabdas.me](https://mohar.pallabdas.me/), and who it is for. On your own computer the same pages are at `http://localhost:8787`. Nothing needs an account. All people, companies and debts are invented.

## Start here

| Page | What you do there | Time |
| --- | --- | --- |
| [`/`](https://mohar.pallabdas.me/) | Scroll through one long note that looks like a banknote: a false code on a charger, a stranger, a late payment, a thief | 3 minutes |
| [`/ev`](https://mohar.pallabdas.me/ev) | Play the dishonest person in five moments: charging, driving, paying, parking, buying used | 3 minutes |
| [`/three`](https://mohar.pallabdas.me/three) | Attack a battery, pay it, and check the record | 3 minutes |
| [`/apps`](https://mohar.pallabdas.me/apps) | Open every app on one shared demo fleet, here or on your phone with a code | As you like |
| [`/business`](https://mohar.pallabdas.me/business) | Follow one loan from the battery maker to the last payment, with every working page | As you like |

The working pages below open with a link that carries a key after the `#`. Open them from `/apps` or `/business`, which make a demo fleet for you. Opened without a key, most of them send you back.

## Apps for people around the EV

| App | For whom | What it does |
| --- | --- | --- |
| Owner's app, `/my` | Somebody who owns an EV | Decides which company may use it, for what and how long. Shows every use, ends a permit, hands the EV over. English and Hindi |
| Driver's app, `/app` | A driver who pays off the battery | Pays without a network, objects, reports a theft. Holds several batteries, and opens without a network |
| Driver's page, `/driver` | The same driver | The most important things on one Hindi page, with a voice |
| Hired driver's app, `/app` | Somebody who drives another person's vehicle | Says if it is safe to drive, never what the owner owes |
| Technician's app, `/app` | Repair and field work | Faults, alarms and waiting messages, without the debt |
| Cash agent's app, `/app` | Who collects cash | Announces a visit, gives a receipt that nobody can change |
| Simple phone, `/sms` | A driver without a smartphone | One word by text message. The page plays the phone, and no gateway is connected |
| Battery passport, `/battery` | Buyers of a used EV | Copied, stolen, or still on a loan |

One [Android app](https://github.com/PDGamerSG/mohar/releases/latest) holds the apps for owners, drivers, hired drivers, technicians and cash agents. The code that somebody was given says who they are. The Android file is a test build from GitHub, not from the Play Store, so Android asks you to allow it. It needs Android 9 or newer.

## Pages for people at a desk

| Page | For whom | What it does |
| --- | --- | --- |
| Lender console, `/console` | Lenders | The fleet on a map, limits, attacks, records, firmware and keys |
| Staff accounts, `/staff` | Lenders | Each person signs in on their own device, and the log names who did what |
| Financing day, `/finance` | Lenders | The battery proves itself, the driver agrees, a second person decides |
| Loan book, `/loans` | Lenders | Loads loans from a spreadsheet, and gives back each wrong line with its reasons |
| Shared register, `/shared` | Lenders | Shows that another lender already finances a battery, and nothing else |
| Guardian's desk, `/guardian` | The guardian | Second signatures, appeals, days that do not count, protected areas |
| Complaints register, `/register` | Lender and guardian | Everything a driver waits for, who has to act, and what is late |
| Company desk, `/company` | Charging companies, garages, insurers, lenders, makers | Joins, asks an owner for a permit, and uses it |
| Battery studio, `/studio` | Battery makers | Declares when a battery may be stopped, and tests firmware against it |
| Wireless battery test, `/ais156` | Battery makers | What we can show for India's AIS-156 rules, and what is missing |
| Rule simulator, `/rules` | Whoever writes the rules | Shows whom a stop rule would hit before anyone uses it |
| API, `/developers` | Developers | Try each call with a test key |

## Pages for checking

| Page | What it does |
| --- | --- |
| `/verify` | Checks a lender's evidence file in your browser. The file is not uploaded |
| `/paper` | Checks a receipt, a certificate or a theft paper |
| `/attack` | Tries to switch off a battery of your own demo fleet, from any phone |

## Four things to try

### Let a company into your EV

1. Open `/company` on a computer and scan the first code with a phone. The phone becomes the owner's key.
2. Let a company join and ask for a permit. The phone shows what it needs, what is optional, for how long and up to how many rupees.
3. Compare the four digits on both screens, and say yes.
4. Use the permit from the company's side, then end it on the phone. The next use is refused.

A company that the registry has not checked shows red, and the phone offers no yes.

### Ask for a stop, then pay

1. Open the lender console from `/business`. Press **Request pause** for Ramesh, who is two days late.
2. Press **Skip 1 day** three times. Ramesh is still driving, so the power stays on. Press **Park**, then **Skip 3 h** until the simulated clock is between 10 am and 5 pm. The power goes off after two minutes parked in those hours.
3. Open the driver page and pay. The power returns.

### Play a thief with every key

In the console press **Drill: a thief has every lender key**. Nothing stops, and the page shows what the thief could still plan.

### Catch a changed record

1. Download the evidence file in the console and open it at `/verify`.
2. Change one warning's date, or hide one entry, and check it again. The page says which check failed.

[DETAILS.md](DETAILS.md#take-over-the-fleet-yourself) has a longer tour of the console.
