package com.omega.messenger

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

internal data class MessengerRelease(
    val versionName: String,
    val versionCode: Long,
    val notes: String,
    val apkUrl: String,
    val channel: String,
    val publishedAtMillis: Long,
    val serverNowMillis: Long
)

internal object MessengerUpdates {
    private const val OWNER = "nirzon-islam"
    private const val REPO = "OmegA-Messenger-Releases"
    private const val API = "https://api.github.com/repos/$OWNER/$REPO"

    fun latest(channel: String): MessengerRelease {
        val response = if (channel == "beta") getJson("$API/releases?per_page=30") else getJson("$API/releases/latest")
        val releases = if (channel == "beta") response.payload as? JSONArray
            ?: throw IllegalStateException("GitHub returned an invalid release list")
        else JSONArray().put(response.payload as? JSONObject
            ?: throw IllegalStateException("GitHub returned an invalid release"))
        val wanted = if (channel == "beta") "beta-" else "v"
        for (i in 0 until releases.length()) {
            val release = releases.optJSONObject(i) ?: continue
            val tag = release.optString("tag_name")
            if (channel == "beta" && (!release.optBoolean("prerelease") || !tag.startsWith(wanted))) continue
            if (channel == "stable" && (release.optBoolean("prerelease") || !tag.startsWith(wanted))) continue
            val assets = release.optJSONArray("assets") ?: JSONArray()
            val assetName = if (channel == "beta") "omega-messenger-beta.apk" else "omega-messenger-stable.apk"
            for (j in 0 until assets.length()) {
                val asset = assets.optJSONObject(j) ?: continue
                if (asset.optString("name") != assetName) continue
                val body = release.optString("body")
                val code = Regex("(?m)^OOMEGA_VERSION_CODE:\\s*(\\d+)\\s*$")
                    .find(body)?.groupValues?.getOrNull(1)?.toLongOrNull()
                    ?: release.optLong("created_at_code", 0L)
                if (code <= 0L) throw IllegalStateException("Release is missing OOMEGA_VERSION_CODE metadata")
                return MessengerRelease(
                    versionName = tag.removePrefix("v").removePrefix("beta-"),
                    versionCode = code,
                    notes = body,
                    apkUrl = asset.optString("browser_download_url"),
                    channel = channel,
                    publishedAtMillis = try { java.time.Instant.parse(release.optString("published_at")).toEpochMilli() }
                        catch (_: Exception) { throw IllegalStateException("Release is missing a valid published_at timestamp") },
                    serverNowMillis = response.serverNowMillis
                )
            }
        }
        throw IllegalStateException("No $channel release with the expected APK was found")
    }

    fun enqueueDownload(context: Context, release: MessengerRelease): Long {
        val request = DownloadManager.Request(Uri.parse(release.apkUrl))
            .setTitle("OmegA Messenger ${release.versionName}")
            .setDescription("Downloading app update")
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(
                Environment.DIRECTORY_DOWNLOADS,
                if (release.channel == "beta") "omega-messenger-beta.apk" else "omega-messenger-stable.apk"
            )
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(false)
        val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        return manager.enqueue(request)
    }

    private data class ApiResponse(val payload: Any, val serverNowMillis: Long)

    private fun getJson(address: String): ApiResponse {
        val connection = URL(address).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.setRequestProperty("Accept", "application/vnd.github+json")
            connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
            connection.setRequestProperty("User-Agent", "OmegA-Messenger-Android")
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                val apiMessage = try {
                    JSONObject(response).optString("message").takeIf { it.isNotBlank() }
                } catch (_: Exception) {
                    null
                } ?: response.replace(Regex("[\\r\\n\\t]+"), " ").trim().take(180).ifBlank { "No error details returned" }
                val rateLimitRemaining = connection.getHeaderField("X-RateLimit-Remaining") ?: "unknown"
                val rateLimitReset = connection.getHeaderField("X-RateLimit-Reset") ?: "unknown"
                val retryAfter = connection.getHeaderField("Retry-After") ?: "not provided"
                val requestId = connection.getHeaderField("X-GitHub-Request-Id") ?: "not provided"
                android.util.Log.e(
                    "OmegAUpdates",
                    "GitHub API request failed: HTTP $status; message=$apiMessage; " +
                        "rateLimitRemaining=$rateLimitRemaining; rateLimitReset=$rateLimitReset; " +
                        "retryAfter=$retryAfter; requestId=$requestId; endpoint=${URL(address).path}"
                )
                throw IllegalStateException(
                    "GitHub update check failed (HTTP $status): $apiMessage. " +
                        "Rate-limit remaining: $rateLimitRemaining; reset: $rateLimitReset; " +
                        "retry-after: $retryAfter; request ID: $requestId"
                )
            }
            val payload: Any = if (response.trimStart().startsWith("[")) JSONArray(response) else JSONObject(response)
            val serverNow = connection.getHeaderFieldDate("Date", System.currentTimeMillis())
            return ApiResponse(payload, serverNow)
        } finally {
            connection.disconnect()
        }
    }
}
