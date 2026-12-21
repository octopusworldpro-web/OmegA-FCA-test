package com.omega.messenger

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Account- and conversation-scoped encrypted snapshot of recent messages. */
object MessageCache {
    private const val KEY_ALIAS = "omega_messenger_message_cache_v1"
    private const val IV_LENGTH = 12

    private fun file(context: Context, userId: String, threadId: String): AtomicFile {
        val account = userId.filter { it.isLetterOrDigit() }.take(64)
        val thread = threadId.filter { it.isLetterOrDigit() }.take(80)
        return AtomicFile(File(context.filesDir, "messages_${account}_${thread}.enc"))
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

    private fun isViewOnce(message: JSONObject): Boolean {
        val flags = arrayOf("isViewOnce", "viewOnce", "isOneView", "oneView", "isOneTime",
            "isEphemeral", "ephemeral", "view_once", "is_view_once")
        if (flags.any { message.optBoolean(it, false) }) return true
        val attachments = message.optJSONArray("attachments") ?: JSONArray()
        for (index in 0 until attachments.length()) {
            val item = attachments.optJSONObject(index) ?: continue
            if (flags.any { item.optBoolean(it, false) }) return true
            val type = item.optString("type").lowercase()
            if (type.contains("view_once") || type.contains("view-once") || type.contains("one_view")) return true
        }
        return false
    }

    private fun persistentSnapshot(messages: JSONArray): JSONArray {
        val snapshot = JSONArray()
        for (index in 0 until messages.length()) {
            val original = messages.optJSONObject(index) ?: continue
            val copy = JSONObject(original.toString())
            if (isViewOnce(original)) {
                // Keep the message record and its place in history, but never persist
                // one-time media URLs or payload references in the durable cache.
                val safeAttachments = JSONArray()
                val attachments = original.optJSONArray("attachments") ?: JSONArray()
                for (attachmentIndex in 0 until attachments.length()) {
                    val attachment = attachments.optJSONObject(attachmentIndex) ?: continue
                    safeAttachments.put(JSONObject()
                        .put("type", attachment.optString("type").ifBlank { "view_once" })
                        .put("isViewOnce", true)
                        .put("filename", attachment.optString("filename").ifBlank { attachment.optString("name") }))
                }
                copy.put("attachments", safeAttachments)
                arrayOf("url", "mediaUrl", "media_url", "attachmentUrl", "attachment_url",
                    "previewUrl", "thumbnailUrl", "playableUrl", "downloadUrl", "sourceUrl",
                    "largePreviewUrl", "viewOnceUrl", "view_once_url").forEach { copy.remove(it) }
                copy.put("isViewOnce", true)
            }
            snapshot.put(copy)
        }
        return snapshot
    }

    @Synchronized
    fun save(context: Context, userId: String, threadId: String, messages: JSONArray) {
        if (userId.isBlank() || threadId.isBlank()) return
        val plain = persistentSnapshot(messages).toString().toByteArray(Charsets.UTF_8)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD("$userId:$threadId".toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(plain)
        plain.fill(0)
        val iv = cipher.iv
        val output = ByteBuffer.allocate(1 + iv.size + encrypted.size)
            .put(iv.size.toByte()).put(iv).put(encrypted).array()
        val atomic = file(context, userId, threadId)
        val stream = atomic.startWrite()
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
    fun load(context: Context, userId: String, threadId: String): JSONArray? {
        if (userId.isBlank() || threadId.isBlank()) return null
        val raw = try { file(context, userId, threadId).openRead().use { it.readBytes() } }
        catch (_: Exception) { return null }
        try {
            if (raw.size < 1 + IV_LENGTH + 16 || (raw[0].toInt() and 0xff) != IV_LENGTH) return null
            val iv = raw.copyOfRange(1, 1 + IV_LENGTH)
            val encrypted = raw.copyOfRange(1 + IV_LENGTH, raw.size)
            try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
                cipher.updateAAD("$userId:$threadId".toByteArray(Charsets.UTF_8))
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
        val account = userId.filter { it.isLetterOrDigit() }.take(64)
        context.filesDir.listFiles()?.filter {
            it.name.startsWith("messages_${account}_") && it.name.endsWith(".enc")
        }?.forEach { AtomicFile(it).delete() }
    }
}
