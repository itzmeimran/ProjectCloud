package app.cloudspace.storage

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.SystemClock
import android.util.AtomicFile
import androidx.work.*
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

interface StorageSession {
    val endpoint: URL
    val expiresAtSeconds: Long get() = 0L
    fun accessTokenFor(account: UUID): String?
}

class BackupWake(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val account = inputData.getString("account") ?: return Result.failure()
        return try { Transfers.wake(applicationContext, account); Result.success() }
        catch (_: Exception) { Result.retry() }
    }
}

object Transfers {
    private val wakes = mutableMapOf<String, Long>()
    @Synchronized internal fun wake(c: Context, account: String) {
        wakes.remove(account)
        fillUploadSlots(c, account)
    }
    @Synchronized internal fun limits(c: Context, account: String, start: Int, end: Int, rate: Int) {
        require(start in 0..23 && end in 0..23 && rate in listOf(0, 256000, 1000000, 2000000))
        check(policies(c).edit().putInt("start:"+account,start).putInt("end:"+account,end)
            .putInt("rate:"+account,rate).commit())
        wake(c, account)
    }
    internal fun rate(c: Context, account: String) = policies(c).getInt("rate:"+account,0)
    private fun window(c: Context, account: String): Long {
        val prefs = policies(c)
        return delayToWindow(prefs.getInt("start:"+account,0),prefs.getInt("end:"+account,0))
    }
    @Synchronized internal fun deferBackup(c: Context, id: String, job: JSONObject): Boolean {
        val account = job.getString("account")
        if (!job.has("backupVersion") || job.optBoolean("verifying") || window(c,account)==0L) return false
        if (checkpoint(c,id,job.put("queued",true))) fillUploadSlots(c,account)
        return true
    }
    @Volatile var session: StorageSession? = null
    private val running = mutableSetOf<String>()

    // WorkManager calls the worker executor for each part. Excess work waits there
    // without consuming retry attempts or delaying the next available slot.
    private const val photoUploadSlots = UploadSlots.PHOTO_LIMIT
    private const val maxOtherUploadSlots = UploadSlots.OTHER_LIMIT
    internal val uploadExecutor = Executors.newFixedThreadPool(photoUploadSlots + maxOtherUploadSlots)
    internal val downloadExecutor = Executors.newFixedThreadPool(2)

    @Synchronized internal fun acquire(id: String) = running.add(id)
    private data class Sample(val generation: Int, val done: Long, val speed: Long, val updatedAt: Long)
    internal val downloadTraffic = UploadTraffic()
    private val progress = mutableMapOf<String, Sample>()

    @Volatile internal var onUploadProgress: ((Map<String, Any>) -> Unit)? = null

    internal fun publishProgress(id: String, job: JSONObject, done: Long, speed: Long) {
        val listener = onUploadProgress ?: return
        val account = job.getString("account")
        if (session?.accessTokenFor(UUID.fromString(account)) == null) return
        listener(mapOf("id" to id, "account" to account, "generation" to job.getInt("generation"),
            "verifying" to job.optBoolean("verifying"), "uploadedAt" to job.optLong("uploadedAt").toDouble(),
            "done" to done.toDouble(), "total" to job.getLong("total").toDouble(), "speed" to speed.toDouble()))
    }

    @Synchronized internal fun reportProgress(account: String, id: String, generation: Int, done: Long, speed: Long) {
        progress[id] = Sample(generation, done, speed, SystemClock.elapsedRealtime())
        if (generation > 0) uploadTotals[account]?.sample(id, generation, done)
    }

    @Synchronized internal fun notifyProgress(c: Context, id: String, generation: Int, done: Long) {
        val job = read(c, id)
        if (job.getInt("generation") != generation || job.getString("state") != "running") return
        if (job.getString("direction") == "upload")
            TransferNotifications.uploads(c, job, uploads(c, job.getString("account")))
        else TransferNotifications.downloadProgress(c, id, job, done)
    }

    @Synchronized internal fun release(id: String) {
        progress.remove(id)
        running.remove(id)
    }

    internal fun directory(c: Context, id: String) =
        File(c.noBackupFilesDir, "transfers/" + UUID.fromString(id))

    private fun record(c: Context, id: String) = AtomicFile(File(directory(c,id), "job.json"))

