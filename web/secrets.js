// Finds a few kinds of secret by their shape and their check digits. Used by the server before an assistant's text is kept, and
// by the letter page. It knows these shapes only: a number in words, in a picture or in code passes. It never returns the value.
const D = "0123456789 1234067895 2340178956 3401289567 4012395678 5987604321 6598710432 7659821043 8765932104 9876543210".split(" ").map((r) => [...r].map(Number));
const P = "0123456789 1576283094 5803796142 8916043527 9453126870 4286573901 2793806415 7046913258".split(" ").map((r) => [...r].map(Number));
export const verhoeff = (s) => [...s].reverse().reduce((c, d, i) => D[c][P[i % 8][Number(d)]], 0) === 0;
export const luhn = (s) => [...s].reverse().reduce((n, d, i) => { const x = Number(d) * (i % 2 ? 2 : 1); return n + (x > 9 ? x - 9 : x); }, 0) % 10 === 0;

/** Undoes simple disguises first: invisible characters, full-width letters, and Hindi or other Indian digits. */
export const plain = (text) => String(text).normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/\p{Nd}/gu, (c) => { let v = 0, p = c.codePointAt(0); while (v < 9 && /\p{Nd}/u.test(String.fromCodePoint(p - 1)) && p % 16 !== 0 && p % 16 !== 6) { p--; v++; } return /[0-9]/.test(c) ? c : String(v); });

const KEYS = [/\bsk-[\w-]{20,}/, /\b[sr]k_live_\w{16,}/, /\brzp_live_\w{10,}/, /\bgh[pousr]_\w{30,}/, /\bgithub_pat_\w{30,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[\w-]{35}/, /\bxox[abprs]-[\w-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/];

/** The names of what was found, for example ["Aadhaar number"]. An empty list means "none of these shapes", never "nothing private". */
export function findSecrets(text) {
  const t = plain(text), found = new Set();
  // Digits written together or in groups with single spaces, dots or dashes between them.
  for (const [run] of t.matchAll(/(?<!\d)\d(?:[ .\-]?\d){11,}(?!\d)/g)) {
    const groups = run.split(/[ .\-]/), n = run.replace(/\D/g, "");
    const windows = [n, ...groups, ...groups.map((_, i) => groups.slice(i, i + 3).join("")), ...groups.map((_, i) => groups.slice(i, i + 4).join(""))];
    for (const w of windows) {
      if (w.length === 12 && /^[2-9]/.test(w) && verhoeff(w)) found.add("Aadhaar number");
      if (w.length >= 13 && w.length <= 19 && /^[2-6]/.test(w) && luhn(w)) found.add("card number");
    }
  }
  if (/\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/.test(t.toUpperCase())) found.add("PAN");
  if (KEYS.some((k) => k.test(t))) found.add("API key");
  return [...found];
}
