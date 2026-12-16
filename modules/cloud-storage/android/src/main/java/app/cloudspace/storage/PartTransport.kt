package app.cloudspace.storage

import android.net.Uri
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

class PartTransport(private val context: android.content.Context) {
    @Volatile private var active: HttpsURLConnection? = null
    fun stop() { active?.disconnect() }

    private fun part(spec: PartSpec, encoded: String): EncryptedPart {
        val key = Base64.decode(encoded, Base64.NO_WRAP)
        return try {
            EncryptedPart(key, UUID.fromString(spec.owner), UUID.fromString(spec.version),
                spec.total, spec.partSize, spec.segment, spec.number)
        } finally { key.fill(0) }
    }

    private fun connection(signed: String): HttpsURLConnection {
        val url = URL(signed)
        require(url.protocol == "https" && url.host == "s3.eu-central-003.backblazeb2.com"
            && url.port == -1 && url.userInfo == null && url.path.startsWith("/project-cloud/uploads/"))
        return (url.openConnection() as HttpsURLConnection).apply {
            active = this
            instanceFollowRedirects = false
            connectTimeout = 30000
            readTimeout = 60000
            useCaches = false
            setRequestProperty("Accept-Encoding", "identity")
        }
    }

    fun upload(source: String, spec: PartSpec, dek: String, signed: String): String {
        val frame = part(spec, dek)
        val uri = Uri.parse(source)
        require(uri.scheme == "content" || uri.scheme == "file")
        val request = connection(signed)
        try {
            request.requestMethod = "PUT"
            request.doOutput = true
            request.setFixedLengthStreamingMode(frame.storedLength)
            requireNotNull(context.contentResolver.openAssetFileDescriptor(uri, "r")).use { fd ->
                fd.createInputStream().use { input ->
                    require(fd.length < 0 || fd.length == spec.total)
                    input.channel.position(fd.startOffset + frame.offset)
                    frame.encrypt(input, request.outputStream)
                }
            }
            check(request.responseCode == 200) { "Part upload failed (${request.responseCode})" }
            return requireNotNull(request.getHeaderField("ETag"))
        } finally { request.disconnect()
            active = null }
    }
    fun download(spec: PartSpec, dek: String, signed: String, stage: File) {
        val frame = part(spec, dek)
        val request = connection(signed)
        try {
            val last = frame.storedOffset + frame.storedLength - 1
            request.setRequestProperty("Range", "bytes=${frame.storedOffset}-$last")
            check(request.responseCode == 206)
            check(request.getHeaderField("Content-Range")?.startsWith("bytes ${frame.storedOffset}-$last/") == true)
            check(request.getHeaderFieldLongCompat("Content-Length") == frame.storedLength)
            // Discard any uncommitted tail from an interrupted attempt.
            FileOutputStream(stage, true).use { output ->
                check(output.channel.size() >= frame.offset)
                output.channel.truncate(frame.offset)
                frame.decrypt(request.inputStream, output)
                output.fd.sync()
            }
        } finally {
            request.disconnect()
            active = null
        }
    }
}

private fun HttpsURLConnection.getHeaderFieldLongCompat(name: String) = getHeaderField(name)?.toLongOrNull()
