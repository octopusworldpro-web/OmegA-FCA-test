package com.omega.messenger

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.IOException

/** Single user-visible data root: Android/data/<applicationId>/files. */
object AppStorage {
    @Synchronized
    fun root(context: Context): File {
        val directory = context.applicationContext.getExternalFilesDir(null)
            ?: throw IOException("Android/data app storage is unavailable")
        if (!directory.exists() && !directory.mkdirs()) {
            throw IOException("Android/data app storage could not be created")
        }
        if (!directory.isDirectory || !directory.canRead() || !directory.canWrite()) {
            throw IOException("Android/data app storage is not readable and writable")
        }
        return directory
    }

    fun file(context: Context, name: String): File {
        require(name.isNotBlank() && !name.startsWith("/") && name.split("/").none { it.isBlank() || it == "." || it == ".." })
        return File(root(context), name)
    }

    @Synchronized
    fun write(context: Context, name: String, bytes: ByteArray) {
        val atomic = AtomicFile(file(context, name))
        var stream = atomic.startWrite()
        try {
            stream.write(bytes)
            stream.fd.sync()
            atomic.finishWrite(stream)
        } catch (error: Exception) {
            atomic.failWrite(stream)
            throw error
        }
    }

    fun read(context: Context, name: String, maxBytes: Int = 16 * 1024 * 1024): ByteArray? {
        val target = file(context, name)
        if (!target.exists()) return null
        val bytes = AtomicFile(target).openRead().use { it.readBytes() }
        if (bytes.size > maxBytes) {
            bytes.fill(0)
            throw IOException("Stored file exceeds the allowed size")
        }
        return bytes
    }

    @Synchronized
    fun migrate(context: Context, legacy: File, targetName: String): Boolean {
        val target = file(context, targetName)
        if (target.exists() || !legacy.isFile) return false
        val bytes = legacy.readBytes()
        try {
            write(context, targetName, bytes)
            val verified = read(context, targetName, bytes.size + 1)
                ?: throw IOException("Storage migration verification failed")
            try {
                if (!verified.contentEquals(bytes)) throw IOException("Storage migration verification failed")
            } finally {
                verified.fill(0)
            }
            return true
        } finally {
            bytes.fill(0)
        }
    }
}
