// Replays a draft rule over an invented fleet and counts the stops that would hurt somebody. It runs in the browser.
// The fleet is made up from a fixed seed, so the numbers compare rules with each other. They do not say how many people really pay late.
// The limits of the comparison ("our rules") come from the server's live rules engine, not from a copy in this file.
import { opens } from "./conform.js";
const HOUR = 3600, DAY = 86400, IST = 19800;
export const DAYS = 60, MACHINES = 500;
export const MARKS = ["had already paid", "in use", "at night or late in the day", "late, idle and in the daytime"];
const START = 1_800_037_800 - ((1_800_037_800 + IST) % DAY); // midnight in India
const DOWN = [START + 25 * DAY, START + 29 * DAY];            // the bad week, when the lender's payment records stand still

/** People who mostly pay daily. Some pay late in streaks. One payment in twelve reaches the lender's books hours or days late. */
function people(seed) {
  let s = seed; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: MACHINES }, () => {
    const careless = rnd(), payments = [];
    for (let day = 0; day < DAYS + 40; day++) {
      if (rnd() < 0.02 + careless * careless * 0.1) day += 1 + Math.floor(rnd() * rnd() * 24);
      const at = START + day * DAY + (8 + rnd() * 12) * HOUR;
      payments.push({ at, seen: at + (rnd() < 1 / 12 ? (6 + rnd() * 90) * HOUR : 60) });
    }
    const first = 6 + rnd() * 3, noon = 12 + rnd() * 2, back = noon + 0.5 + rnd(), end = 17 + rnd() * 5;
    return { payments, work: [[first * HOUR, noon * HOUR], [back * HOUR, end * HOUR]] };
  });
}
const cache = new Map();

/** rule: daysLate, noticeHours, waitsForUse, daytimeOnly, knowsPayment, brake (most stops asked for in a day, or 0 = no brake).
 *  hours: the battery's profile, for its allowed hours. outage: replay the bad week too. */
export function simulate(rule, { hours, outage = false, seed = 7 }) {
  if (!cache.has(seed)) cache.set(seed, people(seed));
  const all = cache.get(seed), state = all.map(() => ({ real: 0, seen: 0, due: 0, off: false })), end = START + DAYS * DAY, asked = [];
  const seenAt = (p) => (outage && p.seen >= DOWN[0] && p.seen < DOWN[1] ? DOWN[1] : p.seen);
  const out = { stops: 0, marks: [0, 0, 0, 0], paidInTime: 0, hoursLost: 0 };
  for (let t = START; t < end; t += HOUR / 2) {
    while (asked.length && t - asked[0] >= DAY) asked.shift();
    const day = opens(t, hours) === t, clock = (t + IST) % DAY;
    for (let i = 0; i < all.length; i++) {
      const p = all[i].payments, s = state[i], before = s.seen;
      while (p[s.real].at <= t) s.real++;
      while (seenAt(p[s.seen]) <= t) s.seen++;
      if (s.seen > before) { if (s.due && !s.off) out.paidInTime++; s.due = 0; s.off = false; }
      if (s.off || t < START + DAY) continue;
      const books = s.seen ? p[s.seen - 1].at + DAY : START;
      if (!s.due) {
        if (t <= books || t - books < rule.daysLate * DAY || (rule.brake && asked.length >= rule.brake)) continue;
        s.due = t + rule.noticeHours * HOUR; asked.push(t);
      }
      if (t < s.due) continue;
      const paid = s.real > 0 && p[s.real - 1].at + DAY > t, working = all[i].work.some(([a, b]) => clock >= a && clock < b);
      if ((rule.waitsForUse && working) || (rule.daytimeOnly && !day) || (rule.knowsPayment && paid)) continue;
      s.off = true; out.stops++; out.marks[paid ? 0 : working ? 1 : !day ? 2 : 3]++;
      if (paid) out.hoursLost += Math.max(0, seenAt(p[s.real - 1]) - t) / HOUR;
    }
  }
  out.hoursLost = Math.round(out.hoursLost);
  return out;
}
