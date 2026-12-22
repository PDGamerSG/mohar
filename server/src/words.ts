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
  return `Hello ${o.name}. A notice from Mohar. In about ${o.hours} hours, and only once you are parked, ${act}. You owe ${rs(o.due)} rupees. Paying one day's rent of ${rs(o.daily)} rupees stops this. If you disagree, raise a dispute in the app.`;
}

export const receipt = (lang: Lang, o: { amount: number; days: number; released: boolean }) =>
  lang === "hi"
    ? `${rs(o.amount)} रुपये मिल गए। ${o.released ? "पूरा भुगतान हो गया। अब यह बैटरी हमेशा के लिए आपकी है।" : `आपकी बैटरी में ${o.days} दिन जुड़ गए हैं।`} धन्यवाद।`
    : `We received ${rs(o.amount)} rupees. ${o.released ? "The loan is fully paid. This battery is now yours for good." : `${o.days} day(s) were added to your battery.`} Thank you.`;

export function status(lang: Lang, o: { facts: PackFacts & { on: boolean; limited: boolean; stopAt: number; emergencyUntil: number; emergencyNext: number }; loan: Loan; now: number }) {
  const { facts: f, loan, now } = o, hi = lang === "hi", owed = rs(due(loan, f.creditUntil, now)), daily = rs(loan.dailyRent);
  const left = (t: number) => { const h = Math.max(1, Math.round((t - now) / 3600)); return h < 48 ? (hi ? `${h} घंटे` : `${h} hours`) : (hi ? `${Math.round(h / 24)} दिन` : `${Math.round(h / 24)} days`); };
  const s: string[] = [];
  if (f.tamperedAt) s.push(hi ? "बैटरी के गाड़ी से हटने का अलार्म आया है। सर्विस डेस्क से जाँच करवाएँ।" : "The battery raised an alarm that it was removed from the vehicle. Ask the service desk to inspect it.");
  if (!f.on && !f.tamperedAt) s.push(hi ? `बैटरी बंद है क्योंकि किराया बाकी है। ${daily} रुपये देते ही यह चालू हो जाएगी।` : `The battery is off because rent is due. It turns on as soon as you pay ${daily} rupees.`);
  else if (f.on && f.released) s.push(hi ? "बैटरी चालू है और पूरी तरह आपकी है।" : "The battery is on and fully yours.");
  else if (f.on) s.push(hi ? "बैटरी चालू है।" : "The battery is on.");
  if (f.limited) s.push(hi ? "रफ़्तार अभी सीमित है।" : "Your speed is capped for now.");
  if (!f.released && f.on && !f.tamperedAt) {
    if (f.creditUntil > now) s.push(hi ? `किराया ${left(f.creditUntil)} तक भरा हुआ है।` : `Rent is paid for the next ${left(f.creditUntil)}.`);
    else s.push(hi ? `${owed} रुपये बाकी हैं। ${left(f.stopAt)} बाद, सिर्फ़ खड़ी गाड़ी में, बैटरी रुक सकती है।` : `You owe ${owed} rupees. The battery may pause in ${left(f.stopAt)}, only once parked.`);
  }
  if (!f.on || (f.stopAt && f.stopAt - now < 2 * DAY)) {
    if (now >= f.emergencyNext) s.push(hi ? "ज़रूरत हो तो एक बार चार घंटे का आपातकालीन अनलॉक मुफ़्त है।" : "In an emergency you can unlock four free hours.");
  }
  return s.join(" ");
}