    @Synchronized internal fun read(c: Context, id: String) =
        JSONObject(record(c,id).readFully().toString(Charsets.UTF_8))

    private fun save(c: Context, id: String, job: JSONObject) {
        if (job.optString("state") in setOf("complete", "failed", "cancelled")) {
            if (!job.has("finishedAt")) job.put("finishedAt", System.currentTimeMillis())
        } else {
            job.remove("finishedAt")
        }
        val file = record(c,id)
        val stream = file.startWrite()
        try {
            stream.write(job.toString().toByteArray())
            file.finishWrite(stream)
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
        val account = job.getString("account")
        if (job.has("localInput") && job.optString("state") in listOf("complete", "cancelled"))
            UploadInput.staged(directory(c, id), job)?.delete()
        indexes[account]?.let { index ->
            uploadTotals[account]?.track(id, job)
            index.recordJob(id, job)
            BackgroundTransfers.update(account, index.localRemaining)
        }
    }

    private fun policies(c: Context) = c.getSharedPreferences("transfer-network", Context.MODE_PRIVATE)

    fun multipath(c: Context, account: String) = policies(c).getBoolean("combine:$account", false)

    @Synchronized fun setWifiOnly(c: Context, account: String, wifi: Boolean, combine: Boolean = false) {
        val prefs = policies(c)
        val dual = combine && !wifi
        val changed = dual != multipath(c, account)
        val editor = prefs.edit().putBoolean(account, wifi).putBoolean("combine:$account", dual)
        editor.remove("charging:$account")
        editor.apply()
        for (dir in File(c.noBackupFilesDir, "transfers").listFiles().orEmpty()) {
            val job = runCatching { read(c, dir.name) }.getOrNull() ?: continue
            if (job.optString("account") != account) continue
            val state = job.getString("state")
            if (state !in listOf("running", "paused", "failed")) continue
            // Waiting uploads have no WorkRequest. Apply policy when admitted
            // instead of rewriting thousands of records under the queue lock.
            if (job.optBoolean("queued")) continue
            // Replace legacy WorkRequests even when the Wi-Fi policy hasn't changed.
            val clearCharging = job.optBoolean("requiresCharging")
            val restart = changed && state == "running" && !job.optBoolean("queued") && job.optString("direction") == "upload"
            if (job.getBoolean("wifi") == wifi && !clearCharging && !restart) continue
            job.remove("requiresCharging")
            job.put("wifi", wifi)
            if (state == "running") job.put("generation", job.getInt("generation") + 1)
            save(c, dir.name, job)
            if (state == "running" && !job.optBoolean("queued")) schedule(c, dir.name, job, ExistingWorkPolicy.REPLACE)
        }
    }

    @Synchronized fun setConcurrency(c: Context, account: String, limit: Int) {
        require(limit in 1..4)
        check(policies(c).edit().putInt("slots:$account", limit.coerceAtMost(maxOtherUploadSlots)).commit())
        fillUploadSlots(c, account)
    }

    private val uploadTotals = mutableMapOf<String, UploadTotals>()

    private fun UploadTotals.track(id: String, job: JSONObject) {
        if (job.optString("direction") != "upload") return
        record(id, job.optString("uploadBatch"), job.getInt("generation"), job.getString("state"),
            job.optLong("total").takeIf { it > 0 } ?: job.optLong("displaySize"), job.optLong("done"), job.optBoolean("verifying"),
            job.optBoolean("alreadyBackedUp") || job.optString("kind") == "folder")
    }

    private val indexes = mutableMapOf<String, UploadSlots>()

    private fun UploadSlots.recordJob(id: String, job: JSONObject) {
        if (job.optString("direction") == "download") {
            download(id, job.getString("version"), job.optString("state") == "running")
            return
        }
        update(id, job.optString("kind") == "image", job.optString("state") == "running",
            job.optBoolean("queued"), job.optBoolean("verifying"), job.has("source") && !job.has("copyFrom"), job.has("backupVersion"))
    }

    private fun uploads(c: Context, account: String) = indexes.getOrPut(account) {
        val index = UploadSlots()
        val totals = UploadTotals()
        File(c.noBackupFilesDir, "transfers").listFiles().orEmpty().mapNotNull { dir ->
            val job = runCatching { read(c, dir.name) }.getOrNull() ?: return@mapNotNull null
            if (job.optString("account") != account) return@mapNotNull null
            totals.track(dir.name, job)
            if (job.optString("state") == "running") dir.name to job else null
        }.sortedWith(compareByDescending<Pair<String, JSONObject>> { it.second.optLong("priorityAt") }
            .thenBy { it.second.optLong("queuedAt") }).forEach { (id, job) -> index.recordJob(id, job) }
        uploadTotals[account] = totals
        index
    }

    private val lastRepair = mutableMapOf<String, Long>()

    @Synchronized fun waitingUploads(c: Context, account: String): List<String> {
        val slots = uploads(c, account)
        val now = SystemClock.elapsedRealtime()
        if (slots.active + slots.queued > 0 && now - (lastRepair[account] ?: -30000L) >= 30000L) {
            lastRepair[account] = now
            fillUploadSlots(c, account)
            // Inspect only admitted slots, never the entire backlog on each poll.
            for (id in slots.activeIds()) {
                if (id in running) continue
                val job = runCatching { read(c, id) }.getOrNull() ?: continue
                if (job.optString("account") == account) restoreUpload(c, id, job)
            }
        }
        return slots.waitingIds()
    }

    private fun restoreUpload(c: Context, id: String, job: JSONObject) {
        if (id in running || job.optString("state") != "running" || job.optBoolean("queued")) return
        val work = WorkManager.getInstance(c).getWorkInfosForUniqueWork("cloud-storage-" + id)
            .get().filterNot { it.state.isFinished }
        if (work.isEmpty()) {
            schedule(c, id, job, ExistingWorkPolicy.KEEP)
            return
        }
        // KEEP also retains exponential backoff accumulated while signed out.
        // A single sleeping retry can be woken without interrupting a live chain.
        val retry = work.singleOrNull() ?: return
        if (retry.state != WorkInfo.State.ENQUEUED ||
            session?.accessTokenFor(UUID.fromString(job.getString("account"))) == null) return
        val overdueMs = System.currentTimeMillis() - retry.nextScheduleTimeMillis
        val sleeping = retry.runAttemptCount > 0 && overdueMs < 0 && shouldWakeUpload(job)
        if (!sleeping) {
            if (!overdueUpload(job, retry.runAttemptCount, overdueMs)) return
            val status = JSONObject(job.toString())
            describeStatus(c, status, id)
            if (status.has("waitingFor")) return
            save(c, id, job.put("rearmed", true))
        }
        schedule(c, id, job, ExistingWorkPolicy.REPLACE)
        // Mark a legacy retry as handled once. A subsequent source I/O error
        // must be allowed to exhaust its normal retry budget.
        if (!job.has("waitingSession")) save(c, id, job.put("waitingSession", false))
    }

    @Synchronized internal fun queuedDownload(account: String, id: String, version: String) =
        indexes[account]?.hasDownload(id, version) == true

    // Only user-facing entry points can start a data sync service. WorkManager
    // checkpoints may update or finish it, but must never launch it in the background.
    private fun startTransfers(c: Context, account: String) {
        val slots = uploads(c, account)
        if (slots.localRemaining > 0) BackgroundTransfers.start(c, account, slots, session)
        if (slots.active > 0) TransferNotifications.started(c, account, slots)
    }

    // Called under the transfer monitor, never from the service main thread.
    internal fun pausedUpload(account: String) = uploadTotals[account]?.pausedId()

    internal fun uploadNotice(c: Context, account: String, slots: UploadSlots, paused: String? = null): UploadNotice? {
        val summary = uploadTotals[account]?.summary() ?: return null
        val id = slots.activeIds().firstOrNull() ?: paused
            ?: return UploadNotice(account, "", 0, "ProjectCloud uploads", summary, false,
                if (slots.verifying == slots.remaining) "verifying" else "queue")
        val job = JSONObject(describeStatus(c, read(c, id), id))
        if (job.optString("account") != account || job.optString("direction") != "upload" ||
            job.optBoolean("verifying") || job.optString("state") !in listOf("running", "paused")) return null
        return UploadNotice(account, id, job.getInt("generation"), job.optString("name", "Upload"),
            summary, job.optString("state") == "paused",
            job.optString("waitingFor"))
    }

    @Synchronized fun notificationCommand(c: Context, account: UUID, id: String, generation: Int, action: String) {
        if (session?.accessTokenFor(account) == null && BackgroundTransfers.grant?.account != account.toString()) return
        val job = read(c, id)
        if (job.optString("account") != account.toString() || job.optString("direction") != "upload" ||
            job.optInt("generation") != generation || job.optBoolean("verifying") ||
            job.optString("state") !in listOf("running", "paused")) return
        command(c, id, action)
        val updated = read(c, id)
        onUploadProgress?.invoke(mapOf("id" to id, "account" to account.toString(),
            "generation" to updated.getInt("generation"), "notificationAction" to action,
            "done" to updated.optLong("done").toDouble(), "total" to updated.optLong("total").toDouble(),
            "speed" to 0.0))
    }

    @Synchronized fun prioritize(c: Context, account: String, id: String): Double {
        val job = read(c, id)
        require(job.getString("account") == account && job.getString("direction") == "upload")
        if (job.getString("state") != "running" || !job.optBoolean("queued")) return 0.0
        val now = System.currentTimeMillis()
        save(c, id, job.put("priorityAt", now))
        uploads(c, account).promote(id)
        fillUploadSlots(c, account)
        return now.toDouble()
    }

    @Synchronized fun uploadActivity(c: Context, account: String): Map<String, Double> {
        val slots = uploads(c, account)
        val now = SystemClock.elapsedRealtime()
        return UploadNetworks.traffic.snapshot(account, now) + mapOf(
            "bytesPerSecond" to UploadNetworks.traffic.speed(account, now),
            "photos" to slots.photoCount.toDouble(), "photoLimit" to photoLimit(c).toDouble(),
            "others" to slots.otherCount.toDouble(), "otherLimit" to otherLimit(c, account).toDouble())
    }

    private fun photoLimit(c:Context):Int {
        val manager=c.getSystemService(android.app.ActivityManager::class.java) ?: return photoUploadSlots
        val memory=android.app.ActivityManager.MemoryInfo()
        manager.getMemoryInfo(memory)
        return when {
            memory.lowMemory -> minOf(4,photoUploadSlots)
            manager.isLowRamDevice -> minOf(8,photoUploadSlots)
            else -> photoUploadSlots
        }
    }
    private fun otherLimit(c: Context, account: String) =
        policies(c).getInt("slots:$account", maxOtherUploadSlots).coerceIn(1, maxOtherUploadSlots)

    // Save admission before scheduling so list() can restore it after a crash.
    private fun fillUploadSlots(c: Context, account: String) {
        val index = uploads(c, account)
        val limit = otherLimit(c, account)
        val photos=photoLimit(c)
        val delay = if (index.waitingBackup()) window(c, account) else 0L
        if (delay > 0) {
            val at = System.currentTimeMillis() + delay
            if (kotlin.math.abs((wakes[account] ?: 0L) - at) > 1000L) {
                val task = OneTimeWorkRequestBuilder<BackupWake>().setInputData(workDataOf("account" to account))
                    .setInitialDelay(delay,TimeUnit.MILLISECONDS).build()
                WorkManager.getInstance(c).enqueueUniqueWork("backup-window-"+account,ExistingWorkPolicy.REPLACE,task).result.get()
                wakes[account] = at
            }
        }
        while (true) {
            val id = index.next(photos, limit, delay == 0L) ?: break
            val job = read(c, id)
            check(job.getString("account") == account && job.optBoolean("queued"))
            val prefs = policies(c)
            job.put("wifi", prefs.getBoolean(account, job.getBoolean("wifi")))
            job.remove("requiresCharging")
            job.put("queued", false).put("waitingSession", false)
            job.remove("priorityAt")
            job.remove("rearmed")
            save(c, id, job)
            try {
                schedule(c, id, job, ExistingWorkPolicy.REPLACE)
            } catch (e: Exception) {
                job.put("queued", true)
                save(c, id, job)
                throw e
            }
        }
    }
    // A flat picker/share selection can outlive its temporary grants. Journal
    // the IDs before the first copy. Never reopen an unconfirmed URI after a
    // process restart: any uncommitted rows become reconnectable failures.
    private val openSelections = mutableSetOf<String>()
    private fun journal(c: Context, account: String, batch: String) =
        File(c.noBackupFilesDir, "upload-intake/${UUID.fromString(account)}/${UUID.fromString(batch)}.json")

    @Synchronized fun beginSelection(c: Context, account: String, raw: String): String {
        val batch = UUID.randomUUID().toString()
        val rows = JSONArray(raw)
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            require(row.getString("account") == account && row.getString("direction") == "upload" && !row.has("copyFrom"))
            row.put("intakeId", UUID.randomUUID().toString())
        }
        val record = AtomicFile(journal(c, account, batch))
        record.baseFile.parentFile?.mkdirs()
        val stream = record.startWrite()
        try {
            stream.write(rows.toString().toByteArray())
            record.finishWrite(stream)
        } catch (e: Exception) {
            record.failWrite(stream)
            throw e
        }
        openSelections.add(batch)
        return JSONObject().put("batch", batch).put("ids", JSONArray((0 until rows.length()).map {
            rows.getJSONObject(it).getString("intakeId")
        })).toString()
    }

