// Everything the driver hears. Fixed sentences filled with facts, so no model can invent an amount or a date.
import { WAITS, type Kind } from "./agent.ts";
import { DAY, daysOverdue, FOREVER, type Loan, type PackFacts } from "./policy.ts";
export type Lang = "hi" | "en";
const rs = (paise: number) => String(Math.round(paise / 100));
export const due = (loan: Loan, creditUntil: number, now: number) =>
  Math.min(loan.principal - loan.paid, Math.max(1, daysOverdue(creditUntil, now)) * loan.dailyRent);

type Say = { thing: string; stop: string; cap: string; when: string; busy: string; off: string; back: string; on: string; yours: string; capped: string; fee: string };
const SAY: Record<Lang, Record<Kind, Say>> = {
  hi: {
    battery: { thing: "बैटरी", stop: "आपकी बैटरी रोक दी जाएगी", cap: "आपकी गाड़ी की रफ़्तार कम कर दी जाएगी", when: "सिर्फ़ गाड़ी खड़ी होने पर", busy: "गाड़ी इस्तेमाल में है", off: "बैटरी बंद है", back: "यह चालू हो जाएगी", on: "बैटरी चालू है।", yours: "बैटरी चालू है और पूरी तरह आपकी है।", capped: "रफ़्तार अभी सीमित है।", fee: "किराया" },
    pump: { thing: "पंप", stop: "आपका पंप रोक दिया जाएगा", cap: "पानी का बहाव कम कर दिया जाएगा", when: "सिर्फ़ सिंचाई की बारी पूरी होने पर", busy: "सिंचाई चल रही है", off: "पंप बंद है", back: "यह चालू हो जाएगा", on: "पंप चालू है।", yours: "पंप चालू है और पूरी तरह आपका है।", capped: "पानी का बहाव अभी सीमित है।", fee: "किराया" },
    meter: { thing: "मीटर", stop: "आपकी बिजली रोक दी जाएगी", cap: "बिजली का लोड सीमित कर दिया जाएगा", when: "सिर्फ़ सुबह 10 से दोपहर 2 बजे के बीच, रविवार को नहीं", busy: "अभी रोकने का समय नहीं है", off: "बिजली बंद है", back: "यह चालू हो जाएगी", on: "बिजली चालू है।", yours: "बिजली चालू है।", capped: "बिजली का लोड अभी सीमित है।", fee: "रिचार्ज" },
    care: { thing: "एम्बुलेंस", stop: "एम्बुलेंस कभी नहीं रोकी जाएगी", cap: "एम्बुलेंस कभी नहीं रोकी जाएगी", when: "कभी नहीं", busy: "एम्बुलेंस काम पर है", off: "एम्बुलेंस बंद है", back: "यह चालू हो जाएगी", on: "एम्बुलेंस चालू है। इसे दूर से कोई नहीं रोक सकता।", yours: "एम्बुलेंस चालू है और पूरी तरह आपकी है।", capped: "", fee: "किराया" },
    custom: { thing: "बैटरी", stop: "आपकी बैटरी रोक दी जाएगी", cap: "आपकी बैटरी धीमी कर दी जाएगी", when: "सिर्फ़ बैटरी इस्तेमाल में न होने पर", busy: "बैटरी इस्तेमाल में है", off: "बैटरी बंद है", back: "यह चालू हो जाएगी", on: "बैटरी चालू है।", yours: "बैटरी चालू है और पूरी तरह आपकी है।", capped: "बैटरी अभी धीमी है।", fee: "किराया" },
  },
  en: {
    battery: { thing: "battery", stop: "your battery will be paused", cap: "your speed will be capped", when: "only while your vehicle is standing still", busy: "the vehicle is in use", off: "The battery is off", back: "It turns on", on: "The battery is on.", yours: "The battery is on and fully yours.", capped: "Your speed is capped for now.", fee: "rent" },
    pump: { thing: "pump", stop: "your pump will be paused", cap: "the water flow will be reduced", when: "only after your watering turn is over", busy: "a watering turn is running", off: "The pump is off", back: "It turns on", on: "The pump is on.", yours: "The pump is on and fully yours.", capped: "The water flow is reduced for now.", fee: "rent" },
    meter: { thing: "meter", stop: "your electricity will be paused", cap: "your electricity load will be limited", when: "only between 10 in the morning and 2 in the afternoon, never on a Sunday", busy: "it is not an allowed hour", off: "The electricity is off", back: "It turns on", on: "The electricity is on.", yours: "The electricity is on.", capped: "The electricity load is limited for now.", fee: "recharge" },
    care: { thing: "ambulance", stop: "this ambulance is never stopped", cap: "this ambulance is never stopped", when: "never", busy: "it is on duty", off: "The ambulance is off", back: "It turns on", on: "The ambulance is on. Nobody can stop it from far away.", yours: "The ambulance is on and fully yours.", capped: "", fee: "rent" },
    custom: { thing: "machine", stop: "your battery will be paused", cap: "your battery will run at reduced power", when: "only while it is not in use", busy: "it is in use", off: "The battery is off", back: "It turns on", on: "The battery is on.", yours: "The battery is on and fully yours.", capped: "The battery runs at reduced power for now.", fee: "rent" },
  },
};

