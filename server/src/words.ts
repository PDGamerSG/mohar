// Everything the driver hears. Fixed sentences filled with facts, so no model can invent an amount or a date.
import { DAY, daysOverdue, type Loan, type PackFacts } from "./policy.ts";
export type Lang = "hi" | "en";
const rs = (paise: number) => String(Math.round(paise / 100));
export const due = (loan: Loan, creditUntil: number, now: number) =>
  Math.min(loan.principal - loan.paid, Math.max(1, daysOverdue(creditUntil, now)) * loan.dailyRent);

export function warning(lang: Lang, o: { name: string; hours: number; what: "pause" | "limp" | "credit"; due: number; daily: number }) {
  if (lang === "hi") {
    const act = o.what === "limp" ? "आपकी गाड़ी की रफ़्तार कम कर दी जाएगी" : "आपकी बैटरी रोक दी जाएगी";
    return `नमस्ते ${o.name} जी। मोहर से सूचना। लगभग ${o.hours} घंटे बाद, और सिर्फ़ गाड़ी खड़ी होने पर, ${act}। बकाया ${rs(o.due)} रुपये है। एक दिन का किराया ${rs(o.daily)} रुपये देने पर यह रुक जाएगा। सहमत न हों तो ऐप में शिकायत दर्ज करें।`;
  }
  const act = o.what === "limp" ? "your speed will be capped" : "your battery will be paused";
  return `Hello ${o.name}. A notice from Mohar. In about ${o.hours} hours, and only while your vehicle is standing still, ${act}. You owe ${rs(o.due)} rupees. Paying one day's rent of ${rs(o.daily)} rupees stops this. If you disagree, raise a dispute in the app.`;
}

export const heat = (lang: Lang, name: string) =>
  lang === "hi"
    ? `${name} जी, बैटरी बहुत गरम हो रही है। सुरक्षित जगह पर गाड़ी रोकें, उतरकर दूर रहें और चार्ज न करें। धुआँ दिखे तो 112 पर फ़ोन करें।`
    : `${name}, your battery is getting too hot. Stop at a safe place, step away, and do not charge it. If you see smoke, call 112.`;

export const promised = (lang: Lang, o: { amount: number; until: number }) => {
  const day = new Date(o.until * 1000).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", numberingSystem: "latn" });
  return lang === "hi" ? `आपने ${day} तक ${rs(o.amount)} रुपये देने का वादा किया है। तब तक कोई नई रोक नहीं लगेगी।` : `You promised to pay ${rs(o.amount)} rupees by ${day}. No new limit will be set before then.`;
};

/** The itemised notice a driver sees before agreeing. The hash of this text is stored with the consent. */
export const NOTICE_VERSION = "2026-12-23";
export const dataNotice = (lang: Lang) => lang === "hi" ? [
  { item: "limits", what: "बैटरी को दूर से सीमित करना", why: "किराया या किस्त बाकी रहने पर। हमेशा 48 घंटे पहले सूचना, और सिर्फ़ खड़ी गाड़ी में।", kept: "समझौता चलने तक", choice: true },
  { item: "location", what: "मोटा इलाक़ा (लगभग 1 किमी)", why: "बैटरी चोरी होने पर ढूँढने के लिए। सही जगह सिर्फ़ बैटरी निकालने का अलार्म बजने पर दिखती है।", kept: "सिर्फ़ मौजूदा जगह, पुराना रास्ता नहीं रखा जाता", choice: true },
  { item: "voice", what: "आपकी आवाज़", why: "सवाल समझने के लिए Sarvam को भेजी जाती है।", kept: "मोहर रिकॉर्डिंग नहीं रखता", choice: true },
  { item: "account", what: "नाम, भुगतान, सूचनाएँ, बैटरी की घटनाएँ", why: "हिसाब और विवाद सुलझाने के लिए।", kept: "समझौते के बाद 1 साल। बोलकर सुनाने के लिए सूचना Sarvam या Gnani को जाती है", choice: false },
] : [
  { item: "limits", what: "Limiting the battery remotely", why: "When rent or an instalment is unpaid. Always 48 hours' warning, and only while parked.", kept: "While the agreement runs", choice: true },
  { item: "location", what: "Rough area, about 1 km", why: "To find the battery if it is stolen. The exact place shows only after a removal alarm.", kept: "Current place only, no route history", choice: true },
  { item: "voice", what: "Your voice", why: "Sent to Sarvam to understand your question.", kept: "Mohar keeps no recording", choice: true },
  { item: "account", what: "Name, payments, notices, battery events", why: "For the accounts and to settle disputes.", kept: "1 year after the agreement ends. To be read aloud, a notice goes to Sarvam or Gnani", choice: false },
];

