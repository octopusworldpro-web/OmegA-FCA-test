package com.omega.messenger

import android.net.LocalSocket
import android.net.LocalSocketAddress
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.IOException
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicLong

object FcaBridgeClient {
    private val requestIds = AtomicLong(0)
    @Volatile private var socketPath: String? = null

    fun setSocketPath(path: String?) {
        socketPath = path
    }

    fun call(method: String, payload: JSONObject = JSONObject(), timeoutMillis: Int = 30_000): JSONObject {
        val path = socketPath ?: throw IOException("FCA runtime socket is not ready")
        val socket = LocalSocket()
        try {
            socket.setSoTimeout(timeoutMillis)
            socket.connect(LocalSocketAddress(path, LocalSocketAddress.Namespace.FILESYSTEM))
            val writer = BufferedWriter(OutputStreamWriter(socket.outputStream, StandardCharsets.UTF_8))
            val reader = BufferedReader(InputStreamReader(socket.inputStream, StandardCharsets.UTF_8))
            val request = JSONObject()
                .put("id", requestIds.incrementAndGet())
                .put("method", method)
                .put("payload", payload)
            writer.write(request.toString())
            writer.newLine()
            writer.flush()

            val line = reader.readLine() ?: throw IOException("FCA runtime closed the local socket")
            val envelope = JSONObject(line)
            if (!envelope.optBoolean("ok", false)) {
                throw IOException(envelope.optString("error", "FCA request failed"))
            }
            return envelope.optJSONObject("result") ?: JSONObject()
        } finally {
            try { socket.close() } catch (_: Exception) { }
        }
    }
}
