package com.omega.messenger

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONArray
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Encrypted, account-scoped snapshot of the conversation list for instant startup rendering. */
object ThreadCache {
    private const val KEY_ALIAS = "omega_messenger_thread_cache_v1"
    private const val IV_LENGTH = 12
    private const val MAX_BYTES = 5 * 1024 * 1024

    private fun file(context: Context, userId: String, folder: String): AtomicFile {
        val safeUser = userId.filter { it.isLetterOrDigit() }.take(64)
        val safeFolder = folder.filter { it.isLetterOrDigit() }.take(16)
        return AtomicFile(File(context.filesDir, "threads_${safeUser}_${safeFolder}.enc"))
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    @Synchronized
    fun save(context: Context, userId: String, folder: String, items: JSONArray) {
        if (userId.isBlank()) return
        val plain = items.toString().toByteArray(Charsets.UTF_8)
        require(plain.size <= MAX_BYTES) { "Conversation cache is too large" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD("$userId:$folder".toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(plain)
        plain.fill(0)
        val iv = cipher.iv
        val output = ByteBuffer.allocate(1 + iv.size + encrypted.size)
            .put(iv.size.toByte()).put(iv).put(encrypted).array()
        val atomic = file(context, userId, folder)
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
    fun load(context: Context, userId: String, folder: String): JSONArray? {
        if (userId.isBlank()) return null
        val atomic = file(context, userId, folder)
        val raw = try { atomic.openRead().use { it.readBytes() } } catch (_: Exception) { return null }
        try {
            if (raw.size < 1 + IV_LENGTH + 16 || (raw[0].toInt() and 0xff) != IV_LENGTH || raw.size > MAX_BYTES + 64) return null
            val iv = raw.copyOfRange(1, 1 + IV_LENGTH)
            val encrypted = raw.copyOfRange(1 + IV_LENGTH, raw.size)
            try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
                cipher.updateAAD("$userId:$folder".toByteArray(Charsets.UTF_8))
                val plain = cipher.doFinal(encrypted)
                try { return JSONArray(String(plain, Charsets.UTF_8)) }
                finally { plain.fill(0) }
            } finally {
                iv.fill(0)
                encrypted.fill(0)
            }
        } catch (_: Exception) {
            return null
        } finally {
            raw.fill(0)
        }
    }

    @Synchronized
    fun clear(context: Context, userId: String) {
        val safeUser = userId.filter { it.isLetterOrDigit() }.take(64)
        context.filesDir.listFiles()?.filter {
            it.name.startsWith("threads_${safeUser}_") && it.name.endsWith(".enc")
        }?.forEach { AtomicFile(it).delete() }
    }
}
