package com.omega.messenger

import android.content.Context
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Small bounded, private diagnostic log. Never accepts request payloads or credentials. */
object AppDebugLog {
    private const val FILE_NAME = "omega-debug.log"
    private const val MAX_BYTES = 512 * 1024
    private const val MAX_LINES = 500
    private val lock = Any()
    @Volatile private var appContext: Context? = null

    fun initialize(context: Context) {
        val app = context.applicationContext
        appContext = app
        try {
            if (AppStorage.migrate(app, File(app.filesDir, FILE_NAME), FILE_NAME)) {
                File(app.filesDir, FILE_NAME).delete()
            }
        } catch (_: Exception) { }
    }
    fun record(level: String, tag: String, message: String) { appContext?.let { record(it, level, tag, message) } }

    private fun logFile(context: Context) = AppStorage.file(context, FILE_NAME)

    fun record(context: Context, level: String, tag: String, message: String) {
        val safe = redact(message).replace(Regex("[\\r\\n]+"), " ").take(700)
        val stamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(Date())
        synchronized(lock) {
            try {
                val file = logFile(context)
                file.appendText("$stamp [$level] [$tag] $safe\n", Charsets.UTF_8)
                trim(file)
            } catch (_: Exception) { }
        }
    }

    fun read(context: Context): String = synchronized(lock) {
        try { logFile(context).takeIf { it.isFile }?.readText(Charsets.UTF_8).orEmpty().replace(Regex("(?i)FCA"), "Messaging") }
        catch (_: Exception) { "Unable to read diagnostic log." }
    }

    fun clear(context: Context) = synchronized(lock) {
        try { logFile(context).writeText("", Charsets.UTF_8) } catch (_: Exception) { }
    }

    private fun trim(file: File) {
        if (!file.exists() || file.length() <= MAX_BYTES) return
        val lines = file.readLines(Charsets.UTF_8).takeLast(MAX_LINES)
        file.writeText(lines.joinToString("\n", postfix = if (lines.isNotEmpty()) "\n" else ""), Charsets.UTF_8)
    }

    private fun redact(input: String): String {
        var value = input
        val patterns = listOf(
            Regex("(?i)(password|passwd|cookie|cookies|appstate|access[_ -]?token|refresh[_ -]?token|fb_dtsg|authorization|bridgeToken|session)\\s*[:=]\\s*[^\\s,;]+") to "$1=[REDACTED]",
            Regex("(?i)(c_user|xs|fr|datr|sb|wd)=[^;\\s]+") to "$1=[REDACTED]",
            Regex("(?i)Bearer\\s+[^\\s,;]+") to "Bearer [REDACTED]"
        )
        patterns.forEach { (pattern, replacement) -> value = pattern.replace(value, replacement) }
        return value
    }
}