export function warning(lang: Lang, o: { name: string; hours: number; what: "pause" | "limp" | "charge" | "credit"; due: number; daily: number; kind?: Kind }) {
  const w = SAY[lang][o.kind ?? "battery"], act = o.what === "pause" ? w.stop : w.cap;
  // Charging can be refused at any moment, because it stops nobody on the road.
  if (o.what === "charge") return lang === "hi"
    ? `नमस्ते ${o.name} जी। मोहर से सूचना। लगभग ${o.hours} घंटे बाद बैटरी चार्ज नहीं होगी। गाड़ी चलती रहेगी जब तक बैटरी में चार्ज है। बकाया ${rs(o.due)} रुपये है। एक दिन का ${w.fee} ${rs(o.daily)} रुपये देने पर यह रुक जाएगा। सहमत न हों तो ऐप में अपील करें।`
    : `Hello ${o.name}. A notice from Mohar. In about ${o.hours} hours your battery will stop charging. It keeps running on the charge it has. You owe ${rs(o.due)} rupees. Paying one day's ${w.fee} of ${rs(o.daily)} rupees prevents this. If you disagree, appeal in the app.`;
  return lang === "hi"
    ? `नमस्ते ${o.name} जी। मोहर से सूचना। लगभग ${o.hours} घंटे बाद, और ${w.when}, ${act}। बकाया ${rs(o.due)} रुपये है। एक दिन का ${w.fee} ${rs(o.daily)} रुपये देने पर यह रुक जाएगा। सहमत न हों तो ऐप में शिकायत दर्ज करें।`
    : `Hello ${o.name}. A notice from Mohar. In about ${o.hours} hours, and ${w.when}, ${act}. You owe ${rs(o.due)} rupees. Paying one day's ${w.fee} of ${rs(o.daily)} rupees stops this. If you disagree, raise a dispute in the app.`;
}

export const heat = (lang: Lang, name: string) =>
  lang === "hi"
    ? `${name} जी, बैटरी बहुत गरम हो रही है। सुरक्षित जगह पर गाड़ी रोकें, उतरकर दूर रहें और चार्ज न करें। धुआँ दिखे तो 112 पर फ़ोन करें।`
    : `${name}, your battery is getting too hot. Stop at a safe place, step away, and do not charge it. If you see smoke, call 112.`;

const clock = (lang: Lang, t: number) => new Date(t * 1000).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", hour: "numeric", numberingSystem: "latn" });
/** The driver knows a day before who comes, and what that person must be able to say. */
export const visiting = (lang: Lang, o: { agent: string; name: string; code: string; from: number; until: number }) => lang === "hi"
  ? `${clock(lang, o.from)} से ${clock(lang, o.until)} के बीच हमारे एजेंट ${o.agent} आ सकते हैं। उनसे कोड पूछें। सही कोड ${o.code} है। कोड न बता पाएँ तो पैसे न दें। हर भुगतान की रसीद तुरंत आपके फ़ोन पर आएगी।`
  : `Our agent ${o.agent} may visit between ${clock(lang, o.from)} and ${clock(lang, o.until)}. Ask for the code. The right code is ${o.code}. If the person does not know it, pay nothing. A receipt for every payment reaches your phone at once.`;
