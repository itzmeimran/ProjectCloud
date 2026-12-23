package app.cloudspace.storage

import android.content.Context
import android.net.Uri
import java.io.OutputStream
import java.security.MessageDigest
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

// Only a complete successful read can qualify a local copy for Android's Trash dialog.
internal class BackupCheck(private val context: Context, private val owner: String) {
    private fun token() = requireNotNull(Transfers.session?.accessTokenFor(UUID.fromString(owner)))
    private fun manifest(version: String): JSONObject {
        val url = requireNotNull(Transfers.session).endpoint
        require(url.protocol == "https")
        val connection = url.openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            connection.doOutput = true
            connection.setRequestProperty("Authorization", "Bearer " + token())
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use { it.write(JSONObject().put("action", "read").put("version",version).toString().toByteArray()) }
            check(connection.responseCode == 200)
            return JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).also {
                check(it.getString("owner") == owner && it.getString("version") == version)
            }
        } finally { connection.disconnect() }
    }

    fun verify(id: String): Uri {
        token()
        val job = Transfers.read(context, UUID.fromString(id).toString())
        require(job.getString("account") == owner && job.getString("state") == "complete" &&
            job.getString("direction") == "upload" && job.has("backupVersion"))
        val uri = Uri.parse(job.getString("source"))
        require(uri.scheme == "content")
        val version = job.getString("version")
        val lease = manifest(version)
        val size = lease.getLong("total")
        require(size > 0 && size == job.getLong("total") && lease.getInt("count") > 0)
        val hash = MessageDigest.getInstance("SHA-256")
        var bytes = 0L
        val sink = object : OutputStream() {
            override fun write(value: Int) { hash.update(value.toByte()); bytes++ }
            override fun write(data: ByteArray, off: Int, len: Int) { hash.update(data,off,len); bytes += len }
        }
        val transport = PartTransport(context)
        for (n in 1..lease.getInt("count")) {
            token()
            transport.readPart(PartSpec(lease,n),lease.getString("dek"),lease.getString("url"),sink)
        }
        val remote = hash.digest()
        check(bytes == size && remote.joinToString("") { "%02x".format(it) } == lease.getString("sha256"))
        bytes = 0L
        requireNotNull(context.contentResolver.openInputStream(uri)).use { it.copyTo(sink, 128*1024) }
        check(bytes == size && remote.contentEquals(hash.digest()))
        token()
        return uri
    }
}
