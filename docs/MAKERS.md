# Putting the agent into your machine

For makers of batteries, battery controllers, pumps, cold stores and other machines that are sold on credit.

## First, what the agent must never do

Safety comes before permission. A cell protection circuit, a fire cut-off, an over-temperature switch and an emergency stop button act by themselves, at once. **Do not route them through the agent.** The agent answers one question only: may this machine be limited for an unpaid bill, right now?

Wire the agent's relay in series with your safety circuit, so that either can switch off and neither can switch the other back on.

## What you need

| Part | Requirement |
| --- | --- |
| Memory | About 1 KB of RAM for the state, and the same in flash. Code size depends on your compiler |
| Clock | Seconds since 1970. It must survive a power cut |
| Random numbers | 32 good random bytes, once, in the factory |
| Sensors | Something that shows when the machine is in use: speed, flow, weight or current |
| Radio | Any. The agent does not trust it |

The code is C99, with no memory allocation and no operating system calls. Copy `firmware/src/mohar_agent.c`, `firmware/src/mohar_agent.h` and the four Monocypher files from `firmware/vendor/monocypher`.

## Four steps

1. **Declare your machine** in the [studio](https://mohar.pallabdas.me/studio). It tells you at once if a rule is too harsh, and gives you a profile file.
2. **Copy [`examples/minimal_host.c`](../examples/minimal_host.c)** and replace the five functions marked HARDWARE. That file is compiled and run in our tests.
3. **Test your firmware** on your own computer: `npm run conform -- profile.json -- ./my-firmware`. Your program answers three questions in JSON lines. [`scripts/firmware-example.mjs`](../scripts/firmware-example.mjs) shows how.
4. **Save the report** and keep it with the firmware version you tested.

## Rules that are easy to break

- **Read the sensors at least every ten seconds.** A longer silence counts as "in use", so the machine will not stop.
- **Say so when a sensor fails.** Pass `sensors_ok = 0`. The machine then counts as in use.
- **Save the state after every logged event.** `log_seq` changes when something happened. If the state is lost, the machine forgets that it was paid.
- **Never wipe the state because you cannot read it.** After an update with another layout, keep the power on and ask for service.
- **Make the device key on the machine.** Pass random bytes to `mohar_init` once and forget them. Only the public half leaves the machine.
- **Pass messages on unread.** Do not add a second way to switch the relay, not even for testing. The old Bluetooth switch-off command was exactly that.

## What a pass does not show

The conformance test runs in simulated time and treats your firmware as a closed box. It does not test your radio's pairing, your wiring, or whether your sensor tells the truth. It is not a certificate, and it does not make a remote stop legal. It is not the AIS-156 wireless test either.

## India's wireless battery test

AIS-156 Amendment 5 (18 August 2026, clause 6.12) describes seven tests for any wireless link to a battery controller. The text gives no start date, so ask your test agency. The page [`/ais156`](https://mohar.pallabdas.me/ais156) shows what the agent can demonstrate for each test, what you still have to show, and drafts the declaration of commands that the maker must hand over.

`firmware/src/mohar_login.c` closes live data to a phone that has not logged in, and encrypts the answer. Use it for every value your radio can read. It has not run over a real Bluetooth link yet, and no outside expert has reviewed the exchange. The agent does not test your radio.

## What is missing today

- The agent has passed its tests on an emulated ESP32. It has not run on a real board yet, so we cannot tell you how long a signature check takes.
- Keys for a real fleet need a hardware key store, which this prototype does not have.
- The guardian must be an organisation that the lender does not pay. We have not found one yet.
