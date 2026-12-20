package com.omega.messenger

import android.content.BroadcastReceiver
import android.app.NotificationManager
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.util.concurrent.Executors

class NotificationReplyReceiver : BroadcastReceiver() {
    companion object {
        const val EXTRA_THREAD_ID = "thread_id"
        const val EXTRA_NOTIFICATION_ID = "notification_id"
        private const val REPLY_KEY = "omega_reply_text"
        private val executor = Executors.newSingleThreadExecutor()
    }

    override fun onReceive(context: Context, intent: Intent) {
        val threadId = intent.getStringExtra(EXTRA_THREAD_ID).orEmpty()
        val reply = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(REPLY_KEY)?.toString()?.trim().orEmpty()
        if (threadId.isBlank() || reply.isBlank()) return
        val pending = goAsync()
        executor.execute {
            try {
                FcaBridgeClient.call(
                    "send",
                    JSONObject().put("threadId", threadId).put("body", reply),
                    60_000
                )
                val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, threadId.hashCode())
                (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(notificationId)
            } catch (error: Exception) {
                android.util.Log.e("OmegaBackground", "Notification reply failed", error)
            } finally {
                pending.finish()
            }
        }
    }
}
