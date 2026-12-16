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
    @Volatile private var reading: HttpsURLConnection? = null
    fun stop() { active?.disconnect(); reading?.disconnect() }

    private fun part(spec: PartSpec, encoded: String): EncryptedPart {
        val key = Base64.decode(encoded, Base64.NO_WRAP)
        return try {
            EncryptedPart(key, UUID.fromString(spec.owner), UUID.fromString(spec.version),
                spec.total, spec.partSize, spec.segment, spec.number)
        } finally { key.fill(0) }
    }

    private fun connection(signed: String, spec: PartSpec): HttpsURLConnection {
        val url = URL(signed)
        require(url.protocol == "https" && url.host == "s3.eu-central-003.backblazeb2.com"
            && url.port == -1 && url.userInfo == null && (url.path.startsWith("/project-cloud/uploads/") ||
                url.path == "/project-cloud/users/${spec.owner}/objects/${spec.version}"))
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
        val request = connection(signed, spec)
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
    fun copyPart(source: org.json.JSONObject, target: org.json.JSONObject, number: Int) {
        val from = PartSpec(source, number)
        val to = PartSpec(target, number)
        require(from.owner == to.owner && from.version != to.version && from.total == to.total &&
            from.partSize == to.partSize && from.segment == to.segment)
        val input = part(from, source.getString("dek"))
        val output = part(to, target.getString("dek"))
        val get = connection(source.getString("url"), from)
        reading = get
        try {
            val last = input.storedOffset + input.storedLength - 1
            get.setRequestProperty("Range", "bytes=${input.storedOffset}-$last")
            check(get.responseCode == 206)
            check(get.getHeaderField("Content-Range")?.startsWith("bytes ${input.storedOffset}-$last/") == true)
            check(get.getHeaderFieldLongCompat("Content-Length") == input.storedLength)
            val put = connection(target.getString("url"), to)
            try {
                put.requestMethod = "PUT"
                put.doOutput = true
                put.setFixedLengthStreamingMode(output.storedLength)
                input.reencrypt(get.inputStream, output, put.outputStream)
                check(put.responseCode == 200 && put.getHeaderField("ETag") != null)
            } finally { put.disconnect() }
        } finally {
            get.disconnect()
            reading = null
            active = null
        }
    }

    fun download(spec: PartSpec, dek: String, signed: String, stage: File) {
        val frame = part(spec, dek)
        val request = connection(signed, spec)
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
