package com.omega.messenger

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

class ChatHeadActivity : Activity() {
    private val io=Executors.newSingleThreadExecutor()
    private val handler=Handler(Looper.getMainLooper())
    private lateinit var list:LinearLayout
    private lateinit var scroll:ScrollView
    private lateinit var input:EditText
    private var threadId=""
    private var threadName=""

    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        threadId=intent.getStringExtra(ChatHeadService.EXTRA_THREAD_ID).orEmpty()
        threadName=intent.getStringExtra(ChatHeadService.EXTRA_THREAD_NAME).orEmpty()
        if(threadId.isBlank()){finish();return}
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setDimAmount(0.35f)
        val card=LinearLayout(this).apply {
            orientation=LinearLayout.VERTICAL
            setPadding(dp(14),dp(12),dp(14),dp(12))
            background=GradientDrawable().apply { setColor(0xff18202e.toInt());cornerRadius=dp(22).toFloat();setStroke(dp(1),0xff48566b.toInt()) }
        }
        val head=LinearLayout(this).apply { orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER_VERTICAL }
        head.addView(TextView(this).apply { text=threadName;textSize=16f;typeface=Typeface.DEFAULT_BOLD;setTextColor(Color.WHITE);maxLines=1 },
            LinearLayout.LayoutParams(0,dp(42),1f))
        head.addView(Button(this).apply { text="×";isAllCaps=false;setOnClickListener { finish() } },LinearLayout.LayoutParams(dp(42),dp(42)))
        card.addView(head)
        scroll=ScrollView(this)
        list=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL;setPadding(0,dp(8),0,dp(8)) }
        scroll.addView(list)
        card.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))
        val composer=LinearLayout(this).apply { orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER_VERTICAL }
        input=EditText(this).apply { hint="Message";textSize=14f;setTextColor(Color.WHITE);setHintTextColor(Color.LTGRAY);setPadding(dp(10),dp(6),dp(10),dp(6));background=GradientDrawable().apply { setColor(0xff303b4d.toInt());cornerRadius=dp(16).toFloat() } }
        composer.addView(input,LinearLayout.LayoutParams(0,dp(48),1f))
        composer.addView(Button(this).apply { text="Send";isAllCaps=false;setOnClickListener { sendMessage() } },LinearLayout.LayoutParams(dp(72),dp(48)))
        card.addView(composer)
        setContentView(card)
        window.setLayout(dp(360).coerceAtMost(resources.displayMetrics.widthPixels-dp(24)),
            dp(560).coerceAtMost(resources.displayMetrics.heightPixels-dp(100)))
        loadMessages()
    }

    private fun loadMessages() {
        io.execute {
            try {
                val result=FcaBridgeClient.call("messages",JSONObject().put("threadId",threadId).put("limit",40),60000)
                val rows=result.optJSONArray("messages")?:JSONArray()
                handler.post {
                    list.removeAllViews()
                    for(i in 0 until rows.length()) {
                        val m=rows.optJSONObject(i)?:continue
                        val body=m.optString("body").takeIf { it.isNotBlank()&&it!="null" }
                            ?:m.optString("snippet").takeIf { it.isNotBlank()&&it!="null" }
                            ?:if((m.optJSONArray("attachments")?.length()?:0)>0) "Attachment" else ""
                        if(body.isBlank())continue
                        val bubble=TextView(this).apply {
                            text=body;textSize=14f;setTextColor(Color.WHITE);setPadding(dp(11),dp(8),dp(11),dp(8))
                            background=GradientDrawable().apply { setColor(0xff303b4d.toInt());cornerRadius=dp(14).toFloat() }
                        }
                        list.addView(bubble,LinearLayout.LayoutParams(-1,-2).apply { setMargins(0,dp(3),0,dp(3)) })
                    }
                    scroll.post { scroll.fullScroll(ScrollView.FOCUS_DOWN) }
                }
            } catch(e:Exception) {
                handler.post { list.addView(TextView(this).apply { text="Open OmegA Messenger once, then retry loading this chat. "+(e.message?: "");setTextColor(Color.LTGRAY);textSize=12f }) }
            }
        }
    }

    private fun sendMessage() {
        val body=input.text?.toString().orEmpty()
        if(body.isBlank())return
        input.isEnabled=false
        io.execute {
            try {
                FcaBridgeClient.call("send",JSONObject().put("threadId",threadId).put("body",body).put("userInitiated",true),60000)
                handler.post { input.setText("");input.isEnabled=true;loadMessages() }
            } catch(e:Exception) {
                handler.post { input.isEnabled=true;list.addView(TextView(this).apply { text="Message not sent: "+(e.message?: "");setTextColor(Color.RED);textSize=12f }) }
            }
        }
    }
    override fun onDestroy(){io.shutdown();super.onDestroy()}
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
}