    @Synchronized fun finishSelection(c: Context, account: String, batch: String) {
        openSelections.remove(batch)
        val file = journal(c, account, batch)
        if (!file.exists()) return
        val rows = JSONArray(AtomicFile(file).readFully().toString(Charsets.UTF_8))
        restoreSelection(rows, account, { id ->
            val saved = record(c, id).baseFile
            saved.exists() || File(saved.path + ".bak").exists()
        }) { row -> enqueue(c, row.toString(), interrupted = true) }
        file.delete()
    }

    fun enqueue(c: Context, json: String, interrupted: Boolean = false): String {
        val input = JSONObject(json)
        val id = if (input.has("intakeId")) UUID.fromString(input.getString("intakeId")).toString()
            else UUID.randomUUID().toString()
        val direction = input.getString("direction")
        require(direction == "upload" || direction == "download")
        val account = UUID.fromString(input.getString("account")).toString()
        val version = if (direction == "upload" || input.optJSONObject("archive")?.getJSONArray("members")?.length() == 0)
            id else UUID.fromString(input.getString("version")).toString()
        val job = JSONObject().put("account",account).put("direction",direction).put("version",version)
            .put("wifi",policies(c).getBoolean(account, input.optBoolean("wifi"))).put("state","running").put("generation",1)
        if (input.has("backupVersion")) job.put("backupVersion", input.getString("backupVersion"))
        job
            .put("next",1).put("done",0).put("total",0)
        if (direction == "download" && input.has("path")) {
            job.put("destination", PublicDownloads.safe(input.getString("path")))
                .put("name", input.getString("name")).put("kind", input.getString("kind"))
                .put("total", input.getLong("size"))
            input.optJSONObject("archive")?.let { archive ->
                val members = archive.getJSONArray("members")
                for (i in 0 until members.length()) {
                    val member = members.getJSONObject(i)
                    PublicDownloads.safe(member.getString("path"))
                    UUID.fromString(member.getString("version"))
                }
                val folders = archive.getJSONArray("directories")
                for (i in 0 until folders.length()) PublicDownloads.safe(folders.getString(i).removeSuffix("/"))
                directory(c, id).mkdirs()
                File(directory(c, id), "archive.json").writeText(archive.toString())
                job.put("members", members.length()).put("member", 0).put("offset", 0)
            }
        }
        if (direction == "upload") {
            if (input.has("uploadBatch")) job.put("uploadBatch", input.getString("uploadBatch"))
            if (input.has("selection")) job.put("selection", input.getString("selection"))
            if (input.has("copyFrom")) {
                job.put("displaySize", input.optLong("size"))
                job.put("copyFrom", UUID.fromString(input.getString("copyFrom")).toString())
                job.put("copyOwner", UUID.fromString(input.optString("copyOwner", account)).toString())
            } else {
                val source = Uri.parse(input.getString("source"))
                require(source.scheme == "file" || source.scheme == "content")
                val tree = !interrupted && source.scheme == "content" && android.provider.DocumentsContract.isTreeUri(source) &&
                    c.contentResolver.persistedUriPermissions.any { grant -> grant.isReadPermission &&
                        grant.uri.authority == source.authority && android.provider.DocumentsContract.isTreeUri(grant.uri) &&
                        android.provider.DocumentsContract.getTreeDocumentId(grant.uri) == android.provider.DocumentsContract.getTreeDocumentId(source) }
                job.put("source",source.toString())
                val size = input.optLong("size")
                if (size > 0) job.put("total", size)
                if (interrupted) job.put("state", "failed").put("sourceUnavailable", true)
                else if (!tree && !(job.has("backupVersion") && DeviceMedia.isLibrarySource(source))) {
                    try {
                        stageSource(c, id, job, source, size)
                    } catch (failure: Exception) {
                        // Keep this job recoverable, and continue with the other
                        // files even if this provider revoked a temporary grant.
                        job.put("state", "failed").put("sourceUnavailable", true)
                        if (failure.message?.startsWith("Not enough free space") == true)
                            job.put("needsSpace", true)
                    }
                }
            }
            job.put("name",input.getString("name"))
                .put("kind",input.getString("kind")).put("parent",input.opt("parent") ?: JSONObject.NULL)
                .put("partSize",input.optInt("partSize",32 * 1048576))
                .put("segment",input.optInt("segment",1048576))
        }
        job.put("queuedAt", System.currentTimeMillis())
        if (direction == "upload") job.put("queued", job.getString("state") == "running")
        synchronized(this) {
            directory(c,id).mkdirs()
            if (input.has("intakeId")) {
                val saved = record(c, id).baseFile
                check(!saved.exists() && !File(saved.path + ".bak").exists())
            }
            if (job.has("localInput") && session?.accessTokenFor(UUID.fromString(account)) == null) {
                UploadInput.staged(directory(c,id), job)?.delete()
                error("Unlock the original account to continue.")
            }
            job.put("wifi", policies(c).getBoolean(account, job.getBoolean("wifi")))
            save(c,id,job)
            if (job.getString("state") == "failed") return id
            if (direction == "upload") {
                fillUploadSlots(c, account)
            } else schedule(c,id,job,ExistingWorkPolicy.REPLACE)
            startTransfers(c, account)
        }
        return id
    }

