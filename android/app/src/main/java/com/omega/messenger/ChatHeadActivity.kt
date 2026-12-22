package com.omega.messenger

/**
 * Floating Chat Head host. It inherits the actual MainActivity UI and behavior.
 * The Android dialog theme is declared in the manifest; no duplicate chat renderer
 * or simplified composer is maintained here.
 */
class ChatHeadActivity : MainActivity() {
    companion object {
        const val EXTRA_THREAD_ID = "omega_chat_head_thread_id"
        const val EXTRA_THREAD_NAME = "omega_chat_head_thread_name"
    }
}
