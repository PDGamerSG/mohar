package me.pallabdas.mohar

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Reads a warning aloud with the phone's own voice. Android's web pages have no voice of their own, and many drivers would rather listen than read. */
class Voice(private val context: Context) {
    private class Ask(val text: String, val lang: String, val yes: () -> Unit, val no: () -> Unit)
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var waiting: Ask? = null

    /** Every call gets exactly one answer. A newer one takes the place of one that still waits. */
    fun say(text: String, lang: String, yes: () -> Unit, no: () -> Unit) {
        val ask = Ask(text, lang, yes, no); waiting?.yes?.invoke(); waiting = null
        if (ready) return speak(ask)
        waiting = ask; if (tts != null) return
        // A phone without any voice answers while the object is still being made. So the answer waits its turn.
        tts = TextToSpeech(context.applicationContext) { state -> main.post { started(state == TextToSpeech.SUCCESS) } }
    }
    private fun started(ok: Boolean) {
        if (tts == null) return
        val ask = waiting; waiting = null; ready = ok
        if (!ok) { tts?.shutdown(); tts = null }
        if (ask != null) { if (ok) speak(ask) else ask.no() }
    }
    private fun speak(a: Ask) {
        val t = tts ?: return a.no()
        val fits = t.setLanguage(Locale.forLanguageTag(if (a.lang == "hi") "hi-IN" else "en-IN")) >= TextToSpeech.LANG_AVAILABLE
        if (fits && t.speak(a.text, TextToSpeech.QUEUE_FLUSH, null, "mohar") == TextToSpeech.SUCCESS) a.yes() else a.no()
    }
    fun stop() { if (ready) tts?.stop() }
    fun close() { waiting = null; tts?.shutdown(); tts = null; ready = false }
}