    private fun stageSource(c: Context, id: String, job: JSONObject, uri: Uri, size: Long) {
        UploadInput.stage(directory(c, id), job, size) {
            c.contentResolver.openInputStream(uri) ?: throw java.io.FileNotFoundException()
        }
    }

    // Stage outside the queue monitor, then recheck the durable generation
    // before changing the original job. Never create a replacement job.
    fun reconnect(c: Context, account: String, json: String): Boolean {
        val target = JSONObject(json)
        val id = UUID.fromString(target.getString("id")).toString()
        val job = read(c, id)
        if (!recoverable(job, target, account)) return false
        val source = Uri.parse(target.getString("uri"))
        require(source.scheme == "content")
        stageSource(c, id, job, source, target.getLong("size"))
        synchronized(this) {
            val current = read(c, id)
            if (!recoverable(current, target, account) || session?.accessTokenFor(UUID.fromString(account)) == null) {
                UploadInput.staged(directory(c,id), job)?.delete()
                return false
            }
            job.put("wifi", current.getBoolean("wifi"))
            job.put("source", source.toString())
            check(prepareCommand(job, "retry"))
            save(c, id, job)
            fillUploadSlots(c, account)
            startTransfers(c, account)
        }
        return true
    }

    fun status(c: Context, id: String): String = describeStatus(c, read(c,id), id)

