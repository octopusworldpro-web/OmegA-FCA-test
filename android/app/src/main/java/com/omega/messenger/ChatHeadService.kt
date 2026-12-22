package com.omega.messenger

import android.app.Service
import android.app.PendingIntent
import android.content.Intent
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.TextView

class ChatHeadService : Service() {
    private var wm: WindowManager? = null
    private var bubble: TextView? = null
    private var threadId = ""
    private var threadName = ""

    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { removeBubble(); stopSelf(); return START_NOT_STICKY }
        if (intent?.action != ACTION_SHOW) return START_NOT_STICKY
        threadId = intent.getStringExtra(EXTRA_THREAD_ID).orEmpty()
        threadName = intent.getStringExtra(EXTRA_THREAD_NAME).orEmpty()
        if (threadId.isBlank() || !ExternalPreferences.get(this, "omega_chat_heads").getBoolean("enabled", false)) {
            stopSelf(); return START_NOT_STICKY
        }
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) { stopSelf(); return START_NOT_STICKY }
        showBubble()
        return START_NOT_STICKY
    }

    private fun showBubble() {
        if (bubble != null) { bubble?.text = threadName.firstOrNull()?.uppercaseChar()?.toString() ?: "O"; return }
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        @Suppress("DEPRECATION")
        val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE
        val lp = WindowManager.LayoutParams(dp(58), dp(58), type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.END; x = dp(12); y = dp(180) }
        val view = TextView(this).apply {
            text = threadName.firstOrNull()?.uppercaseChar()?.toString() ?: "O"
            textSize = 19f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
            setTextColor(android.graphics.Color.WHITE)
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xff0084ff.toInt()); setStroke(dp(2), -1) }
            elevation = dp(8).toFloat()
            contentDescription = "Chat Head: $threadName"
        }
        var sx=0f; var sy=0f; var ix=0; var iy=0; var moved=false
        view.setOnTouchListener { _, e ->
            when(e.action) {
                MotionEvent.ACTION_DOWN -> { sx=e.rawX; sy=e.rawY; ix=lp.x; iy=lp.y; moved=false; true }
                MotionEvent.ACTION_MOVE -> {
                    val dx=(sx-e.rawX).toInt(); val dy=(e.rawY-sy).toInt()
                    if (kotlin.math.abs(dx)>dp(5) || kotlin.math.abs(dy)>dp(5)) moved=true
                    lp.x=(ix+dx).coerceAtLeast(0); lp.y=(iy+dy).coerceAtLeast(0)
                    try { wm?.updateViewLayout(view, lp) } catch (_:Exception) {}
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) {
                        val open=Intent(this, ChatHeadActivity::class.java)
                            .putExtra(EXTRA_THREAD_ID, threadId).putExtra(EXTRA_THREAD_NAME, threadName)
                        val pi=PendingIntent.getActivity(this, threadId.hashCode(), open,
                            PendingIntent.FLAG_UPDATE_CURRENT or (if(Build.VERSION.SDK_INT>=23) PendingIntent.FLAG_IMMUTABLE else 0))
                        try { pi.send() } catch (_:Exception) {}
                    }
                    true
                }
                else -> true
            }
        }
        try { wm?.addView(view, lp); bubble=view } catch (_:Exception) { stopSelf() }
    }

    private fun removeBubble() { try { bubble?.let { wm?.removeView(it) } } catch (_:Exception) {}; bubble=null }
    override fun onDestroy() { removeBubble(); super.onDestroy() }
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
    companion object {
        const val ACTION_SHOW="com.omega.messenger.CHAT_HEAD_SHOW"
        const val ACTION_STOP="com.omega.messenger.CHAT_HEAD_STOP"
        const val EXTRA_THREAD_ID="chat_head_thread_id"
        const val EXTRA_THREAD_NAME="chat_head_thread_name"
    }
}