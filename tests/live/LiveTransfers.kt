package app.cloudspace.live

import android.app.Activity
import android.app.Application
import android.net.Uri
import android.os.Bundle
import app.cloudspace.storage.StorageSession
import app.cloudspace.storage.Transfers
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import app.projectcloud.media.SeekableStorageSource
import android.util.Base64
import javax.net.ssl.HttpsURLConnection
import java.net.URL
import java.util.UUID
import org.json.JSONObject

// Installed only on the disposable emulator. Credentials arrive in private storage via stdin.
class LiveApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Transfers.session = object : StorageSession {
            override val endpoint = URL("https://eoneamhdbajbgvetxdav.supabase.co/functions/v1/cloud-storage")
            override fun accessTokenFor(account: UUID): String? {
                val f = File(filesDir, "session")
                if (!f.isFile) return null
                val session = JSONObject(f.readText())
                return if (account.toString() == session.getString("owner")) session.getString("token") else null
            }
        }
    }
}

class LiveTransfers : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        Thread {
            val bytes = intent.getLongExtra("bytes", 32769)
            require(bytes in listOf(32769L, 1000000000L, 10000000000L))
            val dir = File(filesDir, bytes.toString()).apply { mkdirs() }
            val result = File(dir, "result")
            try {
                val owner = JSONObject(File(filesDir, "session").readText()).getString("owner")
                val source = File(dir, "payload")
                // Deterministic fixture, independently verified after download.
                if (!source.exists()) {
                    RandomAccessFile(source, "rw").use { out ->
                        out.setLength(bytes)
                        for (offset in listOf(0L, bytes / 2, bytes - 1024)) {
                            out.seek(offset)
                            out.write(ByteArray(1024) { ((it + offset) % 251).toByte() })
                        }
                    }
                }
                fun runJob(stage: String, request: JSONObject): String {
                    val marker = File(dir, stage)
                    val id = if (marker.exists()) marker.readText() else
                        Transfers.enqueue(applicationContext, request.put("account",owner).put("wifi",false).toString())
                            .also { marker.writeText(it) }
                    repeat(14400) {
                        val job = JSONObject(Transfers.status(applicationContext,id))
                        when (job.getString("state")) {
                            "complete" -> return job.getString("version")
                            "failed", "cancelled" -> error(stage)
                        }
                        Thread.sleep(1500)
                    }
                    error(stage)
                }
                fun upload(label: String) = JSONObject().put("direction","upload").put("kind","other")
                    .put("name","qa-" + bytes + "-" + label + "-" + owner + ".bin")
                val original = runJob("upload",upload("original").put("source",Uri.fromFile(source).toString()))
                val target = if (bytes == 32769L) {
                    runJob("copy",upload("copy").put("copyFrom",original)).also { check(it != original) }
                } else original
                verifyRanges(owner, target, source)
                File(dir, "ranges").writeText("PASS")
                runJob("download",JSONObject().put("direction","download").put("version",target))
                val downloadId = File(dir,"download").readText()
                val downloaded = File(noBackupFilesDir,"transfers/$downloadId/content")
                check(downloaded.length() == bytes && digest(downloaded).contentEquals(digest(source)))
                result.writeText("PASS")
            } catch (e: Exception) {
                result.writeText("FAILED " + e.javaClass.simpleName)
            }
        }.start()
    }

    private fun digest(file: File): ByteArray {
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val block = ByteArray(1048576)
            while (true) {
                val count = input.read(block)
                if (count < 0) break
                hash.update(block, 0, count)
            }
        }
        return hash.digest()
    }

    private fun verifyRanges(account: String, target: String, file: File) {
        val owner = UUID.fromString(account)
        val session = requireNotNull(Transfers.session)
        fun grant(): JSONObject {
            val conn = session.endpoint.openConnection() as HttpsURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.requestMethod = "POST"
                conn.connectTimeout = 20000
                conn.readTimeout = 45000
                conn.doOutput = true
                conn.setRequestProperty("Authorization", "Bearer " + requireNotNull(session.accessTokenFor(owner)))
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(JSONObject().put("action","read").put("version",target).toString().toByteArray()) }
                return JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).also {
                    check(it.getString("owner") == account && it.getString("version") == target)
                }
            } finally { conn.disconnect() }
        }
        var current = grant()
        val key = Base64.decode(current.getString("dek"),Base64.DEFAULT)
        val reader = SeekableStorageSource(owner, UUID.fromString(target), file.length(),
            current.getInt("partSize"), current.getInt("segment"), key,
            { check(session.accessTokenFor(owner) != null) }) { renew ->
            if (renew) current = grant()
            URL(current.getString("url"))
        }
        key.fill(0)
        reader.use {
            RandomAccessFile(file,"r").use { input ->
                for (offset in listOf(0L, file.length()-1024, file.length()/2)) {
                    val expected = ByteArray(100)
                    input.seek(offset)
                    input.readFully(expected)
                    val actual = ByteArray(100)
                    check(reader.readAt(offset, actual, 0, 100) == 100 && actual.contentEquals(expected))
                }
            }
        }
    }
}
