package me.pallabdas.mohar

import org.junit.Assert.assertEquals
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class RulesTest {
    private val permit = """{"kind":"permit","room":"abcdefghij","pack":"DL-ER-0421","id":"abcdefgh","company":"C-1","name":"Yamuna Charging","companyKey":"04","may":["charge","live"],"most":25000,"from":1,"until":2}"""
    private val hash = "a".repeat(64)

    @Test fun `a permit is read from the text that gets signed`() = assertEquals(Wish.Permit("Yamuna Charging", "DL-ER-0421", listOf("charge", "live"), 25000, 2), wish("MOHAR-PERMIT:$permit"))
    @Test fun `a permit for something this app cannot show is never signed`() {
        assertEquals(Wish.Never, wish("MOHAR-PERMIT:" + permit.replace("\"live\"", "\"stop\""))); assertEquals(Wish.Never, wish("MOHAR-PERMIT:{}")); assertEquals(Wish.Never, wish("MOHAR-PERMIT:x")); assertEquals(Wish.Never, wish("pay 500"))
    }
    @Test fun `ordinary calls are quiet, and a hand-over asks`() {
        val base = "/api/v1/connect/abcdefghij/ev/DL-ER-0421"
        assertEquals(Wish.Quiet, wish("MOHAR-CALL:GET:$base:1798119629:$hash")); assertEquals(Wish.Quiet, wish("MOHAR-CALL:POST:$base/permits/abcdefgh/end:1798119629:$hash"))
        assertEquals(Wish.HandOver("DL-ER-0421"), wish("MOHAR-CALL:POST:$base/sell:1798119629:$hash"))
        for (trick in listOf("$base/sell?x", "$base/sell#", "$base/x/../sell", "$base//sell%20", "/api/rooms")) assertEquals(trick, Wish.Never, wish("MOHAR-CALL:POST:$trick:1798119629:$hash"))
        assertEquals(Wish.Quiet, wish("MOHAR-CLAIM:[\"abcdefghij\",\"DL-ER-0421\",\"04\"]"))
    }
    @Test fun `a signature is always 64 bytes and stays correct`() {
        val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        repeat(600) { i ->
            val raw = rawSignature(Signature.getInstance("SHA256withECDSA").run { initSign(pair.private); update("$i".toByteArray()); sign() }); assertEquals(64, raw.size)
            assert(Signature.getInstance("SHA256withECDSAinP1363Format").run { initVerify(pair.public); update("$i".toByteArray()); verify(raw) })
        }
    }
}