export const cashTaken = (lang: Lang, o: { amount: number; no: string; agent: string; days: number }) => lang === "hi"
  ? `एजेंट ${o.agent} ने आपसे ${rs(o.amount)} रुपये नकद लिए। रसीद ${o.no}। ${o.days} दिन जुड़ गए। रक़म गलत हो तो ऐप में अपील करें।`
  : `Agent ${o.agent} took ${rs(o.amount)} rupees in cash from you. Receipt ${o.no}. ${o.days} day(s) were added. If the amount is wrong, appeal in the app.`;

/** Money left the user's bank and we do not see it yet. */
export const claimed = (lang: Lang, o: { amount: number; ref: string; until: number; protects: boolean }) => lang === "hi"
  ? `${rs(o.amount)} रुपये बैंक में खोजे जा रहे हैं, नंबर ${o.ref}। ${o.protects ? `${clock(lang, o.until)} तक कोई रोक नहीं लगेगी। दोबारा पैसे न दें।` : "पिछला नंबर बैंक में नहीं मिला था या यह महीने में तीसरी बार है, इसलिए रोक लग सकती है। ज़रूरत हो तो अपील करें।"}`
  : `We are looking for ${rs(o.amount)} rupees at the bank, reference ${o.ref}. ${o.protects ? `No limit can start before ${clock(lang, o.until)}. Do not pay twice.` : "An earlier reference was never found, or this is the third in a month, so a limit can still start. Appeal if you need to."}`;
export const bankSaid = (lang: Lang, o: { amount: number; ref: string; state: string }) => lang === "hi"
  ? `${rs(o.amount)} रुपये, नंबर ${o.ref}: ${o.state === "arrived" ? "पैसे मिल गए और जोड़ दिए गए।" : o.state === "returned" ? "बैंक ने पैसे आपके खाते में लौटा दिए। अपना खाता देखें और फिर से भुगतान करें।" : "बैंक ने पाँच दिन में जवाब नहीं दिया। अपने बैंक में शिकायत करें। पैसे बाद में मिले तो भी जुड़ेंगे।"}`
  : `${rs(o.amount)} rupees, reference ${o.ref}: ${o.state === "arrived" ? "the money arrived and was counted." : o.state === "returned" ? "the bank sent the money back to your account. Check it, then pay again." : "the bank did not answer in five days. Complain to your bank. If the money comes later, it still counts."}`;

export const promised = (lang: Lang, o: { amount: number; until: number }) => {
  const day = new Date(o.until * 1000).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", numberingSystem: "latn" });
  return lang === "hi" ? `आपने ${day} तक ${rs(o.amount)} रुपये देने का वादा किया है। तब तक कोई नई रोक नहीं लगेगी।` : `You promised to pay ${rs(o.amount)} rupees by ${day}. No new limit will be set before then.`;
};

