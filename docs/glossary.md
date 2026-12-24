# Glossary

| Word | What we mean |
| --- | --- |
| **Agent**, battery program | The C code inside the battery that checks every order: `firmware/src/mohar_agent.c`. It has nothing to do with AI |
| **AIS-156** | India's safety standard for batteries of small electric vehicles. Its fifth amendment adds tests for wireless links |
| **Carrier** | Whatever brings an order to the battery: MQTT, a phone, or a code that somebody types. None of them is trusted |
| **Code**, 9 digits | A paid day that the driver can type on a keypad, without any network |
| **Counter** | A number in each order that only goes up, so an old order cannot be used again |
| **Evidence file** | Everything recorded about one battery, with the signatures to check it at `/verify` |
| **Fleet brake** | At most a tenth of the fleet, or three batteries, can be limited in 24 hours |
| **Guardian** | Holds the second key. Must agree to every limit, hears appeals, and alone can only help a driver |
| **Limit** | One of three steps: block charging, speed cap, pause |
| **Maker** | A company that builds batteries or vehicles |
| **Notice** | At least 48 hours between a decision and a limit, enforced by the battery |
| **Ordinary battery** | A battery without Mohar, which obeys anybody in range. The demo fleet has some, to compare |
| **Passport** | What a battery says about itself to a buyer, signed with its own key |
| **Pause**, stop | Power off, only once parked, in the daytime, and after the notice |
| **Permit** | What an owner's phone signed: which company, for what, for how long, up to how many rupees |
| **Profile** | A maker's declaration of when a battery is in use and when it may be stopped |
| **Registry** | Checks companies and signs their names. Played by a button in the demo |
| **Removal alarm** | Raised by the battery when it is pulled out of its vehicle. It cuts its own power 30 minutes later, once parked, without a seal or notice, until the service desk or the guardian clears it |
| **Room** | One private demo fleet, in the code and in the API |
| **Seal** | An Ed25519 signature on an order for one battery |
| **UPI** | India's instant payment system. Simulated here |
| **Vault** | The part of the server that holds the lender's keys and makes seals |
