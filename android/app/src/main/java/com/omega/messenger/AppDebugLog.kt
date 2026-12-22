package com.omega.messenger

import android.app.ActivityManager
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.io.OutputStreamWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/** Bounded on-device diagnostics plus automatic crash reports in Downloads/OmegaCrashLogs. */
object AppDebugLog {
    private const val FILE_NAME = "omega-debug.log"
    private const val MAX_BYTES = 512 * 1024
    private const val MAX_LINES = 500
    private const val MAX_TRACE_BYTES = 2 * 1024 * 1024
    private const val PREFS = "omega_crash_diagnostics"
    private val lock = Any()
    private val initialized = AtomicBoolean(false)
    @Volatile private var appContext: Context? = null

    fun initialize(context: Context) {
        val app = context.applicationContext
        appContext = app
        if (!initialized.compareAndSet(false, true)) return
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try {
                record(app, "FATAL", "UNCAUGHT", "Thread=${thread.name}; ${error.stackTraceToString()}")
                exportReport(app, "JAVA_CRASH", "Uncaught exception on thread ${thread.name}", error.stackTraceToString())
            } catch (_: Throwable) { }
            previous?.uncaughtException(thread, error)
        }
        capturePreviousNativeCrashes(app)
        record("INFO", "CRASH_LOG", "Automatic crash logging enabled")
    }

    fun record(level: String, tag: String, message: String) {
        appContext?.let { record(it, level, tag, message) }
    }

    private fun logFile(context: Context) = File(context.filesDir, FILE_NAME)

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

    private fun capturePreviousNativeCrashes(context: Context) {
        if (Build.VERSION.SDK_INT < 30) return
        try {
            val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val exits = manager.getHistoricalProcessExitReasons(context.packageName, 0, 12)
            exits.filter {
                it.reason == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE ||
                    it.reason == android.app.ApplicationExitInfo.REASON_CRASH ||
                    it.reason == android.app.ApplicationExitInfo.REASON_ANR
            }.sortedBy { it.timestamp }.forEach { exit ->
                val key = "exported_${exit.timestamp}"
                if (prefs.getBoolean(key, false)) return@forEach
                val trace = try {
                    exit.traceInputStream?.use { input ->
                        val output = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        var remaining = MAX_TRACE_BYTES
                        while (remaining > 0) {
                            val count = input.read(buffer, 0, minOf(buffer.size, remaining))
                            if (count <= 0) break
                            output.write(buffer, 0, count)
                            remaining -= count
                        }
                        String(output.toByteArray(), Charsets.UTF_8)
                    }.orEmpty()
                } catch (error: Exception) {
                    "Unable to read Android crash trace: ${error.message}"
                }
                val report = buildString {
                    appendLine("OmegA Messenger automatic crash report")
                    appendLine("Time: ${Date(exit.timestamp)}")
                    appendLine("Reason: ${exit.reason}")
                    appendLine("Description: ${exit.description ?: "Unavailable"}")
                    appendLine("Process: ${exit.processName}")
                    appendLine("PID: ${exit.pid}")
                    appendLine("Importance: ${exit.importance}")
                    appendLine()
                    appendLine("Android native trace / tombstone:")
                    appendLine(if (trace.isBlank()) "Android did not provide a trace." else redact(trace))
                    appendLine()
                    appendLine("Recent OmegA app log:")
                    append(read(context))
                }
                if (exportReport(context, "PREVIOUS_CRASH", "Android exit reason ${exit.reason}", report)) {
                    prefs.edit().putBoolean(key, true).apply()
                }
            }
        } catch (error: Exception) {
            record("ERROR", "CRASH_LOG", "Could not collect previous Android crash: ${error.message}")
        }
    }

    private fun exportReport(context: Context, kind: String, summary: String, details: String): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        return try {
            val stamp = SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(Date())
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, "OmegA-Crash-$stamp.txt")
                put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/OmegaCrashLogs")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri: Uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: return false
            try {
                context.contentResolver.openOutputStream(uri)?.use { output ->
                    OutputStreamWriter(output, Charsets.UTF_8).use { writer ->
                        writer.appendLine("OmegA Messenger crash diagnostics")
                        writer.appendLine("Type: $kind")
                        writer.appendLine("Summary: ${redact(summary)}")
                        writer.appendLine("Device: ${Build.MANUFACTURER} ${Build.MODEL}; Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
                        writer.appendLine("App version: ${runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull() ?: "unknown"}")
                        writer.appendLine()
                        writer.append(redact(details).take(MAX_TRACE_BYTES))
                    }
                } ?: throw java.io.IOException("Could not open crash report output")
                val ready = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                context.contentResolver.update(uri, ready, null, null)
                true
            } catch (error: Exception) {
                context.contentResolver.delete(uri, null, null)
                throw error
            }
        } catch (error: Exception) {
            record(context, "ERROR", "CRASH_LOG", "Crash report export failed: ${error.message}")
            false
        }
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
