package com.omega.messenger

import android.app.Activity
import android.os.Bundle
import android.graphics.Color
import android.view.Gravity
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(255, 255, 255)
        window.navigationBarColor = Color.rgb(255, 255, 255)
        window.decorView.systemUiVisibility =
            android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or
            android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 48, 28, 28)
            setBackgroundColor(Color.WHITE)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val brand = TextView(this).apply {
            text = "OmegA Messenger"
            textSize = 28f
            setTextColor(Color.rgb(18, 22, 34))
            gravity = Gravity.CENTER_VERTICAL
        }
        root.addView(brand)

        val subtitle = TextView(this).apply {
            text = "Private, account-based messaging"
            textSize = 15f
            setTextColor(Color.rgb(105, 112, 128))
            setPadding(0, 8, 0, 32)
        }
        root.addView(subtitle)

        val heading = TextView(this).apply {
            text = "Your conversations, in one place."
            textSize = 22f
            setTextColor(Color.rgb(24, 30, 46))
        }
        root.addView(heading)

        val status = TextView(this).apply {
            text = "App foundation ready\n\nFacebook session and live Messenger connection are not enabled yet. The FCA runtime must be integrated and security-tested before login is offered."
            textSize = 15f
            setTextColor(Color.rgb(80, 88, 105))
            setPadding(0, 18, 0, 0)
        }
        root.addView(status)

        val footer = TextView(this).apply {
            text = "ALPHA 1  •  FCA integration pending"
            textSize = 12f
            setTextColor(Color.rgb(120, 128, 144))
            setPadding(0, 40, 0, 0)
        }
        root.addView(footer)
        setContentView(root)
    }
}
