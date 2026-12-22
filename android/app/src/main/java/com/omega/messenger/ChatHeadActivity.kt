package com.omega.messenger

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import java.util.concurrent.Executors

class ChatHeadActivity : Activity() {
    private val io = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var card: LinearLayout
    private lateinit var messageList: LinearLayout
    private lateinit var messageScroll: ScrollView
    private lateinit var input: EditText
    private lateinit var titleView: TextView
    private lateinit var avatarView: ImageView
    private var threadId = ""
    private var threadName = ""
    private var avatarUrl = ""
    private var sending = false
    private val dark = true
    private val bg = 0xff18202e.toInt()
    private val surface = 0xff263244.toInt()
    private val text = Color.WHITE
    private val muted = 0xffaeb9c9.toInt()
    private val blue = 0xff168bff.toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        readIntent(intent)
        if (threadId.isBlank()) { finish(); return }
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setDimAmount(0.30f)
        buildUi()
        loadMessages()
        animateOpen()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readIntent(intent)
        if (::titleView.isInitialized) {
            titleView.text = threadName
            loadAvatar()
            loadMessages()
        }
    }

    private fun readIntent(source: Intent?) {
        threadId = source?.getStringExtra(ChatHeadService.EXTRA_THREAD_ID).orEmpty()
        threadName = source?.getStringExtra(ChatHeadService.EXTRA_THREAD_NAME).orEmpty()
        avatarUrl = source?.getStringExtra(ChatHeadService.EXTRA_AVATAR_URL).orEmpty()
    }

    private fun buildUi() {
        card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = GradientDrawable().apply {
                setColor(bg)
                cornerRadius = dp(24).toFloat()
                setStroke(dp(1), 0xff40516a.toInt())
            }
            elevation = dp(18).toFloat()
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val avatarFrame = FrameLayout(this).apply {
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(blue) }
            clipToOutline = true
        }
        val initial = TextView(this).apply {
            text = threadName.firstOrNull()?.uppercaseChar()?.toString() ?: "O"
            textSize = 17f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
        }
        avatarFrame.addView(initial, FrameLayout.LayoutParams(-1, -1))
        avatarView = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        avatarFrame.addView(avatarView, FrameLayout.LayoutParams(-1, -1))
        header.addView(avatarFrame, LinearLayout.LayoutParams(dp(42), dp(42)))
        val titleColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), 0, dp(4), 0)
        }
        titleView = TextView(this).apply {
            text = threadName
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(text)
            maxLines = 1
        }
        titleColumn.addView(titleView)
        titleColumn.addView(TextView(this).apply {
            text = "Active conversation"
            textSize = 11f
            setTextColor(muted)
        })
        header.addView(titleColumn, LinearLayout.LayoutParams(0, -2, 1f))
        header.addView(headerButton("⋯", "Conversation options") { showConversationOptions() },
            LinearLayout.LayoutParams(dp(42), dp(42)))
        header.addView(headerButton("–", "Minimize chat") { finish() },
            LinearLayout.LayoutParams(dp(38), dp(42)))
        header.addView(headerButton("×", "Close Chat Head") {
            removeCurrentHead()
        }, LinearLayout.LayoutParams(dp(38), dp(42)))
        card.addView(header)

        val allChats = TextView(this).apply {
            text = "All conversations  ›"
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(blue)
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), dp(8), dp(4), dp(8))
            setOnClickListener { showAllConversations() }
        }
        card.addView(allChats)

        messageScroll = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
        }
        messageList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(2), dp(8), dp(2), dp(8))
        }
        messageScroll.addView(messageList)
        card.addView(messageScroll, LinearLayout.LayoutParams(-1, 0, 1f))

        val composer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, 0)
        }
        input = EditText(this).apply {
            hint = "Message"
            textSize = 14f
            setTextColor(text)
            setHintTextColor(muted)
            maxLines = 4
            setPadding(dp(12), dp(7), dp(12), dp(7))
            background = GradientDrawable().apply {
                setColor(surface)
                cornerRadius = dp(22).toFloat()
            }
        }
        composer.addView(input, LinearLayout.LayoutParams(0, dp(46), 1f))
        val send = TextView(this).apply {
            text = "➤"
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(blue)
            }
            setOnClickListener { sendMessage() }
            contentDescription = "Send message"
        }
        composer.addView(send, LinearLayout.LayoutParams(dp(44), dp(44)).apply {
            setMargins(dp(8), 0, 0, 0)
        })
        card.addView(composer)

        setContentView(card)
        val width = dp(372).coerceAtMost(resources.displayMetrics.widthPixels - dp(22))
        val height = dp(570).coerceAtMost(resources.displayMetrics.heightPixels - dp(90))
        window.setLayout(width, height)
        loadAvatar()
    }

    private fun headerButton(symbol: String, description: String, action: () -> Unit) =
        TextView(this).apply {
            text = symbol
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(text)
            contentDescription = description
            background = rounded(surface, 14)
            setOnClickListener { action() }
        }

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
    }

    private fun animateOpen() {
        card.alpha = 0f
        card.scaleX = 0.94f
        card.scaleY = 0.94f
        card.translationY = dp(18).toFloat()
        card.animate().alpha(1f).scaleX(1f).scaleY(1f).translationY(0f)
            .setDuration(220).start()
    }

    private fun loadAvatar() {
        if (!avatarUrl.startsWith("http")) return
        val requested = avatarUrl
        io.execute {
            try {
                val bitmap = URL(requested).openConnection().apply {
                    connectTimeout = 8000
                    readTimeout = 10000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                }.getInputStream().use { BitmapFactory.decodeStream(it) }
                if (bitmap != null) handler.post {
                    if (avatarUrl == requested && ::avatarView.isInitialized) avatarView.setImageBitmap(bitmap)
                }
            } catch (_: Exception) { }
        }
    }

    private fun loadMessages() {
        val requestedId = threadId
        io.execute {
            try {
                val result = FcaBridgeClient.call(
                    "messages", JSONObject().put("threadId", requestedId).put("limit", 40), 60000
                )
                val rows = result.optJSONArray("messages") ?: JSONArray()
                handler.post {
                    if (threadId != requestedId) return@post
                    messageList.removeAllViews()
                    for (i in 0 until rows.length()) {
                        val message = rows.optJSONObject(i) ?: continue
                        val body = message.optString("body").takeIf { it.isNotBlank() && it != "null" }
                            ?: message.optString("snippet").takeIf { it.isNotBlank() && it != "null" }
                            ?: if ((message.optJSONArray("attachments")?.length() ?: 0) > 0) "Attachment" else ""
                        if (body.isBlank()) continue
                        val mine = message.optBoolean("isSender", false) || message.optBoolean("isMe", false)
                        val bubble = TextView(this).apply {
                            text = body
                            textSize = 13f
                            setTextColor(text)
                            setPadding(dp(11), dp(8), dp(11), dp(8))
                            maxWidth = dp(260)
                            background = rounded(if (mine) 0xff0866d9.toInt() else surface, 16)
                        }
                        val row = LinearLayout(this).apply {
                            orientation = LinearLayout.HORIZONTAL
                            gravity = if (mine) Gravity.END else Gravity.START
                            addView(bubble, LinearLayout.LayoutParams(-2, -2).apply {
                                setMargins(dp(2), dp(3), dp(2), dp(3))
                            })
                        }
                        messageList.addView(row, LinearLayout.LayoutParams(-1, -2))
                    }
                    messageScroll.post { messageScroll.fullScroll(ScrollView.FOCUS_DOWN) }
                }
            } catch (error: Exception) {
                handler.post {
                    if (threadId == requestedId) {
                        messageList.removeAllViews()
                        messageList.addView(TextView(this).apply {
                            text = "Couldn't load this conversation. Open OmegA Messenger and try again."
                            setTextColor(muted)
                            textSize = 12f
                        })
                    }
                }
            }
        }
    }

    private fun sendMessage() {
        val body = input.text?.toString().orEmpty()
        if (body.isBlank() || sending) return
        val targetId = threadId
        sending = true
        input.isEnabled = false
        io.execute {
            try {
                FcaBridgeClient.call(
                    "send",
                    JSONObject().put("threadId", targetId).put("body", body).put("userInitiated", true),
                    60000
                )
                handler.post {
                    sending = false
                    input.isEnabled = true
                    input.setText("")
                    loadMessages()
                }
            } catch (error: Exception) {
                handler.post {
                    sending = false
                    input.isEnabled = true
                    messageList.addView(TextView(this).apply {
                        text = "Message not sent: " + (error.message ?: "Unknown error")
                        setTextColor(0xffff6b6b.toInt())
                        textSize = 11f
                    })
                }
            }
        }
    }

    private fun showConversationOptions() {
        AlertDialog.Builder(this)
            .setTitle(threadName)
            .setItems(arrayOf("All conversations", "Open in OmegA Messenger", "Minimize", "Close this Chat Head")) { _, which ->
                when (which) {
                    0 -> showAllConversations()
                    1 -> {
                        val open = Intent(this, MainActivity::class.java)
                            .putExtra("open_thread_id", threadId)
                            .putExtra("open_thread_name", threadName)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        startActivity(open)
                        finish()
                    }
                    2 -> finish()
                    3 -> removeCurrentHead()
                }
            }.show()
    }

    private fun showAllConversations() {
        io.execute {
            try {
                val result = FcaBridgeClient.call("threads", JSONObject().put("limit", 60).put("folder", "INBOX"), 60000)
                val rows = result.optJSONArray("threads") ?: JSONArray()
                val names = mutableListOf<String>()
                val ids = mutableListOf<String>()
                val avatars = mutableListOf<String>()
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = row.optString("threadID")
                    if (id.isBlank() || id == "null") continue
                    val name = row.optString("name").takeIf { it.isNotBlank() && it != "null" } ?: "Conversation"
                    names.add(name)
                    ids.add(id)
                    avatars.add(row.optString("imageSrc"))
                }
                handler.post {
                    if (names.isEmpty()) {
                        AlertDialog.Builder(this).setMessage("No conversations found.").setPositiveButton("OK", null).show()
                    } else {
                        AlertDialog.Builder(this)
                            .setTitle("All conversations")
                            .setItems(names.toTypedArray()) { _, index ->
                                threadId = ids[index]
                                threadName = names[index]
                                avatarUrl = avatars[index]
                                titleView.text = threadName
                                avatarView.setImageDrawable(null)
                                loadAvatar()
                                startHeadForSelectedConversation()
                                loadMessages()
                            }.setNegativeButton("Cancel", null).show()
                    }
                }
            } catch (error: Exception) {
                handler.post {
                    AlertDialog.Builder(this)
                        .setMessage("Couldn't load conversations. Open OmegA Messenger once and try again.")
                        .setPositiveButton("OK", null).show()
                }
            }
        }
    }

    private fun startHeadForSelectedConversation() {
        val action = Intent(this, ChatHeadService::class.java)
            .setAction(ChatHeadService.ACTION_SHOW)
            .putExtra(ChatHeadService.EXTRA_THREAD_ID, threadId)
            .putExtra(ChatHeadService.EXTRA_THREAD_NAME, threadName)
            .putExtra(ChatHeadService.EXTRA_AVATAR_URL, avatarUrl)
        try {
            if (BuildVersion.isOreoOrLater()) startForegroundService(action) else startService(action)
        } catch (_: Exception) { }
    }

    private fun removeCurrentHead() {
        val action = Intent(this, ChatHeadService::class.java)
            .setAction(ChatHeadService.ACTION_REMOVE)
            .putExtra(ChatHeadService.EXTRA_THREAD_ID, threadId)
        try { startService(action) } catch (_: Exception) { }
        finish()
    }

    override fun onDestroy() {
        io.shutdown()
        super.onDestroy()
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private object BuildVersion {
        fun isOreoOrLater() = android.os.Build.VERSION.SDK_INT >= 26
    }
}