/** The itemised notice a driver sees before agreeing. The hash of this text is stored with the consent. */
export const NOTICE_VERSION = "2026-12-23.2";
export const dataNotice = (lang: Lang) => lang === "hi" ? [
  { item: "limits", what: "दूर से सीमित करना", why: "किराया या किस्त बाकी रहने पर। हमेशा 48 घंटे पहले सूचना, और सिर्फ़ जब बैटरी इस्तेमाल में न हो। कंपनी के अलावा एक स्वतंत्र रक्षक की मंज़ूरी भी ज़रूरी है।", kept: "समझौता चलने तक", choice: true },
  { item: "location", what: "मोटा इलाक़ा (लगभग 1 किमी)", why: "चोरी होने पर ढूँढने के लिए। सही जगह सिर्फ़ निकालने का अलार्म बजने पर दिखती है।", kept: "सिर्फ़ मौजूदा जगह, पुराना रास्ता नहीं रखा जाता", choice: true },
  { item: "voice", what: "आपकी आवाज़", why: "सवाल समझने के लिए Sarvam को भेजी जाती है।", kept: "मोहर रिकॉर्डिंग नहीं रखता", choice: true },
  { item: "account", what: "नाम, भुगतान, सूचनाएँ, बैटरी की घटनाएँ", why: "हिसाब और विवाद सुलझाने के लिए।", kept: "समझौते के बाद 1 साल। बोलकर सुनाने के लिए सूचना Sarvam या Gnani को जाती है", choice: false },
] : [
  { item: "limits", what: "Limiting it remotely", why: "When rent or an instalment is unpaid. Always 48 hours' warning, and only while it is not in use. An independent guardian has to agree as well as the company.", kept: "While the agreement runs", choice: true },
  { item: "location", what: "Rough area, about 1 km", why: "To find it if it is stolen. The exact place shows only after a removal alarm.", kept: "Current place only, no route history", choice: true },
  { item: "voice", what: "Your voice", why: "Sent to Sarvam to understand your question.", kept: "Mohar keeps no recording", choice: true },
  { item: "account", what: "Name, payments, notices, battery events", why: "For the accounts and to settle disputes.", kept: "1 year after the agreement ends. To be read aloud, a notice goes to Sarvam or Gnani", choice: false },
];

/** Being paid is not the same as the battery knowing it. The driver must hear which step is left. */
export function receipt(lang: Lang, o: { amount: number; days: number; released: boolean; left: "none" | "phone" | "code"; kind?: Kind }) {
  const t = SAY[lang][o.kind ?? "battery"].thing;
  return lang === "hi"
    ? `${rs(o.amount)} रुपये मिल गए। ${o.left === "code" ? `अब नीचे दिया कोड ${t} पर डालें।` : o.left === "phone" ? `${t} में नेटवर्क नहीं है। ${t} के पास जाएँ और नीचे ब्लूटूथ से भेजें बटन दबाएँ।` : o.released ? "पूरा भुगतान हो गया। अब कंपनी इसे दूर से कभी नहीं रोक सकती।" : `${t} में ${o.days} दिन जुड़ गए हैं।`} धन्यवाद।`
    : `We received ${rs(o.amount)} rupees. ${o.left === "code" ? `Now type the code below on the ${t}.` : o.left === "phone" ? `The ${t} has no network. Go near it and press Send over Bluetooth below.` : o.released ? `Everything is paid. The company can never limit this ${t} again.` : `${o.days} day(s) were added to your ${t}.`} Thank you.`;
}

