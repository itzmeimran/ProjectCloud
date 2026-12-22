package app.cloudspace.storage

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

// Only files created inside this job's private, no-backup directory are
// disposable. A picker URI or original file is never a cleanup target.
internal object UploadInput {
    private val pattern = Regex("input-[a-f0-9-]{36}\\.(ready|part)")
    private const val reserve = 64L * 1024 * 1024
    private val processStarted = System.currentTimeMillis()

    fun staged(dir: File, job: JSONObject): File? =
        job.optString("localInput").takeIf { pattern.matches(it) && it.endsWith(".ready") }?.let { File(dir, it) }

    fun sweep(dir: File, job: JSONObject?) {
        val keep = job?.optString("localInput")
        dir.listFiles()?.forEach {
            if (pattern.matches(it.name) && it.name != keep && it.lastModified() < processStarted) it.delete()
        }
    }

    fun stage(dir: File, job: JSONObject, size: Long, open: () -> InputStream) {
        check(dir.isDirectory || dir.mkdirs())
        val id = "input-" + UUID.randomUUID()
        val temp = File(dir, "$id.part")
        val ready = File(dir, "$id.ready")
        val hash = MessageDigest.getInstance("SHA-256")
        var length = 0L
        fun checkSpace(bytes: Long) {
            if (dir.usableSpace - reserve < bytes) throw IOException("Not enough free space. Use Upload a folder instead.")
        }
        try {
            checkSpace(size.coerceAtLeast(0))
            open().use { input ->
                temp.outputStream().use { out ->
                    val buffer = ByteArray(128 * 1024)
                    var nextCheck = 0L
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        check(size <= 0 || n <= size - length) { "Original size changed." }
                        if (length >= nextCheck) {
                            checkSpace(n.toLong())
                            nextCheck = length + 4 * 1024 * 1024
                        }
                        out.write(buffer, 0, n)
                        hash.update(buffer, 0, n)
                        length += n
                    }
                    out.fd.sync()
                }
            }
            val digest = hash.digest().joinToString("") { "%02x".format(it) }
            check(length > 0 && (size <= 0 || size == length)) { "Original size changed or file is empty." }
            check(!job.has("sourceDigest") || job.getString("sourceDigest") == digest) { "Original content changed." }
            check(temp.renameTo(ready))
            job.put("localInput", ready.name).put("total", length).put("sourceDigest", digest)
        } finally { temp.delete() }
    }
}

internal fun restoreSelection(rows: JSONArray, account: String, exists: (String) -> Boolean, missing: (JSONObject) -> Unit) {
    for (i in 0 until rows.length()) {
        val row = rows.getJSONObject(i)
        require(row.getString("account") == account)
        if (!exists(row.getString("intakeId"))) missing(row)
    }
}

internal fun recoverable(job: JSONObject, target: JSONObject, account: String): Boolean =
    job.optString("account") == account && job.optString("direction") == "upload" &&
        job.optString("state") == "failed" && !job.optBoolean("verifying") &&
        job.has("source") && !job.has("copyFrom") && !job.has("localInput") &&
        job.getInt("generation") == target.getInt("generation") &&
        job.getString("version") == target.getString("version") &&
        job.getString("source") == target.getString("original") &&
        job.getString("name") == target.getString("name") &&
        job.opt("parent") == target.opt("parent") &&
        (job.optLong("total") == 0L || job.getLong("total") == target.getLong("size")) &&
        (!job.optBoolean("requested") || job.has("sourceDigest"))
