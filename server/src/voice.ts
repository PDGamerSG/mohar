// Speech for drivers. Sarvam first, Gnani second. With neither, the browser reads the text and the page says so.
import { createHash } from "node:crypto";
import type { Lang } from "./words.ts";
export type Speech = { audio: string; mime: string; by: string };
const env = process.env, cache = new Map<string, Speech>();
const LANG = { hi: "hi-IN", en: "en-IN" } as const;

export const voiceProviders = () => [env.SARVAM_API_KEY && "Sarvam", env.GNANI_API_KEY && "Gnani"].filter(Boolean) as string[];

async function sarvamSay(text: string, lang: Lang): Promise<Speech> {
  const res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "api-subscription-key": env.SARVAM_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ text, language_code: LANG[lang], target_language_code: LANG[lang], model: "bulbul:v3", speaker: "priya" }),
  });
  if (!res.ok) throw new Error(`Sarvam speech HTTP ${res.status}`);
  const audio = ((await res.json()) as { audios?: string[] }).audios?.[0];
  if (!audio) throw new Error("Sarvam sent no audio");
  return { audio, mime: "audio/wav", by: "Sarvam" };
}
async function gnaniSay(text: string, lang: Lang): Promise<Speech> {
  const res = await fetch("https://api.vachana.ai/api/v1/tts/inference", {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "X-API-Key-ID": env.GNANI_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model: "timbre-v3.0", voice: lang === "hi" ? "Shivani" : "Sunaina", language: LANG[lang], audio_config: { sample_rate: 24000, container: "wav" } }),
  });
  const b = Buffer.from(await res.arrayBuffer());
  if (!res.ok || b.toString("ascii", 0, 4) !== "RIFF") throw new Error(`Gnani speech HTTP ${res.status}`);
  return { audio: b.toString("base64"), mime: "audio/wav", by: "Gnani" };
}
/** Only ever called with sentences built in words.ts, never with text a visitor typed. */
export async function say(text: string, lang: Lang): Promise<Speech | null> {
  const key = createHash("sha256").update(lang + text).digest("hex"), hit = cache.get(key);
  if (hit) return hit;
  for (const [on, f] of [[env.SARVAM_API_KEY, sarvamSay], [env.GNANI_API_KEY, gnaniSay]] as const) {
    if (!on) continue;
    try {
      const s = await f(text, lang);
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      cache.set(key, s);
      return s;
    } catch (e) { console.error("speech:", (e as Error).message); }
  }
  return null;
}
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
