package app.cloudspace.sharingfixture

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.util.Base64
import app.cloudspace.storage.EncryptedPart
import app.cloudspace.storage.PartTransport
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.net.URLStreamHandler
import java.security.SecureRandom
import java.security.cert.Certificate
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

class Fixture : Application()
class SharingSmoke : Activity() {
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        Thread {
            val result = runCatching { verifyCopy() }
            File(filesDir, "sharing-result").writeText(result.fold({ "PASS" }, { "FAIL " + it.javaClass.simpleName + " " + it.message }))
            finish()
        }.start()
    }

    private fun verifyCopy() {
        val payload = ByteArray(100_003).also(SecureRandom()::nextBytes)
        val owners = List(2) { UUID.randomUUID() }
        val versions = List(2) { UUID.randomUUID() }
        val keys = List(2) { ByteArray(32).also(SecureRandom()::nextBytes) }
        val partSize = 5 * 1024 * 1024
        val frames = owners.indices.map { EncryptedPart(keys[it], owners[it], versions[it], payload.size.toLong(), partSize, 65536, 1) }
        val original = ByteArrayOutputStream()
        frames[0].encrypt(payload.inputStream(), original)
        val copy = ByteArrayOutputStream()
        URL.setURLStreamHandlerFactory { scheme ->
            if (scheme != "https") null else object : URLStreamHandler() {
                override fun openConnection(url: URL) = object : HttpsURLConnection(url) {
                    override fun connect() {}
                    override fun disconnect() {}
                    override fun usingProxy() = false
                    override fun getCipherSuite() = "fixture"
                    override fun getLocalCertificates(): Array<Certificate>? = null
                    override fun getServerCertificates(): Array<Certificate> = emptyArray()
                    override fun getOutputStream() = copy
                    override fun getInputStream() = original.toByteArray().inputStream()
                    override fun getResponseCode() = if (requestMethod == "PUT") 200 else 206
                    override fun getHeaderField(name: String): String? = when(name) {
                        "Content-Range" -> "bytes 0-" + (original.size()-1) + "/" + original.size()
                        "Content-Length" -> original.size().toString()
                        "ETag" -> "fixture"
                        else -> null
                    }
                }
            }
        }
        val grants = owners.indices.map {
            val path = if (it == 0) "${owners[it]}/shared.bin" else "${owners[it]}/.projectcloud/uploads/${versions[it]}"
            JSONObject().put("owner",owners[it]).put("version",versions[it]).put("total",payload.size)
                .put("partSize",partSize).put("segment",65536).put("dek",Base64.encodeToString(keys[it],Base64.NO_WRAP))
                .put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/$path")
        }
        PartTransport(this).copyPart(grants[0],grants[1],1)
        val recovered = ByteArrayOutputStream()
        frames[1].decrypt(copy.toByteArray().inputStream(),recovered)
        check(recovered.toByteArray().contentEquals(payload))
        check(!copy.toByteArray().contentEquals(original.toByteArray()))
    }
}