    internal fun describeStatus(c: Context, job: JSONObject, id: String = job.getString("version")): String {
        // Legacy jobs only have the timestamp of their last saved checkpoint.
        if (job.optString("state") in setOf("complete", "failed", "cancelled") && !job.has("finishedAt")) {
            val finished = record(c, id).baseFile.lastModified()
            if (finished > 0) job.put("finishedAt", finished)
        }
        if (job.optString("direction") == "upload" && job.optString("state") == "complete" &&
            !job.has("uploadedAt") && job.has("finishedAt")) {
            job.put("uploadedAt", job.getLong("finishedAt"))
        }
        // Project the high-water mark on a display copy only. Durable retries still use confirmed bytes.
        if (job.optString("direction") == "upload") {
            val bytes = synchronized(this) {
                uploadTotals[job.getString("account")]?.bytes(id, job.getInt("generation"))
            }
            if (bytes != null && bytes > job.optLong("done")) job.put("done", bytes)
            if (job.optLong("total") == 0L && job.has("displaySize")) job.put("total", job.optLong("displaySize"))
        }
        if (job.optString("direction") == "download" && job.optString("state") == "running") {
            job.put("speed", downloadTraffic.speed(id + ":" + job.getInt("generation"), SystemClock.elapsedRealtime()))
        }
        // Report current constraints without persisting stale connectivity across restarts.
        if (job.getString("state") == "running") {
            if (job.optBoolean("queued")) return job.put("waitingFor",
                if (job.has("backupVersion") && window(c,job.getString("account"))>0) "window" else "queue").toString()
            val manager = c.getSystemService(ConnectivityManager::class.java)
            val network = manager?.getNetworkCapabilities(manager.activeNetwork)
            when {
                network == null || !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ||
                    !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ->
                    job.put("waitingFor", "network")
                job.getBoolean("wifi") && (!network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                    !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) ->
                    job.put("waitingFor", "wifi")
                job.optString("direction")=="upload" && !job.optBoolean("verifying") && UploadBudget.low(c,job.getString("account")) ->
                    job.put("waitingFor","battery")
                job.optString("direction")=="upload" && !job.optBoolean("verifying") && !UploadBudget.available(c,job.getString("account")) && !UploadNetworks.available(c,true) ->
                    job.put("waitingFor","daily")
                job.optBoolean("waitingMatch") -> job.put("waitingFor", "match")
                job.optBoolean("storageLimit") -> job.put("waitingFor", "limit")
                job.optBoolean("storageRetry") -> job.put("waitingFor", "storage")
            }
        }
        if (job.optString("direction") == "upload" && job.optString("state") == "running" &&
            !job.has("waitingFor") && !job.optBoolean("verifying")) {
            val sample = synchronized(this) { progress[id] }
            job.put("speed", 0)
            if (sample != null && sample.generation == job.getInt("generation")) {
                if (sample.done > job.getLong("done")) job.put("done", sample.done)
                if (SystemClock.elapsedRealtime() - sample.updatedAt <= 3000) job.put("speed", sample.speed)
            }
        }
        return job.toString()
    }

