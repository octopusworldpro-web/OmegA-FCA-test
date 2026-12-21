package com.omega.messenger

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Keeps unsent-message tombstones in the encrypted conversation snapshot. */
object UnsendMessageCache {
    private fun sources(event: JSONObject): List<JSONObject> = listOfNotNull(
        event,
        event.optJSONObject("message"),
        event.optJSONObject("logMessageData"),
        event.optJSONObject("messageData")
    )

    fun isUnsendEvent(event: JSONObject): Boolean {
        val raw = sources(event).flatMap { source ->
            listOf("logMessageType", "eventType", "type", "action", "messageType")
                .map { source.optString(it).lowercase().replace('-', '_').replace(' ', '_') }
        }.filter { it.isNotBlank() && it != "null" }.joinToString("_")
        return raw.contains("unsend") || raw.contains("message_removed") ||
            raw.contains("message_deleted") || raw.contains("message_unsent") ||
            raw.contains("message_recall") || raw.contains("recall_message")
    }

    fun threadId(event: JSONObject): String {
        return sources(event).asSequence()
            .flatMap { source -> sequenceOf("threadID", "threadId", "threadKey").map { key -> source.optString(key) } }
            .firstOrNull { it.isNotBlank() && it != "null" }.orEmpty()
    }

    private fun targetId(event: JSONObject): String {
        val keys = arrayOf(
            "targetMessageID", "targetMessageId", "target_message_id",
            "unsentMessageID", "unsentMessageId", "unsent_message_id",
            "messageID", "messageId", "message_id", "mid", "message_id_to_unsend"
        )
        return sources(event).asSequence().flatMap { source ->
            keys.asSequence().map { source.optString(it).trim() }
        }.firstOrNull { it.isNotBlank() && it != "null" && it != "0" }.orEmpty()
    }

    fun applyTo(messages: JSONArray, event: JSONObject, threadId: String): JSONArray? {
        val id = targetId(event)
        if (id.isBlank() || threadId.isBlank()) return null
        val updated = JSONArray()
        var found = false
        for (index in 0 until messages.length()) {
            val original = messages.optJSONObject(index) ?: continue
            val copy = JSONObject(original.toString())
            if (copy.optString("messageID") == id) {
                copy.put("isDeleted", true)
                copy.put("isUnsent", true)
                copy.put("body", "This message was unsent")
                copy.put("snippet", "This message was unsent")
                copy.put("attachments", JSONArray())
                copy.remove("replyToMessage")
                found = true
            }
            updated.put(copy)
        }
        if (!found) {
            val values = sources(event)
            val timestamp = values.asSequence().map { source ->
                source.optString("timestamp").toLongOrNull()
                    ?: source.optString("timestampMs").toLongOrNull()?.div(1000)
            }.firstOrNull { it != null } ?: (System.currentTimeMillis() / 1000)
            val senderId = values.asSequence().map { source ->
                source.optString("senderID").ifBlank { source.optString("senderId") }
            }.firstOrNull { it.isNotBlank() && it != "null" }.orEmpty()
            val senderName = values.asSequence().map { source ->
                source.optString("senderName").ifBlank { source.optString("authorName") }
            }.firstOrNull { it.isNotBlank() && it != "null" } ?: "Facebook user"
            updated.put(JSONObject()
                .put("messageID", id)
                .put("threadID", threadId)
                .put("timestamp", timestamp)
                .put("senderID", senderId)
                .put("senderName", senderName)
                .put("type", "message")
                .put("isDeleted", true)
                .put("isUnsent", true)
                .put("body", "This message was unsent")
                .put("attachments", JSONArray()))
        }
        val sorted = JSONArray()
        (0 until updated.length()).mapNotNull { updated.optJSONObject(it) }
            .sortedBy { it.optLong("timestamp", 0L) }
            .forEach { sorted.put(it) }
        return sorted
    }

    @Synchronized
    fun persist(context: Context, userId: String, threadId: String, event: JSONObject) {
        if (userId.isBlank() || threadId.isBlank() || !isUnsendEvent(event)) return
        val cached = MessageCache.load(context, userId, threadId) ?: JSONArray()
        val updated = applyTo(cached, event, threadId) ?: return
        MessageCache.save(context, userId, threadId, updated)
    }
}
