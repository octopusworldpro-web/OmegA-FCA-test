package com.omega.messenger

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class StoredFcaSession(val cookie: String, val userId: String)

object SessionVault {
    private const val KEY_ALIAS = "omega_messenger_fca_session_v1"
    private const val FORMAT_VERSION: Byte = 1
    private const val IV_LENGTH = 12
    private const val MAX_COOKIE_BYTES = 1_000_000

    private fun sessionFile(context: Context) = AtomicFile(File(context.filesDir, "fca-session.enc"))

    private fun keyStore(): KeyStore {
        return KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    }

    private fun getExistingKey(): SecretKey {
        val existing = keyStore().getKey(KEY_ALIAS, null)
            ?: throw IllegalStateException("Android Keystore session key is missing")
        return existing as? SecretKey
            ?: throw IllegalStateException("Android Keystore session key has an invalid type")
    }

    private fun getOrCreateKey(): SecretKey {
        val store = keyStore()
        val existing = store.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    @Synchronized
    fun save(context: Context, cookie: String, userId: String) {
        require(cookie.isNotBlank()) { "Facebook session cookie is empty" }
        require(cookie.toByteArray(Charsets.UTF_8).size <= MAX_COOKIE_BYTES) { "Facebook session cookie is too large" }
        require(userId.isNotBlank() && userId.length <= 64) { "Invalid Facebook user ID" }

        val plain = JSONObject()
            .put("version", 1)
            .put("cookie", cookie)
            .put("userId", userId)
            .put("savedAt", System.currentTimeMillis())
            .toString()
            .toByteArray(Charsets.UTF_8)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val encrypted = cipher.doFinal(plain)
        plain.fill(0)

        val iv = cipher.iv
        require(iv.size == IV_LENGTH) { "Unexpected Android Keystore IV length" }
        val output = ByteBuffer.allocate(2 + iv.size + encrypted.size)
            .put(FORMAT_VERSION)
            .put(iv.size.toByte())
            .put(iv)
            .put(encrypted)
            .array()

        val atomic = sessionFile(context)
        var stream = atomic.startWrite()
        try {
            stream.write(output)
            atomic.finishWrite(stream)
        } catch (error: Exception) {
            atomic.failWrite(stream)
            throw error
        } finally {
            output.fill(0)
            encrypted.fill(0)
        }
    }

    @Synchronized
    fun load(context: Context): StoredFcaSession? {
        val file = File(context.filesDir, "fca-session.enc")
        if (!file.exists()) return null

        val bytes = sessionFile(context).openRead().use { it.readBytes() }
        try {
            if (bytes.size < 2 + IV_LENGTH + 16 || bytes[0] != FORMAT_VERSION) {
                throw IllegalStateException("Stored session envelope is invalid")
            }
            val ivLength = bytes[1].toInt() and 0xff
            if (ivLength != IV_LENGTH || bytes.size <= 2 + ivLength) {
                throw IllegalStateException("Stored session envelope is truncated")
            }
            val iv = bytes.copyOfRange(2, 2 + ivLength)
            val ciphertext = bytes.copyOfRange(2 + ivLength, bytes.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getExistingKey(), GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(ciphertext)
            try {
                val json = JSONObject(String(plain, Charsets.UTF_8))
                if (json.optInt("version") != 1) throw IllegalStateException("Unsupported stored session version")
                val cookie = json.optString("cookie")
                val userId = json.optString("userId")
                if (cookie.isBlank() || userId.isBlank()) throw IllegalStateException("Stored session is incomplete")
                return StoredFcaSession(cookie, userId)
            } finally {
                plain.fill(0)
                ciphertext.fill(0)
                iv.fill(0)
            }
        } finally {
            bytes.fill(0)
        }
    }

    @Synchronized
    fun clear(context: Context) {
        sessionFile(context).delete()
        val store = keyStore()
        if (store.containsAlias(KEY_ALIAS)) store.deleteEntry(KEY_ALIAS)
    }
}