    @Synchronized fun list(c: Context, account: String): List<String> {
        File(c.noBackupFilesDir, "upload-intake/${UUID.fromString(account)}").listFiles().orEmpty()
            .filter { it.extension == "json" && it.nameWithoutExtension !in openSelections }
            .forEach { finishSelection(c, account, it.nameWithoutExtension) }
        fillUploadSlots(c, account)
        startTransfers(c, account)
        return File(c.noBackupFilesDir,"transfers").listFiles().orEmpty().mapNotNull { dir ->
            val job = runCatching { read(c,dir.name) }.getOrNull()
            if (job == null) {
                if (!File(dir, "job.json").exists() && !File(dir, "job.json.bak").exists()) UploadInput.sweep(dir, null)
                return@mapNotNull null
            }
            if (job.optString("account") != account) return@mapNotNull null
            if (job.optString("state") in listOf("complete", "cancelled"))
                UploadInput.staged(dir, job)?.delete()
            if (job.optString("state") == "failed") UploadInput.sweep(dir, job)
            // A crash can persist job.json before WorkManager commits the request.
            if (job.optString("direction") == "upload" && job.optString("state") == "running")
                restoreUpload(c, dir.name, job)
            else if (!job.optBoolean("queued") && job.optString("state") in listOf("running", "cancelling"))
                schedule(c, dir.name, job, ExistingWorkPolicy.KEEP)
            dir.name
        }
    }