/** Being paid is not the same as the battery knowing it. The driver must hear which step is left. */
export const receipt = (lang: Lang, o: { amount: number; days: number; released: boolean; left: "none" | "phone" | "code" }) =>
  lang === "hi"
    ? `${rs(o.amount)} रुपये मिल गए। ${o.left === "code" ? "अब नीचे दिया कोड बैटरी पर डालें।" : o.left === "phone" ? "बैटरी में नेटवर्क नहीं है। बैटरी के पास जाएँ और नीचे ब्लूटूथ से भेजें बटन दबाएँ।" : o.released ? "पूरा भुगतान हो गया। अब यह बैटरी हमेशा के लिए आपकी है।" : `आपकी बैटरी में ${o.days} दिन जुड़ गए हैं।`} धन्यवाद।`
    : `We received ${rs(o.amount)} rupees. ${o.left === "code" ? "Now type the code below on the battery." : o.left === "phone" ? "The battery has no network. Go near it and press Send over Bluetooth below." : o.released ? "The loan is fully paid. This battery is now yours for good." : `${o.days} day(s) were added to your battery.`} Thank you.`;

export function status(lang: Lang, o: { facts: PackFacts & { on: boolean; limited: boolean; stopAt: number; emergencyUntil: number; emergencyNext: number }; loan: Loan; now: number; waiting?: boolean }) {
  const { facts: f, loan, now } = o, hi = lang === "hi", owed = rs(due(loan, f.creditUntil, now)), daily = rs(loan.dailyRent);
  const left = (t: number) => { const h = Math.max(1, Math.round((t - now) / 3600)); return h < 48 ? (hi ? `${h} घंटे` : `${h} hours`) : (hi ? `${Math.round(h / 24)} दिन` : `${Math.round(h / 24)} days`); };
  const s: string[] = [];
  if (f.tamperedAt) s.push(hi ? "बैटरी के गाड़ी से हटने का अलार्म आया है। सर्विस डेस्क से जाँच करवाएँ।" : "The battery raised an alarm that it was removed from the vehicle. Ask the service desk to inspect it.");
  if (o.waiting) s.push(hi ? `आपका भुगतान मिल गया है, पर बैटरी में नेटवर्क नहीं है। बैटरी के पास जाएँ और ब्लूटूथ से भेजें बटन दबाएँ।${f.on ? "" : " फिर बैटरी चालू हो जाएगी।"}` : `Your payment is received, but the battery has no network. Go near it and press Send over Bluetooth.${f.on ? "" : " The battery then turns on."}`);
  else if (!f.on && !f.tamperedAt) s.push(hi ? `बैटरी बंद है क्योंकि किराया बाकी है। ${daily} रुपये देते ही यह चालू हो जाएगी।` : `The battery is off because rent is due. It turns on as soon as you pay ${daily} rupees.`);
  else if (f.on && f.released) s.push(hi ? "बैटरी चालू है और पूरी तरह आपकी है।" : "The battery is on and fully yours.");
  else if (f.on) s.push(hi ? "बैटरी चालू है।" : "The battery is on.");
  if (f.limited) s.push(hi ? "रफ़्तार अभी सीमित है।" : "Your speed is capped for now.");
  if (!f.released && f.on && !f.tamperedAt && !o.waiting) {
    if (f.creditUntil > now) s.push(hi ? `किराया ${left(f.creditUntil)} तक भरा हुआ है।` : `Rent is paid for the next ${left(f.creditUntil)}.`);
    else s.push(hi ? `${owed} रुपये बाकी हैं। ${left(f.stopAt)} बाद, सिर्फ़ खड़ी गाड़ी में, बैटरी रुक सकती है।` : `You owe ${owed} rupees. The battery may stop in ${left(f.stopAt)}, and only while the vehicle is standing still.`);
  }
  if (!f.on || (f.stopAt && f.stopAt - now < 2 * DAY)) {
    if (now >= f.emergencyNext) s.push(hi ? "ज़रूरत हो तो एक बार चार घंटे का आपातकालीन अनलॉक मुफ़्त है।" : "In an emergency you can unlock four free hours.");
  }
  return s.join(" ");
}
