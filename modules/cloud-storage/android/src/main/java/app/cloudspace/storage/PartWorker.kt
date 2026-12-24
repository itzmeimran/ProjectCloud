package app.cloudspace.storage

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.InterruptedIOException
import java.security.MessageDigest
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

class PartWorker(private val c: Context, params: WorkerParameters) : Worker(c,params) {
    private val id = requireNotNull(inputData.getString("id"))
    private val generation = inputData.getInt("generation",0)
    private val dir = Transfers.directory(c,id)
    private lateinit var job: JSONObject
    private val transport = PartTransport(c)
    private class StorageUnavailable(val limited: Boolean = false) : java.io.IOException()
    @Volatile private var connection: HttpsURLConnection? = null

    override fun getBackgroundExecutor(): java.util.concurrent.Executor =
        if (inputData.getString("direction") == "download") Transfers.downloadExecutor else Transfers.uploadExecutor

    override fun onStopped() {
        connection?.disconnect()
        transport.stop()
    }

    private fun current() = !isStopped && Transfers.read(c,id).getInt("generation")==generation

    private fun credentials(action: String): Pair<java.net.URL, String>? {
        val account = job.getString("account")
        val session = Transfers.session
        session?.accessTokenFor(UUID.fromString(account))?.let { return session.endpoint to it }
        val grant = BackgroundTransfers.grant ?: return null
        val localUpload = job.optString("direction") == "upload" && job.has("source") && !job.has("copyFrom")
        val now = System.currentTimeMillis() / 1000
        val token = if (job.optString("direction") == "download" && !job.has("copyFrom")) {
            val queued = Transfers.queuedDownload(account, id, job.getString("version"))
            grant.forDownload(account, queued, action, now)
        } else grant.forUpload(account, localUpload, action, now)
        if (token == null) return null
        return grant.endpoint to token
    }

    private fun api(action: String, fields: JSONObject = JSONObject()): JSONObject {
        check(current())
        val (endpoint, token) = requireNotNull(credentials(action))
        require(endpoint.protocol=="https")
        val conn = if (job.getBoolean("wifi") && job.getString("state") == "running")
            UploadNetworks.wifiConnection(c, endpoint) else endpoint.openConnection() as HttpsURLConnection
        connection = conn
        try {
            conn.instanceFollowRedirects = false
            conn.requestMethod = "POST"
            conn.setRequestProperty("Authorization","Bearer "+token)
            conn.setRequestProperty("Content-Type","application/json")
            conn.connectTimeout = 20000
            conn.readTimeout = 90000
            conn.doOutput = true
            val version = if (action == "read" && job.has("copyFrom")) "copyFrom" else "version"
            fields.put("action",action).put("version",job.getString(version))
            conn.outputStream.use { it.write(fields.toString().toByteArray()) }
            val code = conn.responseCode
            if (code == 503) {
                val limited = runCatching {
                    conn.errorStream?.bufferedReader()?.use {
                        JSONObject(it.readText()).optString("code") == "storage_limit"
                    } == true
                }.getOrDefault(false)
                throw StorageUnavailable(limited)
            }
            if (code == 409 || code == 429 || code in 500..599) throw StorageUnavailable()
            check(code == 200)
            return JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
        } finally {
            conn.disconnect()
            connection = null
        }
    }

    private fun digest(input: InputStream): Pair<Long,String> {
        val sha = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(128*1024)
        var total = 0L
        input.use {
            while (true) {
                if (isStopped) throw InterruptedIOException()
                val read = it.read(buffer)
                if (read<0) break
                sha.update(buffer,0,read)
                total += read
            }
        }
        buffer.fill(0)
        return total to sha.digest().joinToString("") { "%02x".format(it) }
    }

