package com.between.reader

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Keystore-backed AES-GCM. Associated data binds ciphertext to the exact completion URL. */
class SecretVault(context: Context) {
    private val prefs = context.getSharedPreferences("between_secret_v1", Context.MODE_PRIVATE)
    private val alias = "between-ai-aes-gcm-v1"
    private fun key(create: Boolean): SecretKey? {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        if (!create) return null
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build())
        return g.generateKey()
    }
    @Synchronized fun save(url: String, secret: String) {
        require(secret.length in 1..4096 && secret.none { it == '\r' || it == '\n' })
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(true) ?: error("Keystore unavailable"))
        cipher.updateAAD(url.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(secret.toByteArray(Charsets.UTF_8))
        check(prefs.edit().putString("url",url).putString("iv",Base64.encodeToString(cipher.iv,Base64.NO_WRAP)).putString("ciphertext",Base64.encodeToString(encrypted,Base64.NO_WRAP)).commit())
    }
    @Synchronized fun get(url: String): String? {
        if (url != prefs.getString("url",null)) return null
        return runCatching {
            val iv = Base64.decode(prefs.getString("iv",null) ?: error("missing IV"),Base64.NO_WRAP)
            val ct = Base64.decode(prefs.getString("ciphertext",null) ?: error("missing secret"),Base64.NO_WRAP)
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,key(false) ?: error("missing key"),GCMParameterSpec(128,iv))
            cipher.updateAAD(url.toByteArray(Charsets.UTF_8));String(cipher.doFinal(ct),Charsets.UTF_8)
        }.getOrNull()
    }
    @Synchronized fun clear() { check(prefs.edit().clear().commit());KeyStore.getInstance("AndroidKeyStore").apply { load(null);deleteEntry(alias) } }
}
