package me.pallabdas.mohar

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/** The owner's key. Android's keystore makes it and keeps it, in a separate chip where the phone has one. No app can read it, not even this one. */
object PhoneKey {
    private const val NAME = "mohar-owner"
    private val store get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    @Synchronized fun publicHex(): String {
        if (!store.containsAlias(NAME)) try { make(true) } catch (_: StrongBoxUnavailableException) { make(false) }
        return store.getCertificate(NAME).publicKey.encoded.let { it.copyOfRange(it.size - 65, it.size) }.hex()
    }

    private fun make(separateChip: Boolean) {
        val spec = KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).setIsStrongBoxBacked(separateChip).build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply { initialize(spec) }.generateKeyPair()
    }

    fun sign(text: String): String = rawSignature(Signature.getInstance("SHA256withECDSA").apply { initSign(store.getKey(NAME, null) as PrivateKey); update(text.toByteArray()) }.sign()).hex()
}