    override fun doWork(): Result {
        job = Transfers.read(c,id)
        if (!current()) return Result.success()
        if (!Transfers.acquire(id)) return Result.retry()
        try {
            val uploading = job.getString("direction")=="upload"
            val state = job.getString("state")
            if (state=="cancelling" || state=="paused") {
                if (uploading && job.optBoolean("requested")) {
                    val remote = api("status").getString("status")
                    if (remote=="complete") job.put("state","complete")
                    else if (remote !in listOf("failed","cancelled","missing"))
                        api(if (state=="paused") "pause" else "cancel")
                }
                if (job.getString("state")=="cancelling") {
                    for (name in listOf("content.partial","content")) {
                        val file = File(dir,name)
                        check(!file.exists() || file.delete())
                    }
                    job.put("state","cancelled")
                }
                Transfers.checkpoint(c,id,job)
                return Result.success()
            }
            if (state!="running" || job.optBoolean("queued")) return Result.success()
            if (uploading && Transfers.deferBackup(c,id,job)) return Result.success()
            val account=job.getString("account")
            val constrained=uploading && !job.optBoolean("verifying")
            val cap=constrained && !UploadBudget.available(c,account)
            if (constrained && (UploadBudget.low(c,account) || (cap && !UploadNetworks.available(c,true)))) {
                Transfers.next(c,id,job,120L)
                return Result.success()
            }
            transport.wifiOnly = job.getBoolean("wifi") || cap
            if (!UploadNetworks.available(c, transport.wifiOnly)) return Result.retry()
            if (credentials(if (uploading) "status" else "read") == null) {
                if (uploading && !job.optBoolean("waitingSession"))
                    Transfers.checkpoint(c, id, job.put("waitingSession", true))
                return Result.retry()
            }
            if (uploading && job.optBoolean("waitingSession") &&
                !Transfers.checkpoint(c, id, job.put("waitingSession", false))) return Result.success()
            job.remove("retryAt")
            job.remove("storageLimit")
            if (job.remove("storageRetry") != null && !Transfers.checkpoint(c,id,job)) return Result.success()
            Transfers.notifyProgress(c, id, generation, job.getLong("done"))
            if (uploading) {
                transport.combine = !transport.wifiOnly && !job.optBoolean("verifying") &&
                    Transfers.multipath(c, job.getString("account"))
                if (transport.combine) UploadNetworks.acquire(c)
                try { upload() } finally { if (transport.combine) UploadNetworks.release(c) }
            } else download()
            val delay = if (job.optBoolean("waitingMatch")) 15L
            else if (job.optBoolean("verifying") && job.getString("state") == "running") {
                minOf(30L, maxOf(1L, 2 * job.optLong("verifyDelay"))).also { job.put("verifyDelay", it) }
            } else 0L
            Transfers.next(c,id,job,delay)
            return Result.success()
        } catch (failure: Exception) {
            if (!current()) return Result.success()
            if (failure is BudgetExceeded) {
                val saved=Transfers.read(c,id)
                if(saved.getInt("generation")==generation)Transfers.next(c,id,saved,30L)
                return Result.success()
            }
            // A lost route is not a failed file. Start a new constrained attempt
            // from disk, including pendingPut, without exhausting the file budget.
            if (job.optString("direction") == "upload" && job.optString("state") == "running" &&
                (failure is UploadOffline || failure is java.net.SocketException ||
                    failure is java.net.SocketTimeoutException || failure is java.net.UnknownHostException ||
                    failure is java.io.EOFException || !UploadNetworks.available(c, job.getBoolean("wifi")))) {
                val saved = Transfers.read(c, id)
                if (saved.getInt("generation") == generation) {
                    val delay = (saved.optLong("networkDelay") * 2).coerceIn(2L, 60L)
                    Transfers.next(c, id, saved.put("networkDelay", delay), delay)
                }
                return Result.success()
            }
            if (failure is StorageUnavailable && job.optString("state") == "running" &&
                job.optString("direction") == "upload") {
                // Persist only the retry reason. Keep the last durable cursor unchanged.
                val saved = Transfers.read(c,id)
                if (saved.getInt("generation") != generation) return Result.success()
                saved.put("storageRetry", true)
                if (failure.limited) {
                    // Leave the queue and its reservation intact. A manual pause/resume
                    // can also wake this job after the operator raises the limit.
                    Transfers.next(c,id,saved.put("storageLimit",true),900L)
                    return Result.success()
                }
                if (runAttemptCount < 8)
                    saved.put("retryAt", System.currentTimeMillis() + 10000L * (1L shl runAttemptCount))
                Transfers.checkpoint(c,id,saved)
            }
            if (runAttemptCount<8 || job.getString("state")!="running") return Result.retry()
            // A lost response can leave a reservation or even a verified file on the server.
            if (job.getString("direction") == "upload" && job.optBoolean("requested")) {
                try {
                    when (api("status").getString("status")) {
                        "complete" -> {
                            job.put("state","complete").put("verifying",false)
                            Transfers.checkpoint(c,id,job)
                            return Result.success()
                        }
                        "queued","running","paused" -> api("cancel")
                        "missing","failed","cancelled" -> Unit
                        else -> return Result.retry()
                    }
                } catch (_: Exception) {
                    return Result.retry()
                }
            }
            job.put("state","failed")
            Transfers.checkpoint(c,id,job)
            return Result.failure()
        } finally { Transfers.release(id) }
    }

