package app.cloudspace.bgsmoke

import android.app.Activity
import android.app.Application
import android.net.Uri
import android.os.Bundle
import app.cloudspace.smoke.Reply
import app.cloudspace.smoke.account
import app.cloudspace.smoke.size
import app.cloudspace.storage.BackgroundTransfers
import app.cloudspace.storage.StorageSession
import app.cloudspace.storage.Transfers
import java.io.File
import java.net.URL
import java.net.URLStreamHandler
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private val hidden = CountDownLatch(1)

// All HTTPS requests go to the in-process synthetic object store. Hold the
// first response until the activity stops and loses its interactive session.
class Fixture : Application() {
    override fun onCreate() {
        super.onCreate()
        URL.setURLStreamHandlerFactory { scheme ->
            if (scheme != "https") null else object : URLStreamHandler() {
                override fun openConnection(url: URL) = object : Reply(url, filesDir) {
                    override fun getResponseCode(): Int {
                        check(hidden.await(90, TimeUnit.SECONDS))
                        check(Transfers.session == null)
                        return super.getResponseCode()
                    }
                }
            }
        }
        BackgroundTransfers.refresh = { owner ->
            check(owner == account.toString())
            BackgroundTransfers.renew(owner, "fixture", System.currentTimeMillis() / 1000 + 600)
            File(filesDir, "renewed").writeText("ok")
        }
    }
}

class Smoke : Activity() {
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        val direction = intent.getStringExtra("direction") ?: return
        check(direction == "upload" || direction == "download")
        Transfers.session = object : StorageSession {
            override val endpoint = URL("https://test.invalid/function")
            override val expiresAtSeconds = System.currentTimeMillis() / 1000 + 60
            override fun accessTokenFor(accountId: UUID) = if (accountId == account) "fixture" else null
        }
        Thread {
            val job = JSONObject().put("account", account.toString()).put("direction", direction)
            if (direction == "upload") {
                val file = File(filesDir, "source")
                file.outputStream().use { out ->
                    repeat(4) { i -> out.write(ByteArray(size) { (i + 1).toByte() }) }
                    out.write(ByteArray(123) { 5 })
                }
                File(filesDir, "rejectedVersion").writeText("skip-fault")
                job.put("name", "sample.bin").put("kind", "other").put("source", Uri.fromFile(file).toString())
                    .put("partSize", size).put("segment", 65536)
            } else {
                File(filesDir, "hold-download").createNewFile()
                job.put("version", File(filesDir, "version").readText())
            }
            val id = Transfers.enqueue(applicationContext, job.toString())
            File(filesDir, direction + "Id").writeText(id)
        }.start()
    }

    override fun onStop() {
        Transfers.session = null
        hidden.countDown()
        super.onStop()
    }
}