    // Hold admission until the entire selection is checkpointed. Otherwise
    // pausing the first file can start the very next file we're about to pause.
    @Synchronized fun commandUploads(c: Context, account: String, targets: String, action: String): String {
        require(action in listOf("pause", "resume", "cancel", "retry"))
        val rows = JSONArray(targets)
        val changes = JSONObject()
        var failures = 0
        var last: JSONObject? = null
        val slots = uploads(c, account)
        for (i in 0 until rows.length()) {
            try {
                val target = rows.getJSONObject(i)
                val id = UUID.fromString(target.getString("id")).toString()
                val job = read(c, id)
                if (!batchEligible(job, account, target.getInt("generation"), action)) continue
                val wasQueued = job.optBoolean("queued")
                if (!prepareCommand(job, action, bulk = true)) continue
                save(c, id, job)
                last = job
                changes.put(id, JSONObject().put("state", job.getString("state"))
                    .put("generation", job.getInt("generation")))
                // No remote reservation means no network cleanup. Invalidate an
                // admitted worker, but never create hundreds of empty workers.
                if (action != "resume" && action != "retry") {
                    if (job.optBoolean("requested")) schedule(c, id, job, ExistingWorkPolicy.REPLACE)
                    else if (!wasQueued && id in running)
                        WorkManager.getInstance(c).cancelUniqueWork("cloud-storage-" + id)
                }
            } catch (_: Exception) {
                failures++
            }
        }
        if (last != null) {
            fillUploadSlots(c, account)
            if (action == "resume" || action == "retry") startTransfers(c, account)
            TransferNotifications.uploads(c, last, slots)
        }
        return JSONObject().put("changes", changes).put("failures", failures).toString()
    }