    private fun stageUpload() {
        if (!Transfers.checkpoint(c, id, job)) return
        val result = api("stage")
        when (result.optString("status")) {
            "complete" -> {
                job.put("state", "complete").put("verifying", false)
                    .put("done", job.getLong("total")).put("speed", 0).remove("etaSeconds")
                return
            }
            "failed" -> {
                job.put("state", "failed").put("verifying", false)
                return
            }
        }
        check(result.optBoolean("verifying"))
        job.put("verifying", true).put("speed", 0)
        if (Transfers.checkpoint(c, id, job))
            Transfers.publishProgress(id, job, job.getLong("done"), 0)
    }

    private fun upload() {
        job.remove("waitingMatch")
        // The original grant can expire immediately after an external share.
        // Always read the committed snapshot when one exists.
        val input = UploadInput.staged(dir, job)?.let { Uri.fromFile(it) }
            ?: if (job.has("source")) Uri.parse(job.getString("source")) else null
        if (job.optBoolean("retryUpload")) {
            if (job.optBoolean("requested")) {
                when (api("status").getString("status")) {
                    "failed","cancelled","missing" -> {
                        job.put("version",UUID.randomUUID().toString()).put("next",1).put("done",0)
                            .put("reserved",false).put("requested",false).put("verifying",false)
                        job.remove("pendingPut")
                        job.remove("pendingVerification")
                        if (!job.has("localInput")) job.remove("sourceDigest")
                        job.remove("capturedAt")
                        job.remove("verifyDelay")
                    }
                    "complete" -> {
                        job.put("state","complete").put("verifying",false)
                        return
                    }
                    "queued","running","paused" -> Unit
                    else -> error("Unknown upload state")
                }
            }
            job.remove("retryUpload")
            check(Transfers.checkpoint(c,id,job))
        }
        val fresh = !job.optBoolean("reserved") && !job.optBoolean("requested")
        // A lease contains a signed URL and key. Keep it only in this invocation.
        var firstLease: JSONObject? = null
        if (!job.optBoolean("reserved")) {
            // A pause can arrive after the server committed reserve but before its reply.
            if (job.optBoolean("requested") && api("status").getString("status")=="paused") {
                api("resume")
            }
            val (total,sha) = if (job.has("sourceDigest")) {
                job.getLong("total") to job.getString("sourceDigest")
            } else if (job.has("copyFrom")) {
                val source = api("read")
                check(source.getString("owner") == job.optString("copyOwner", job.getString("account")))
                job.put("partSize", source.getInt("partSize")).put("segment", source.getInt("segment"))
                source.getLong("total") to source.getString("sha256")
            } else {
                val source = requireNotNull(input)
                try {
                    digest(c.contentResolver.openInputStream(source) ?: throw java.io.FileNotFoundException())
                } catch (failure: Exception) {
                    // A missing picker cache file or revoked URI grant must not
                    // hold a slot through eight retries ahead of readable files.
                    if (!sourceUnavailable(job, failure)) throw failure
                    job.put("state", "failed").put("sourceUnavailable", true)
                    return
                }
            }
            val fields = JSONObject().put("total",total).put("sha256",sha).put("protocol","staged-v1")
            if (fresh && job.getInt("next") == 1) fields.put("firstPart", true)
            if (job.has("backupVersion")) fields.put("backup", true)
            for (k in listOf("parent","name","kind","partSize","segment")) fields.put(k,job.get(k))
            if (!job.has("capturedAt") && job.has("source")) {
                val captured = captureTime(c, requireNotNull(input), job.getString("kind"))
                job.put("capturedAt", captured ?: JSONObject.NULL)
            }
            if (!job.isNull("capturedAt")) fields.put("capturedAt", job.getLong("capturedAt"))
            job.put("requested",true).put("total",total).put("sourceDigest",sha)
            check(Transfers.checkpoint(c,id,job))
            val manifest = api("reserve",fields)
            if (job.has("backupVersion")) {
                if (manifest.optBoolean("pending")) {
                    // Another upload is still unverified. Do not mark it complete.
                    job.put("requested", false).put("waitingMatch", true)
                    return
                }
                if (manifest.has("name")) job.put("name", manifest.getString("name"))
                if (manifest.has("existing")) {
                    job.put("version", UUID.fromString(manifest.getString("existing")).toString())
                        .put("parent", manifest.get("parent")).put("kind", manifest.getString("kind"))
                        .put("state", "complete").put("requested", false).put("alreadyBackedUp", true)
                        .put("done", total).put("speed", 0)
                    return
                }
            }
            job.put("reserved",true).put("total",total).put("count",manifest.getInt("count"))
            if (fresh && manifest.optBoolean("staged") && manifest.has("url") && manifest.has("dek"))
                firstLease = manifest
            check(Transfers.checkpoint(c,id,job))
        }
        // A new reservation already authorizes part one. Reconcile every
        // subsequent attempt, including a lost reservation response.
        val state = if (fresh) null else api("status")
        when (state?.getString("status")) {
            "complete" -> {
                job.put("state","complete").put("verifying",false)
                return
            }
            "paused" -> api("resume")
            "failed","cancelled","missing" -> {
                job.put("state","failed")
                return
            }
        }
        if (state?.optBoolean("verifying") == true) {
            job.put("verifying",true)
            return
        }
        val n = job.getInt("next")
        if (n>job.getInt("count")) {
            stageUpload()
            return
        }
        // A lost PUT response leaves the local cursor behind the provider.
        if (job.optBoolean("pendingPut")) {
            if (job.optBoolean("pendingVerification")) {
                // The provider already acknowledged the PUT. Recheck the same part
                // before considering a new upload, even across a connection loss.
                try {
                    check(api("verifyPart",JSONObject().put("number",n)).getBoolean("verified"))
                } catch (e: StorageUnavailable) {
                    if (!e.limited) {
                        job.remove("pendingVerification")
                        Transfers.checkpoint(c,id,job)
                    }
                    throw e
                }
                job.remove("pendingVerification")
            }
            val receipts = api("list").getJSONArray("parts")
            if ((0 until receipts.length()).any { receipts.getInt(it)==n }) {
                job.remove("pendingPut")
                job.put("done",minOf(job.getLong("total"),n.toLong()*job.getInt("partSize")))
                    .put("next",n+1).put("speed",0).remove("etaSeconds")
                return
            }
        }
        val part = JSONObject().put("number",n)
        val lease = if (n == 1 && firstLease != null) firstLease else api("part",part)
        val staged = lease.optBoolean("staged")
        val spec = PartSpec(lease,n)
        val start = SystemClock.elapsedRealtime()
        job.put("pendingPut",true)
        check(current() && Transfers.checkpoint(c,id,job))
        val confirmed = job.getLong("done")
        var lastEvent = 0L
        var lastNotification = start
        val onProgress: (Long) -> Unit = { bytes ->
            val elapsed = maxOf(1L, SystemClock.elapsedRealtime() - start)
            val speed = (bytes - confirmed) * 1000 / elapsed
            Transfers.reportProgress(job.getString("account"), id, generation, bytes, speed)
            val now = SystemClock.elapsedRealtime()
            if (now - lastEvent >= 200 || bytes == spec.total) {
                lastEvent = now
                Transfers.publishProgress(id, job, bytes, speed)
            }
            if (now - lastNotification >= 1000) {
                lastNotification = now
                Transfers.notifyProgress(c, id, generation, bytes)
            }
        }
        try {
            if (job.has("copyFrom")) {
                val source = api("read")
                check(source.getString("version") == job.getString("copyFrom") && lease.getString("version") == job.getString("version"))
                check(source.getString("owner") == job.optString("copyOwner", job.getString("account")) && lease.getString("owner") == job.getString("account"))
                transport.copyPart(source, lease, n, staged, onProgress)
            } else {
                transport.upload(requireNotNull(input).toString(),spec,lease.getString("dek"),lease.getString("url"),staged,onProgress)
            }
            if (staged) {
                // Advance the cursor only after the server has checked and assembled this part.
                job.put("pendingVerification",true)
                if (!Transfers.checkpoint(c,id,job)) return
                check(api("verifyPart",part).getBoolean("verified"))
                job.remove("pendingVerification")
            }
        } catch (failure: Exception) {
            Transfers.publishProgress(id, job, confirmed, 0)
            Transfers.notifyProgress(c, id, generation, confirmed)
            throw failure
        }
        job.remove("pendingPut")
        progress(spec,start)
        Transfers.publishProgress(id, job, job.getLong("done"), job.getLong("speed"))
        if (n == job.getInt("count")) {
            stageUpload()
        }
    }