export function status(lang: Lang, o: { facts: PackFacts & { on: boolean; limited: boolean; noCharge?: boolean; chargeAt?: number; stopAt: number; capAt: number; emergencyUntil: number; emergencyNext: number; protectedUntil: number; waits: number }; loan: Loan; now: number; waiting?: boolean; kind?: Kind }) {
  const { facts: f, loan, now } = o, hi = lang === "hi", kind = o.kind ?? "battery", w = SAY[lang][kind], owed = rs(due(loan, f.creditUntil, now)), daily = rs(loan.dailyRent), t = w.thing;
  const left = (at: number) => { const h = Math.max(1, Math.round((at - now) / 3600)); return h < 48 ? (hi ? `${h} घंटे` : `${h} hours`) : (hi ? `${Math.round(h / 24)} दिन` : `${Math.round(h / 24)} days`); };
  const s: string[] = [], late = f.creditUntil <= now, fee = w.fee[0]!.toUpperCase() + w.fee.slice(1);
  if (f.tamperedAt) s.push(hi ? `${t} के अपनी जगह से हटने का अलार्म आया है। सर्विस डेस्क से जाँच करवाएँ।` : `The ${t} raised an alarm that it was removed from ${kind === "battery" ? "the vehicle" : "its place"}. Ask the service desk to inspect it.`);
  if (o.waiting) s.push(hi ? `आपका भुगतान मिल गया है, पर ${t} में नेटवर्क नहीं है। ${t} के पास जाएँ और ब्लूटूथ से भेजें बटन दबाएँ।${f.on ? "" : ` फिर ${w.back}।`}` : `Your payment is received, but the ${t} has no network. Go near it and press Send over Bluetooth.${f.on ? "" : ` The ${t} then turns on.`}`);
  else if (!f.on && !f.tamperedAt) s.push(hi ? `${w.off} क्योंकि ${w.fee} बाकी है। ${daily} रुपये देते ही ${w.back}।` : `${w.off} because ${w.fee} is due. ${w.back} as soon as you pay ${daily} rupees.`);
  else if (f.on && f.released) s.push(w.yours);
  else if (f.on) s.push(w.on);
  if (f.limited) s.push(w.capped);
  if (f.noCharge) s.push(hi ? "चार्जिंग बंद है। गाड़ी बचे हुए चार्ज पर चलती रहेगी। भुगतान करते ही चार्जिंग चालू हो जाएगी।" : "Charging is blocked. It keeps running on the charge it has. Charging returns as soon as you pay.");
  else if (f.chargeAt && f.chargeAt > now) s.push(hi ? `${left(f.chargeAt)} बाद चार्जिंग बंद हो जाएगी, पर गाड़ी चलती रहेगी।` : `In ${left(f.chargeAt)} charging will be blocked, but it keeps running.`);
  if (!f.released && f.on && !f.tamperedAt && !o.waiting) {
    if (!late) s.push(hi ? `${w.fee} ${left(f.creditUntil)} तक भरा हुआ है।` : `${fee} is paid for the next ${left(f.creditUntil)}.`);
    else {
      s.push(hi ? `${owed} रुपये बाकी हैं।` : `You owe ${owed} rupees.`);
      if (f.protectedUntil > now) s.push(hi ? "अभी स्वतंत्र रक्षक आपकी रक्षा कर रहा है। कोई रोक नहीं लग सकती।" : "The independent guardian protects you right now. No limit can start.");
      else if (f.stopAt > now) s.push(hi ? `${left(f.stopAt)} बाद, ${w.when}, ${w.stop}।` : `In ${left(f.stopAt)}, and ${w.when}, ${w.stop}.`);
      else if (f.stopAt) s.push(hi ? `रोक का समय हो गया है, पर ${WAITS[f.waits] === WAITS[2] ? w.busy : "अभी इसकी इजाज़त नहीं है"}, इसलिए यह चालू रहेगा।` : `A pause is due, but it stays on: ${WAITS[f.waits] === WAITS[2] ? w.busy : WAITS[f.waits] || "it checks first"}.`);
      else if (f.capAt > now) s.push(hi ? `${left(f.capAt)} तक कुछ न देने पर ${w.cap}। बिना 48 घंटे की सूचना के यह कभी बंद नहीं होगा।` : `If nothing is paid for ${left(f.capAt)}, ${w.cap}. It never goes off without 48 hours' notice.`);
    }
  }
  if (kind !== "care" && (!f.on || (f.stopAt && f.stopAt - now < 2 * DAY)) && now >= f.emergencyNext) s.push(hi ? "ज़रूरत हो तो एक बार चार घंटे का आपातकालीन अनलॉक मुफ़्त है।" : "In an emergency you can unlock four free hours.");
  return s.join(" ");
}
/** Text messages: short, because each part costs money and small screens show four lines. */
const day = (lang: Lang, t: number) => new Date(t * 1000).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", numberingSystem: "latn" });
export const SMS = {
  balance: (l: Lang, o: { on: boolean; owed: number; until: number; limitAt: number; released: boolean }) => o.released ? (l === "hi" ? "पूरा भुगतान हो गया। बैटरी आपकी है।" : "All paid. The battery is yours.")
    : (l === "hi" ? `${o.on ? "चालू" : "बंद"}। ${o.owed ? `बाकी ${rs(o.owed)} रु.` : `${day(l, o.until)} तक भरा है।`}${o.limitAt ? ` रोक ${day(l, o.limitAt)}.` : ""}` : `${o.on ? "On" : "Off"}. ${o.owed ? `Due Rs ${rs(o.owed)}.` : `Paid until ${day(l, o.until)}.`}${o.limitAt ? ` Limit ${day(l, o.limitAt)}.` : ""}`),
  codes: (l: Lang, c: string[]) => (c.length ? `${l === "hi" ? "कोड" : "Code"} ${c.map((x) => x.replace(/(...)(...)(...)/, "$1 $2 $3")).join(", ")}` : l === "hi" ? "कोई कोड नहीं। PAY 1 भेजें।" : "No code. Send PAY 1."),
  paid: (l: Lang, o: { rupees: number; days: number }) => (l === "hi" ? `${o.rupees} रु मिले। ${o.days} दिन जुड़े।` : `Rs ${o.rupees} received. ${o.days} day(s) added.`),
  who: (l: Lang, v: { agent: string; code: string; from: number } | null) => (v ? (l === "hi" ? `एजेंट ${v.agent}, ${day(l, v.from)} से। सही कोड ${v.code}. गलत कोड: पैसे न दें।` : `Agent ${v.agent}, from ${day(l, v.from)}. Right code ${v.code}. Wrong code: pay nothing.`) : l === "hi" ? "कोई एजेंट नहीं आ रहा। किसी को पैसे न दें।" : "No agent is coming. Pay nobody at the door."),
  asked: (l: Lang) => (l === "hi" ? "रक्षक को भेज दिया। फ़ैसले तक कोई नहीं रोकेगा।" : "Sent to the guardian. Nobody can stop it until they decide."),
  noted: (l: Lang) => (l === "hi" ? "रक्षक को भेज दिया। पिछली अपील नामंज़ूर थी, रोक लग सकती है।" : "Sent to the guardian. You lost one lately, so a limit can still start."),
  sentHow: (l: Lang) => (l === "hi" ? "ऐसे लिखें: SENT, बैंक का 12 अंक का नंबर, रुपये।" : "Write SENT, the bank's 12-digit reference, then the rupees."),
  stolen: (l: Lang, no: string) => (l === "hi" ? `चोरी दर्ज, नंबर ${no}। 112 पर भी बताएँ। मिले तो हमें बताएँ।` : `Theft noted, case ${no}. Call 112 too. Tell us when it is back.`),
  later: (l: Lang, ok: boolean) => (ok ? (l === "hi" ? "ठीक है। उस दिन तक नई रोक नहीं।" : "Agreed. No new limit before that day.") : l === "hi" ? "यह तारीख़ नहीं चलेगी। ऐसे लिखें: LATER 25 700" : "That date does not work. Write: LATER 25 700"),
  unlock: (l: Lang, ok: boolean) => (ok ? (l === "hi" ? "4 घंटे के लिए चालू।" : "On for 4 hours.") : l === "hi" ? "इस महीने इस्तेमाल हो चुका।" : "Already used this month."),
  cannotPay: (l: Lang, why: string) => (l === "hi" ? `भुगतान नहीं हुआ। ${why}` : `Not paid. ${why}`),
  help: (l: Lang) => (l === "hi" ? "BAL बाकी, PAY 1 भरो, CODE कोड, WHO कौन, WRONG गलत, SENT पैसे कटे, चोरी, BROKEN खराब, ILL 3 बीमार, LATER 25 700, UNLOCK" : "BAL, PAY 1, CODE, WHO, WRONG, SENT, STOLEN, BROKEN, ILL 3, LATER 25 700, UNLOCK"),
};
export const medical = (lang: Lang, until: number) => {
  const d = until === FOREVER ? "" : new Date(until * 1000).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", numberingSystem: "latn" });
  return lang === "hi" ? `दर्ज हो गया। ${d} तक कोई इसे दूर से नहीं रोक सकता। तब तक डॉक्टर की पर्ची सेवा केंद्र को दिखाएँ।` : `Noted. Nobody can stop this remotely before ${d}. Show a doctor's note to the service desk by then.`;
};
