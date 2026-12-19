package com.omega.messenger

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class MainActivity : Activity() {
    private val ink = Color.rgb(20, 27, 45)
    private val muted = Color.rgb(112, 121, 140)
    private val blue = Color.rgb(0, 132, 255)
    private val page = Color.WHITE

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = page
        window.navigationBarColor = page
        window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(page)
            layoutParams = ViewGroup.LayoutParams(-1, -1)
        }
        root.addView(header())
        val runtimeStatus = label("Starting embedded Node.js runtime…", 11, muted, false).apply {
            setPadding(dp(18), 0, dp(18), dp(8))
        }
        root.addView(runtimeStatus)
        root.addView(searchBox())
        root.addView(stories())
        root.addView(sectionTitle("Messages"))
        val scroll = ScrollView(this).apply { isFillViewport = true }
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), 0, dp(16), dp(12))
        }
        list.addView(chatRow("N", "NirZon", "Welcome to OmegA Messenger", "Now", true))
        list.addView(chatRow("R", "Riya", "Your conversations will appear here", "", false))
        list.addView(chatRow("F", "Family Group", "Group messages will appear here", "", false))
        list.addView(chatRow("B", "Best Friends", "Stay connected with your people", "", false))
        scroll.addView(list)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(bottomBar())
        setContentView(root)
        NodeRuntime.start(this) { status -> runtimeStatus.text = status }
    }

    private fun header(): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(12))
        }
        row.addView(label("Chats", 30, ink, true), LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(circle("✎", blue, 44, 21), LinearLayout.LayoutParams(dp(44), dp(44)))
        return row
    }

    private fun searchBox(): View {
        val box = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), 0, dp(14), 0)
            background = rounded(Color.rgb(242, 244, 248), 24)
        }
        box.addView(label("⌕", 22, muted, true))
        box.addView(EditText(this).apply {
            hint = "Search"
            textSize = 16f
            setSingleLine(true)
            setTextColor(ink)
            setHintTextColor(muted)
            background = null
            isFocusable = false
            isClickable = false
            setPadding(dp(8), 0, 0, 0)
        }, LinearLayout.LayoutParams(-1, dp(46)))
        return box.apply {
            val lp = LinearLayout.LayoutParams(-1, dp(46))
            lp.setMargins(dp(16), dp(4), dp(16), dp(14))
            layoutParams = lp
        }
    }

    private fun stories(): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(4), dp(14), dp(12))
        }
        val entries = listOf("＋" to "Your story", "N" to "NirZon", "R" to "Riya", "F" to "Family", "B" to "Friends")
        entries.forEachIndexed { index, pair ->
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
            }
            item.addView(circle(pair.first, if (index == 0) Color.rgb(235, 241, 250) else blue, 54, 22))
            item.addView(label(pair.second, 11, muted, false).apply {
                gravity = Gravity.CENTER
                maxLines = 1
            })
            row.addView(item, LinearLayout.LayoutParams(0, -2, 1f))
        }
        return row
    }

    private fun sectionTitle(value: String): View =
        label(value, 18, ink, true).apply {
            setPadding(dp(18), dp(8), dp(18), dp(8))
        }

    private fun chatRow(initial: String, name: String, preview: String, time: String, online: Boolean): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(10), 0, dp(10))
        }
        row.addView(circle(initial, blue, 54, 22), LinearLayout.LayoutParams(dp(54), dp(54)))
        val textColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, dp(8), 0)
        }
        textColumn.addView(label(name, 16, ink, true))
        textColumn.addView(label(preview, 13, muted, false).apply { maxLines = 1 })
        row.addView(textColumn, LinearLayout.LayoutParams(0, -2, 1f))
        val meta = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        if (time.isNotEmpty()) meta.addView(label(time, 11, muted, false))
        if (online) meta.addView(label("●", 10, Color.rgb(49, 190, 120), true))
        row.addView(meta)
        return row
    }

    private fun bottomBar(): View {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(12))
            elevation = dp(8).toFloat()
            setBackgroundColor(Color.WHITE)
        }
        listOf("Chats", "People", "Stories", "Settings").forEachIndexed { i, item ->
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
            }
            col.addView(label(listOf("●", "◉", "◎", "⚙")[i], 19, if (i == 0) blue else muted, true))
            col.addView(label(item, 11, if (i == 0) blue else muted, i == 0))
            bar.addView(col, LinearLayout.LayoutParams(0, -2, 1f))
        }
        return bar
    }

    private fun circle(text: String, color: Int, size: Int, textSize: Int): TextView =
        TextView(this).apply {
            this.text = text
            this.textSize = textSize.toFloat()
            setTextColor(if (color == Color.rgb(235, 241, 250)) blue else Color.WHITE)
            gravity = Gravity.CENTER
            typeface = Typeface.DEFAULT_BOLD
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(color)
            }
            layoutParams = LinearLayout.LayoutParams(dp(size), dp(size))
        }

    private fun label(value: String, size: Int, color: Int, bold: Boolean): TextView =
        TextView(this).apply {
            text = value
            textSize = size.toFloat()
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
