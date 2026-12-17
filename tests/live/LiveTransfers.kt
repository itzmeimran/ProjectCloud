package app.cloudspace.live

import android.app.Activity
import android.app.Application
import android.net.Uri
import android.os.Bundle
import app.cloudspace.storage.StorageSession
import app.cloudspace.storage.Transfers
import java.io.File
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
            val result = File(filesDir, "result")
            try {
                val owner = JSONObject(File(filesDir, "session").readText()).getString("owner")
                val source = File(filesDir, "payload")
                // Deterministic fixture, independently verified after download.
                source.writeBytes(ByteArray(32769) { (it % 251).toByte() })
                fun runJob(stage: String, request: JSONObject): String {
                    val marker = File(filesDir, stage)
                    val id = if (marker.exists()) marker.readText() else
                        Transfers.enqueue(applicationContext, request.put("account",owner).put("wifi",false).toString())
                            .also { marker.writeText(it) }
                    repeat(300) {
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
                    .put("name","qa-" + label + "-" + owner + ".bin")
                val original = runJob("upload",upload("original").put("source",Uri.fromFile(source).toString()))
                val copy = runJob("copy",upload("copy").put("copyFrom",original))
                check(original != copy)
                runJob("download",JSONObject().put("direction","download").put("version",copy))
                val downloadId = File(filesDir,"download").readText()
                check(File(noBackupFilesDir,"transfers/$downloadId/content").readBytes().contentEquals(source.readBytes()))
                result.writeText("PASS")
            } catch (e: Exception) {
                result.writeText("FAILED " + e.javaClass.simpleName)
            }
        }.start()
    }
}
