// For people whose phone can only call and text. One word is enough, in Hindi or English, in any spelling we expect.
// No gateway is connected in this demo: the page /sms plays the phone.
export type Command = { do: "balance" | "pay" | "code" | "who" | "wrong" | "broken" | "ill" | "later" | "unlock" | "sent" | "stolen" | "help"; n: number | null; date: string | null; /** the bank's 12-digit reference */ ref: string | null };
const WORDS: [Command["do"], RegExp][] = [
  ["pay", /^(pay|paisa|bharo|पैसा|भुगतान|भरो|पे)\b|^(पैसा|भुगतान|भरो|पे)/i], ["sent", /^(sent|bheja|bheje)\b|^भेज/i], ["stolen", /^(stolen|chori)\b|^चोरी/i], ["code", /^(code|kod)\b|^कोड/i], ["who", /^(who|kaun)\b|^कौन/i], ["wrong", /^(wrong|galat)\b|^गलत|^ग़लत/i],
  ["broken", /^(broken|kharab|kharaab)\b|^ख़?राब|^खराब/i], ["ill", /^(ill|sick|bimar|bimaar)\b|^बीमार/i], ["later", /^(later|baad)\b|^बाद/i], ["unlock", /^(unlock|sos|kholo)\b|^खोलो/i], ["balance", /^(bal|balance|baki|baaki)\b|^बाक़?ी|^बाकी/i],
];
/** "LATER 25 700" = on the 25th, 700 rupees. Hindi digits work too. */
export function readSms(text: string, now: number): Command & { rupees: number | null } {
  const t = text.trim().replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))), what = WORDS.find(([, r]) => r.test(t))?.[0] ?? "help", nums = (t.match(/\d+/g) ?? []).map(Number);
  let date: string | null = null;
  if (what === "later" && nums[0] && nums[0] <= 31) {
    const d = new Date((now + 19800) * 1000); if (nums[0] < d.getUTCDate()) d.setUTCMonth(d.getUTCMonth() + 1, 1);
    const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), nums[0])); if (day.getUTCDate() === nums[0]) date = day.toISOString().slice(0, 10);
  }
  const ref = t.match(/(?<!\d)\d{12}(?!\d)/)?.[0] ?? null;
  // The reference and the amount may come in either order.
  return { do: what, n: nums[0] ?? null, date, ref, rupees: what === "sent" ? Number(t.match(/(?<!\d)\d{1,6}(?!\d)/)?.[0] ?? 0) || null : nums[1] ?? null };
}
/** A text in Hindi holds 70 letters, in English 160. Longer ones are cut in parts, and each part costs money. */
export const smsParts = (s: string) => { const wide = /[^\x00-\x7f₹]/.test(s) || s.includes("₹"), one = wide ? 70 : 160, more = wide ? 67 : 153; return s.length <= one ? 1 : Math.ceil(s.length / more); };
