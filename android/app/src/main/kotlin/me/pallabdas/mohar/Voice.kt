package me.pallabdas.mohar

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Reads a warning aloud with the phone's own voice. Android's web pages have no voice of their own, and many drivers would rather listen than read. */
class Voice(private val context: Context) {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var next: (() -> Unit)? = null

    fun say(text: String, lang: String, yes: () -> Unit, no: () -> Unit) {
        val speak = {
            val t = tts; val found = t?.setLanguage(Locale.forLanguageTag(if (lang == "hi") "hi-IN" else "en-IN")) ?: TextToSpeech.LANG_NOT_SUPPORTED
            if (t != null && found >= TextToSpeech.LANG_AVAILABLE && t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "mohar") == TextToSpeech.SUCCESS) yes() else no()
        }
        if (ready) return speak()
        next = speak; if (tts != null) return
        tts = TextToSpeech(context.applicationContext) { state -> ready = state == TextToSpeech.SUCCESS; val f = next; next = null; if (ready) f?.invoke() else { tts = null; no() } }
    }
    fun stop() { if (ready) tts?.stop() }
    fun close() { next = null; tts?.shutdown(); tts = null; ready = false }
}
