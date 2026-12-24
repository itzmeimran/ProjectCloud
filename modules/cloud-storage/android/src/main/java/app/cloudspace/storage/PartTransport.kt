package app.cloudspace.storage

import android.net.Uri
import android.util.Base64
import java.io.File
import java.io.FilterOutputStream
import java.io.OutputStream
import java.io.FileOutputStream
import java.net.URL
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import android.os.SystemClock
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

class PartTransport(private val context: android.content.Context) {
    private companion object {
        val pacer = UploadPacer()
        val watchdog = Executors.newScheduledThreadPool(2)
    }
    internal var wifiOnly = false
    internal var combine = false
    private var route: android.net.Network? = null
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

    private fun connection(signed: String, spec: PartSpec, writing: Boolean = false, staged: Boolean = false): HttpsURLConnection {
        val url = URL(signed)
        val owner = UUID.fromString(spec.owner)
        val version = UUID.fromString(spec.version)
        if (staged) {
            require(writing)
            BucketUrl.requireStagedPart(url, owner, version, spec.number)
        } else {
            BucketUrl.requireFile(url, owner, version, writing)
        }
        val request = if (writing) {
            val (connection, path) = UploadNetworks.open(context, url, wifiOnly, combine)
            route = path
            connection
        } else url.openConnection() as HttpsURLConnection
        return request.apply {
            active = this
            instanceFollowRedirects = false
            connectTimeout = 30000
            readTimeout = 60000
            useCaches = false
            setRequestProperty("Accept-Encoding", "identity")
        }
    }

    // A socket write has no HttpsURLConnection read timeout. Also interrupt
    // an in-flight PUT when its bound network loses validation.
    private fun <T> send(request: HttpsURLConnection, progress: (Long) -> Unit,
                         body: ((Long) -> Unit) -> T): T {
        val path = route
        val started=SystemClock.elapsedRealtime()
        val lastWrite = AtomicLong(started)
        var first=-1L
        var sent=0L
        val guard = watchdog.scheduleWithFixedDelay({
            if (SystemClock.elapsedRealtime() - lastWrite.get() > 90_000 ||
                path != null && !UploadNetworks.stillUsable(context, path, wifiOnly)) request.disconnect()
        }, 3, 3, TimeUnit.SECONDS)
        var failed = false
        try {
            return body { bytes ->
                lastWrite.set(SystemClock.elapsedRealtime())
                if(first<0) first=bytes
                sent=bytes-first
                progress(bytes)
            }
        } catch (e: IOException) {
            failed = true
            throw e
        } finally {
            guard.cancel(false)
            if(!failed) UploadNetworks.sample(path,sent,SystemClock.elapsedRealtime()-started)
            UploadNetworks.finish(path, failed)
            request.disconnect()
            active = null
        }
    }

    private fun progressStream(body: OutputStream, frame: EncryptedPart, account: String, progress: (Long) -> Unit) =
        object : FilterOutputStream(body) {
            private val network = UploadNetworks.route(context, route)
            private fun pace(count: Int) {
                // Unknown/VPN routes may be metered. Only exempt confirmed Wi-Fi.
                if (network == UploadTraffic.Route.WIFI) return
                if (!UploadBudget.allow(context,account,count)) throw BudgetExceeded()
                val delay = pacer.reserve(account, SystemClock.elapsedRealtime(), count, Transfers.rate(context,account))
                if (delay > 0) Thread.sleep(delay)
            }
            private var written = 0L
            private fun advance(count: Int) {
                UploadNetworks.traffic.record(account, network, count, SystemClock.elapsedRealtime())
                written += count
                progress(frame.offset + written * frame.length / frame.storedLength)
            }

            override fun write(bytes: ByteArray, offset: Int, length: Int) {
                var position = offset
                val end = offset + length
                while (position < end) {
                    val count = minOf(64 * 1024, end - position)
                    pace(count)
                    out.write(bytes, position, count)
                    advance(count)
                    position += count
                }
            }

            override fun write(value: Int) {
                pace(1)
                out.write(value)
                advance(1)
            }
        }

    fun upload(source: String, spec: PartSpec, dek: String, signed: String, staged: Boolean, progress: (Long) -> Unit): String {
        val frame = part(spec, dek)
        val uri = Uri.parse(source)
        require(uri.scheme == "content" || uri.scheme == "file")
        val request = connection(signed, spec, writing = true, staged = staged)
        return send(request, progress) { report ->
            request.requestMethod = "PUT"
            request.doOutput = true
            request.setFixedLengthStreamingMode(frame.storedLength)
            requireNotNull(context.contentResolver.openAssetFileDescriptor(uri, "r")).use { fd ->
                fd.createInputStream().use { input ->
                    require(fd.length < 0 || fd.length == spec.total)
                    input.channel.position(fd.startOffset + frame.offset)
                    frame.encrypt(input, progressStream(request.outputStream, frame, spec.owner, report))
                }
            }
            check(request.responseCode == 200) { "Part upload failed (${request.responseCode})" }
            requireNotNull(request.getHeaderField("ETag"))
        }
    }
    fun copyPart(source: org.json.JSONObject, target: org.json.JSONObject, number: Int, staged: Boolean, progress: (Long) -> Unit) {
        val from = PartSpec(source, number)
        val to = PartSpec(target, number)
        require(from.version != to.version && from.total == to.total &&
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
            val put = connection(target.getString("url"), to, writing = true, staged = staged)
            send(put, progress) { report ->
                put.requestMethod = "PUT"
                put.doOutput = true
                put.setFixedLengthStreamingMode(output.storedLength)
                input.reencrypt(get.inputStream, output, progressStream(put.outputStream, output, to.owner, report))
                check(put.responseCode == 200 && put.getHeaderField("ETag") != null)
            }
        } finally {
            get.disconnect()
            reading = null
            active = null
        }
    }

    internal fun readPart(spec: PartSpec, dek: String, signed: String, sink: OutputStream) {
        val frame = part(spec, dek)
        val request = connection(signed, spec)
        try {
            val end = frame.storedOffset + frame.storedLength - 1
            request.setRequestProperty("Range", "bytes=${frame.storedOffset}-$end")
            check(request.responseCode == 206)
            check(request.getHeaderField("Content-Range")?.startsWith("bytes ${frame.storedOffset}-$end/") == true)
            check(request.getHeaderFieldLongCompat("Content-Length") == frame.storedLength)
            request.inputStream.use { frame.decrypt(it, sink) }
        } finally { request.disconnect(); active = null }
    }

    fun download(spec: PartSpec, dek: String, signed: String, stage: File, received: (Int) -> Unit) {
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
                val input = object : java.io.FilterInputStream(request.inputStream) {
                    override fun read(): Int = super.read().also { if (it >= 0) received(1) }
                    override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
                        super.read(buffer, offset, length).also { if (it > 0) received(it) }
                }
                frame.decrypt(input, output)
                output.fd.sync()
            }
        } finally {
            request.disconnect()
            active = null
        }
    }
}

private fun HttpsURLConnection.getHeaderFieldLongCompat(name: String) = getHeaderField(name)?.toLongOrNull()