    @Synchronized fun command(c: Context, id: String, action: String) {
        val job = read(c,id)
        if (!prepareCommand(job, action)) return
        val state = job.getString("state")
        val upload = job.getString("direction") == "upload"
        save(c,id,job)
        if (!upload) TransferNotifications.clear(c, id, job)
        if (!job.optBoolean("queued")) schedule(c,id,job,ExistingWorkPolicy.REPLACE)
        if (upload) {
            val account = job.getString("account")
            fillUploadSlots(c, account)
        }
        if (state == "running") startTransfers(c, job.getString("account"))
        if (upload) TransferNotifications.uploads(c, job, uploads(c, job.getString("account")))
    }

    @Synchronized internal fun checkpoint(c: Context, id: String, job: JSONObject): Boolean {
        val previous = read(c,id)
        if (previous.getInt("generation") != job.getInt("generation")) return false
        job.put("wifi", policies(c).getBoolean(job.getString("account"), job.getBoolean("wifi")))
        val state = job.getString("state")
        // The Uploaded tab includes files sent for background verification.
        if (job.getString("direction") == "upload" && !job.has("uploadedAt") &&
            (state == "complete" || (state == "running" && job.optBoolean("verifying")))) {
            job.put("uploadedAt", System.currentTimeMillis())
        }
        save(c,id,job)
        if (job.has("destination") && (state == "complete" || state == "cancelled")) {
            val dir = directory(c, id)
            File(dir, "content.partial").delete()
            if (job.has("members")) {
                File(dir, "archive.json").delete()
                for (i in 0 until job.getInt("members")) File(dir, "member-$i").delete()
            }
        }
        if (job.getString("direction") == "upload") {
            val account = job.getString("account")
            if (previous.optString("state") == "running" && !previous.optBoolean("verifying") &&
                (state != "running" || job.optBoolean("verifying"))) fillUploadSlots(c, account)
            if (previous.optString("state") != state || previous.optBoolean("verifying") != job.optBoolean("verifying"))
                TransferNotifications.uploads(c, job, uploads(c, account))
        } else if ((state == "complete" || state == "failed") && previous.getString("state") != state) {
            TransferNotifications.downloadResult(c, id, job)
        } else if (state == "running" && (job.getLong("done") != previous.getLong("done") ||
                job.getLong("total") != previous.getLong("total") ||
                job.optBoolean("verifying") != previous.optBoolean("verifying"))) {
            TransferNotifications.downloadProgress(c, id, job)
        }
        return true
    }

    @Synchronized internal fun next(c: Context, id: String, job: JSONObject, delay: Long = 0) {
        if (delay > 0 && (job.has("networkDelay") || job.optBoolean("storageRetry")) && !job.optBoolean("verifying"))
            job.put("retryAt", System.currentTimeMillis() + delay * 1000)
        else job.remove("retryAt")
        if (checkpoint(c,id,job) && job.getString("state")=="running")
            schedule(c,id,job,ExistingWorkPolicy.APPEND_OR_REPLACE,delay)
    }

    private fun schedule(c: Context, id: String, job: JSONObject, policy: ExistingWorkPolicy, delay: Long = 0) {
        val network = if (job.getBoolean("wifi") && job.getString("state")=="running")
            NetworkType.UNMETERED else NetworkType.CONNECTED
        val work = OneTimeWorkRequestBuilder<PartWorker>()
            .setInputData(workDataOf("id" to id, "generation" to job.getInt("generation"), "direction" to job.getString("direction")))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(network).build())
            .setInitialDelay(delay,TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,10,TimeUnit.SECONDS).build()
        WorkManager.getInstance(c).enqueueUniqueWork("cloud-storage-"+id,policy,work).result.get()
    }
}
