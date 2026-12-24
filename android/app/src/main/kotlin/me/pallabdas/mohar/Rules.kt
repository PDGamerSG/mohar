package me.pallabdas.mohar

import org.json.JSONObject

/** What this app signs, and when it asks the person first. It decides by the text itself, never by what the page says about it. */
sealed interface Wish {
    /** A signed call or the card of an EV. The page needs these all the time, and none of them gives anything away. */
    data object Quiet : Wish
    data class Permit(val company: String, val ev: String, val may: List<String>, val mostPaise: Long, val until: Long) : Wish
    data class HandOver(val ev: String) : Wish
    data object Never : Wish
}

/** Pages that stay in this app. Everything else opens in the browser. */
val INSIDE = setOf("/start", "/my", "/app", "/driver", "/paper", "/battery")
/** Pages that a card or a link can open: the owner's, and the one for drivers, technicians and cash agents. */
val CARDS = setOf("/my", "/app")
/** True for anything that is not from our own site. The app never loads it. A script from elsewhere could leave something behind in the storage that all our pages share, and the owner's page would run it later. */
fun foreign(url: String, home: String): Boolean = !(url.startsWith("$home/") || url == home || url.startsWith("data:") || url.startsWith("blob:"))
/** What a page may ask this app for. Only the owner's page gets near the key. */
fun mayAsk(page: String?, what: String): Boolean = when (what) {
    "key", "sign" -> page == "/my"
    "scan" -> page == "/start" || page in CARDS
    "say" -> page in CARDS || page == "/driver"
    "save" -> page == "/driver"
    else -> false
}

val ITEMS = setOf("live", "history", "theft", "loan", "charge", "service", "notice")
private val CALL = Regex("""MOHAR-CALL:(GET|POST):/api/v1/connect/[a-z2-9]{10}/ev/([A-Z0-9-]{4,16})(/[a-z0-9/-]*)?:\d{10}:[0-9a-f]{64}""")

fun wish(text: String): Wish {
    CALL.matchEntire(text)?.let { m -> return if (m.groupValues[3] == "/sell") Wish.HandOver(m.groupValues[2]) else Wish.Quiet }
    if (text.startsWith("MOHAR-CLAIM:[")) return Wish.Quiet
    if (!text.startsWith("MOHAR-PERMIT:")) return Wish.Never
    return try {
        val p = JSONObject(text.removePrefix("MOHAR-PERMIT:")); val list = p.getJSONArray("may"); val may = List(list.length()) { list.getString(it) }
        // A thing this app has no words for cannot be shown, so it is not signed.
        if (p.getString("kind") != "permit" || may.isEmpty() || !ITEMS.containsAll(may)) Wish.Never
        else Wish.Permit(p.getString("name"), p.getString("pack"), may, p.getLong("most"), p.getLong("until"))
    } catch (_: org.json.JSONException) { Wish.Never }
}

/** Android gives a signature as DER. The server and the browsers want the two numbers, 32 bytes each. */
fun rawSignature(der: ByteArray): ByteArray {
    val out = ByteArray(64); var at = 2
    for (half in 0..1) {
        val size = der[at + 1].toInt(); val number = der.copyOfRange(at + 2, at + 2 + size).dropWhile { it == 0.toByte() }.toByteArray()
        number.copyInto(out, 32 * (half + 1) - number.size); at += 2 + size
    }
    return out
}

fun ByteArray.hex() = joinToString("") { "%02x".format(it) }
