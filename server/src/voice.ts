// Speech for drivers. Sarvam first, Gnani second. With neither, the browser reads the text and the page says so.
import { createHash } from "node:crypto";
import type { Lang } from "./words.ts";
export type Speech = { audio: string; mime: string; by: string };
const env = process.env, cache = new Map<string, Speech>();
const LANG = { hi: "hi-IN", en: "en-IN" } as const;
/** Hindi and English sentences are written by hand. These are translated by Sarvam from the English one. */
export const TONGUES: Record<string, string> = { "bn-IN": "বাংলা", "mr-IN": "मराठी", "pa-IN": "ਪੰਜਾਬੀ", "gu-IN": "ગુજરાતી", "ta-IN": "தமிழ்", "te-IN": "తెలుగు", "kn-IN": "ಕನ್ನಡ", "ml-IN": "മലയാളം", "od-IN": "ଓଡ଼ିଆ" };

export const voiceProviders = () => [env.SARVAM_API_KEY && "Sarvam", env.GNANI_API_KEY && "Gnani"].filter(Boolean) as string[];

async function sarvamSay(text: string, lang: string): Promise<Speech> {
  const res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "api-subscription-key": env.SARVAM_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ text, language_code: lang, target_language_code: lang, model: "bulbul:v3", speaker: "priya" }),
  });
  if (!res.ok) throw new Error(`Sarvam speech HTTP ${res.status}`);
  const audio = ((await res.json()) as { audios?: string[] }).audios?.[0];
  if (!audio) throw new Error("Sarvam sent no audio");
  return { audio, mime: "audio/wav", by: "Sarvam" };
}
async function gnaniSay(text: string, lang: string): Promise<Speech> {
  const res = await fetch("https://api.vachana.ai/api/v1/tts/inference", {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "X-API-Key-ID": env.GNANI_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model: "timbre-v3.0", voice: lang === "hi-IN" ? "Shivani" : "Sunaina", language: lang, audio_config: { sample_rate: 24000, container: "wav" } }),
  });
  const b = Buffer.from(await res.arrayBuffer());
  if (!res.ok || b.toString("ascii", 0, 4) !== "RIFF") throw new Error(`Gnani speech HTTP ${res.status}`);
  return { audio: b.toString("base64"), mime: "audio/wav", by: "Gnani" };
}
/** Only ever called with sentences built in words.ts, never with text a visitor typed. */
export async function say(text: string, spoken: Lang | string): Promise<Speech | null> {
  const lang = LANG[spoken as Lang] ?? spoken;
  const key = createHash("sha256").update(lang + text).digest("hex"), hit = cache.get(key);
  if (hit) return hit;
  for (const [on, f] of [[env.SARVAM_API_KEY, sarvamSay], [env.GNANI_API_KEY, gnaniSay]] as const) {
    if (!on || (f === gnaniSay && !(lang === "hi-IN" || lang === "en-IN"))) continue;
    try {
      const s = await f(text, lang);
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      cache.set(key, s);
      return s;
    } catch (e) { console.error("speech:", (e as Error).message); }
  }
  return null;
}
const words = new Map<string, string | null>();
const numbers = (s: string) => (s.match(/\d+/g) ?? []).sort().join();
export const translated = (en: string, tongue: string) => words.has(tongue + en);
/** Translates one of our own sentences. A translation that loses or changes a number is thrown away, and the caller keeps Hindi. */
export async function translate(en: string, tongue: string): Promise<string | null> {
  if (!env.SARVAM_API_KEY || !TONGUES[tongue]) return null;
  const key = tongue + en, hit = words.get(key);
  if (hit !== undefined) return hit;
  let out: string | null = null;
  try {
    const res = await fetch("https://api.sarvam.ai/translate", {
      method: "POST", signal: AbortSignal.timeout(12_000), headers: { "api-subscription-key": env.SARVAM_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ input: en, source_language_code: "en-IN", target_language_code: tongue, model: "sarvam-translate:v1", numerals_format: "international" }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    out = ((await res.json()) as { translated_text?: string }).translated_text ?? null;
  } catch (e) { console.error("translation:", (e as Error).message); return null; }
  if (out && !sameNumbers(en, out)) { console.error("translation: numbers changed, not used"); out = null; }
  if (words.size > 2000) words.delete(words.keys().next().value!);
  words.set(key, out);
  return out;
}
export const sameNumbers = (a: string, b: string) => numbers(a) === numbers(b);

export async function hear(audio: Blob): Promise<{ text: string; lang: Lang } | null> {
  if (!env.SARVAM_API_KEY) return null;
  const form = new FormData(), ext = audio.type.includes("webm") ? "webm" : audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "wav";
  form.append("file", audio, `question.${ext}`);
  form.append("model", "saaras:v4"); form.append("mode", "transcribe"); form.append("language_code", "unknown");
  const res = await fetch("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": env.SARVAM_API_KEY }, body: form, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`Sarvam hearing HTTP ${res.status}`);
  const j = (await res.json()) as { transcript?: string; language_code?: string };
  return { text: j.transcript ?? "", lang: j.language_code === "en-IN" ? "en" : "hi" };
}

/** Real phone calls through a Gnani agent. Off unless configured, and only to numbers listed by the operator. */
export const callsReady = () => Boolean(env.INYA_API_KEY && env.INYA_BOT_ID && env.CALL_ALLOWLIST);
export async function ring(phone: string, name: string) {
  const allowed = (env.CALL_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!callsReady()) throw new Error("Phone calls are not configured.");
  if (!allowed.includes(phone)) throw new Error("This number is not on the operator's list.");
  const res = await fetch(`https://api.inya.ai/platform/v1/agents/${encodeURIComponent(env.INYA_BOT_ID!)}/trigger_call?environment=${env.INYA_ENVIRONMENT ?? "development"}`, {
    method: "POST", signal: AbortSignal.timeout(15_000), headers: { "x-api-key": env.INYA_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ phone, countryCode: "+91", name }),
  });
  if (!res.ok) throw new Error(`Gnani call HTTP ${res.status}`);
}
