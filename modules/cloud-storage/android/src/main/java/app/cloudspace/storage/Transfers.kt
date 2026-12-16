package app.cloudspace.storage

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.util.AtomicFile
import androidx.work.*
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit

interface StorageSession {
    val endpoint: URL
    fun accessTokenFor(account: UUID): String?
}

object Transfers {
    @Volatile var session: StorageSession? = null
    @Volatile var maxConcurrent = 2
    private val running = mutableSetOf<String>()

    @Synchronized internal fun acquire(id: String) =
        running.size < maxConcurrent.coerceIn(1, 4) && running.add(id)
    @Synchronized internal fun release(id: String) { running.remove(id) }

    internal fun directory(c: Context, id: String) =
        File(c.noBackupFilesDir, "transfers/" + UUID.fromString(id))

    private fun record(c: Context, id: String) = AtomicFile(File(directory(c,id), "job.json"))

    @Synchronized internal fun read(c: Context, id: String) =
        JSONObject(record(c,id).readFully().toString(Charsets.UTF_8))

    private fun save(c: Context, id: String, job: JSONObject) {
        val file = record(c,id)
        val stream = file.startWrite()
        try {
            stream.write(job.toString().toByteArray())
            file.finishWrite(stream)
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
    }

    @Synchronized fun enqueue(c: Context, json: String): String {
        val input = JSONObject(json)
        val id = UUID.randomUUID().toString()
        val direction = input.getString("direction")
        require(direction == "upload" || direction == "download")
        val account = UUID.fromString(input.getString("account")).toString()
        val version = if (direction == "upload") id else UUID.fromString(input.getString("version")).toString()
        val job = JSONObject().put("account",account).put("direction",direction).put("version",version)
            .put("wifi",input.optBoolean("wifi")).put("state","running").put("generation",1)
            .put("next",1).put("done",0).put("total",0)
        if (direction == "upload") {
            if (input.has("copyFrom")) {
                job.put("copyFrom", UUID.fromString(input.getString("copyFrom")).toString())
            } else {
                val source = Uri.parse(input.getString("source"))
                require(source.scheme == "file" || source.scheme == "content")
                if (source.scheme == "content") {
                    c.contentResolver.takePersistableUriPermission(source, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                job.put("source",source.toString())
            }
            job.put("name",input.getString("name"))
                .put("kind",input.getString("kind")).put("parent",input.opt("parent") ?: JSONObject.NULL)
                .put("partSize",input.optInt("partSize",32 * 1048576))
                .put("segment",input.optInt("segment",1048576))
        }
        directory(c,id).mkdirs()
        save(c,id,job)
        schedule(c,id,job,ExistingWorkPolicy.REPLACE)
        return id
    }

    fun status(c: Context, id: String): String {
        val job = read(c,id)
        // Report current constraints without persisting stale connectivity across restarts.
        if (job.getString("state") == "running") {
            val manager = c.getSystemService(ConnectivityManager::class.java)
            val network = manager?.getNetworkCapabilities(manager.activeNetwork)
            when {
                network == null || !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ||
                    !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ->
                    job.put("waitingFor", "network")
                job.getBoolean("wifi") && (!network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                    !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) ->
                    job.put("waitingFor", "wifi")
            }
        }
        return job.toString()
    }

    fun list(c: Context, account: String): List<String> =
        File(c.noBackupFilesDir,"transfers").listFiles().orEmpty().mapNotNull { dir ->
            val job = runCatching { read(c,dir.name) }.getOrNull() ?: return@mapNotNull null
            if (job.optString("account") != account) return@mapNotNull null
            // A crash can persist job.json before WorkManager commits the request.
            // KEEP preserves any existing chain, including its backoff and constraints.
            if (job.optString("state") in listOf("running", "cancelling"))
                schedule(c, dir.name, job, ExistingWorkPolicy.KEEP)
            dir.name
        }

    @Synchronized fun command(c: Context, id: String, action: String) {
        val job = read(c,id)
        require(job.getString("state") !in listOf("complete","cancelled"))
        val state = when (action) {
            "pause" -> "paused"
            "cancel" -> "cancelling"
            "resume","retry" -> "running"
            else -> error("Invalid command")
        }
        if (job.getString("state")=="cancelling") require(state=="cancelling")
        if (state=="running" && job.getString("state")=="failed" && job.getString("direction")=="upload")
            job.put("retryUpload",true)
        job.put("state",state).put("generation",job.getInt("generation")+1)
        job.put("speed",0).remove("etaSeconds")
        save(c,id,job)
        schedule(c,id,job,ExistingWorkPolicy.REPLACE)
    }

    @Synchronized internal fun checkpoint(c: Context, id: String, job: JSONObject): Boolean {
        if (read(c,id).getInt("generation") != job.getInt("generation")) return false
        save(c,id,job)
        return true
    }

    @Synchronized internal fun next(c: Context, id: String, job: JSONObject, delay: Long = 0) {
        if (checkpoint(c,id,job) && job.getString("state")=="running")
            schedule(c,id,job,ExistingWorkPolicy.APPEND_OR_REPLACE,delay)
    }

    private fun schedule(c: Context, id: String, job: JSONObject, policy: ExistingWorkPolicy, delay: Long = 0) {
        val network = if (job.getBoolean("wifi") && job.getString("state")=="running")
            NetworkType.UNMETERED else NetworkType.CONNECTED
        val work = OneTimeWorkRequestBuilder<PartWorker>()
            .setInputData(workDataOf("id" to id, "generation" to job.getInt("generation")))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(network).build())
            .setInitialDelay(delay,TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,10,TimeUnit.SECONDS).build()
        WorkManager.getInstance(c).enqueueUniqueWork("cloud-storage-"+id,policy,work).result.get()
    }
}