    private fun download() {
        val member = job.optInt("member", -1)
        val offset = job.optLong("offset")
        if (member >= 0 && member == job.getInt("members")) {
            val manifest = JSONObject(File(dir, "archive.json").readText())
            val uri = PublicDownloads.publish(c, job.getString("destination"), ::current) {
                PublicDownloads.zip(dir, manifest, it, ::current)
            }
            job.put("state","complete").put("path",uri)
            return
        }
        val n = job.getInt("next")
        val lease = api("read")
        val spec = PartSpec(lease,n)
        val stage = File(dir, if (member >= 0) "member-$member" else "content.partial")
        val ready = File(dir,"content")
        if (n>lease.getInt("count")) {
            val candidate = if (ready.exists()) ready else stage
            val (size,sha) = digest(candidate.inputStream())
            if (size!=spec.total || sha!=lease.getString("sha256")) {
                check(candidate.delete())
                job.put("next",1).put("done",offset).put("state","failed")
                return
            }
            check(current())
            if (member >= 0) {
                val next = member + 1
                if (next < job.getInt("members")) {
                    val files = JSONObject(File(dir,"archive.json").readText()).getJSONArray("members")
                    job.put("version", files.getJSONObject(next).getString("version"))
                }
                job.put("member", next).put("next", 1).put("offset", offset + size)
                return
            }
            if (job.has("destination")) {
                val uri = PublicDownloads.publish(c, job.getString("destination"), ::current) {
                    PublicDownloads.copy(candidate, it, ::current)
                }
                job.put("state","complete").put("path",uri)
                return
            }
            if (candidate==stage) check(stage.renameTo(ready))
            job.put("state","complete").put("path",ready.absolutePath)
            return
        }
        val start = SystemClock.elapsedRealtime()
        check(current())
        val meterKey = "$id:$generation"
        transport.download(spec,lease.getString("dek"),lease.getString("url"),stage) { count ->
            Transfers.downloadTraffic.record(meterKey, UploadTraffic.Route.OTHER, count, SystemClock.elapsedRealtime())
        }
        if (member < 0) job.put("total",spec.total)
        progress(spec,start)
    }

    private fun progress(spec: PartSpec, start: Long) {
        job.remove("networkDelay")
        val done = job.optLong("offset") + minOf(spec.total,spec.number.toLong()*spec.partSize)
        val bytes = done-job.getLong("done")
        val speed = bytes*1000/maxOf(1L,SystemClock.elapsedRealtime()-start)
        job.put("done",done).put("speed",speed)
            .put("etaSeconds",if (speed>0) (spec.total-done)/speed else JSONObject.NULL)
            .put("next",spec.number+1)
    }
}
