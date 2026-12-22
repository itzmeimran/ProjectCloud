package app.cloudspace.storage

import org.json.JSONObject
import java.io.FileNotFoundException
import java.io.IOException

// Offline JVM check using org.json. No device data or network access.
fun main() {
    fun local() = JSONObject().put("direction", "upload").put("state", "running")
        .put("source", "content://synthetic/fixture")
    check(shouldWakeUpload(local())) // older builds, before first reservation
    check(overdueUpload(local(), 0, 60_000))
    check(!overdueUpload(local(), 0, 59_999))
    check(!overdueUpload(local(), 1, 90_000))
    for (key in listOf("queued", "reserved", "requested", "verifying", "storageRetry", "storageLimit", "rearmed"))
        check(!overdueUpload(local().put(key, true), 0, 90_000))
    check(!shouldWakeUpload(local().put("waitingSession", false)))
    check(!shouldWakeUpload(local().put("requested", true)))
    check(shouldWakeUpload(local().put("requested", true).put("waitingSession", true)))
    for (state in listOf("paused", "cancelling", "cancelled", "complete", "failed")) {
        val job = local().put("state", state).put("waitingSession", true)
        check(!overdueUpload(job, 0, 90_000))
        check(!shouldWakeUpload(job) && !sourceUnavailable(job, SecurityException()))
    }
    for (key in listOf("queued", "storageRetry", "storageLimit")) {
        check(!shouldWakeUpload(local().put(key, true).put("waitingSession", true)))
    }
    check(!sourceUnavailable(local().put("requested", true), FileNotFoundException()))
    check(!sourceUnavailable(local().put("copyFrom", "remote"), SecurityException()))
    check(!sourceUnavailable(local(), IOException()))

    val slots = UploadSlots()
    val ids = (1..900).map { "queued-$it" }
    repeat(4) { slots.update("blocked-$it", true, true, false, false) }
    ids.forEach { slots.update(it, true, true, true, false) }
    slots.update("paused", true, false, false, false)
    check(slots.next(4, 2) == null && slots.queued == 900)
    for ((i, blocked) in slots.activeIds().withIndex()) {
        check(sourceUnavailable(local(), if (i % 2 == 0) SecurityException() else FileNotFoundException()))
        slots.update(blocked, true, false, false, false)
    }
    val admitted = mutableListOf<String>()
    while (true) {
        val id = slots.next(4, 2) ?: break
        admitted.add(id)
        slots.update(id, true, true, false, false)
        slots.update(id, true, false, false, false)
    }
    check(admitted == ids && slots.remaining == 0)
    println("900 waiting IDs admitted once in order, paused and protected jobs excluded")

    fun upload() = local().put("account", "owner").put("generation", 1).put("queued", true)
    val queue = List(901) { upload() }
    val individuallyPaused = upload()
    check(prepareCommand(individuallyPaused, "pause"))
    check(!batchEligible(individuallyPaused, "owner", 2, "resume"))
    for (row in queue) {
        check(batchEligible(row, "owner", 1, "pause"))
        check(prepareCommand(row, "pause", true))
        check(row.getString("state") == "paused" && !row.getBoolean("queued"))
        val restored = JSONObject(row.toString())
        check(batchEligible(restored, "owner", 2, "resume"))
        check(prepareCommand(restored, "resume", true))
        check(restored.getBoolean("queued") && !restored.optBoolean("batchPaused"))
        check(!batchEligible(restored, "owner", 1, "cancel"))
        check(batchEligible(restored, "owner", 3, "cancel"))
        check(prepareCommand(restored, "cancel", true))
        check(restored.getString("state") == "cancelled" && !restored.getBoolean("queued"))
        check(restored.getString("source") == row.getString("source"))
    }
    val remote = upload().put("requested", true)
    check(prepareCommand(remote, "cancel", true) && remote.getString("state") == "cancelling")
    for (protected in listOf(upload().put("account", "other"), upload().put("direction", "download"),
        upload().put("state", "complete"), upload().put("verifying", true))) {
        check(!batchEligible(protected, "owner", 1, "cancel"))
    }
    println("901 batch pauses, restores, resumes and local cancellations passed")

    val dir = java.nio.file.Files.createTempDirectory("upload-intake-test").toFile()
    val committed = List(1001) { index ->
        val row = upload()
        val bytes = index.toString().toByteArray()
        UploadInput.stage(dir, row, bytes.size.toLong()) { bytes.inputStream() }
        row.toString()
    }
    committed.forEachIndexed { index, raw ->
        val copy = requireNotNull(UploadInput.staged(dir, JSONObject(raw)))
        check(copy.readText() == index.toString())
        check(copy.delete())
    }
    val failed = upload().put("state", "failed").put("parent", JSONObject.NULL)
        .put("name", "fixture").put("version", "v1").put("total", 4).put("done", 2).put("next", 2)
    val target = JSONObject(failed.toString()).put("original", failed.getString("source")).put("size", 4)
    check(recoverable(failed, target, "owner"))
    check(!recoverable(failed, target, "other"))
    for ((key, value) in listOf("parent" to "changed", "version" to "v2", "size" to 10, "generation" to 2))
        check(!recoverable(failed, JSONObject(target.toString()).put(key, value), "owner"))
    val hashed = JSONObject(failed.toString())
    UploadInput.stage(dir, hashed, 4) { "test".byteInputStream() }
    failed.put("sourceDigest", hashed.getString("sourceDigest"))
    check(requireNotNull(UploadInput.staged(dir, hashed)).delete())
    check(runCatching { UploadInput.stage(dir, failed, 4) { "edit".byteInputStream() } }.isFailure)
    check(runCatching { UploadInput.stage(dir, failed, 4) { "abc".byteInputStream() } }.isFailure)
    check(runCatching { UploadInput.stage(dir, failed, Long.MAX_VALUE) { error("should not open") } }.exceptionOrNull() is IOException)
    check(!failed.has("localInput") && dir.listFiles()!!.isEmpty())
    UploadInput.stage(dir, failed, 4) { "test".byteInputStream() }
    check(prepareCommand(failed, "retry"))
    check(!recoverable(failed, target, "owner"))
    check(failed.getString("version") == "v1" && failed.getInt("next") == 2 && failed.getLong("done") == 2L)
    check(requireNotNull(UploadInput.staged(dir, failed)).delete() && dir.delete())
    println("1001 staged inputs survived metadata reload. Changed content, stale retries and low space rejected")
    val intake = org.json.JSONArray(List(1250) { upload().put("intakeId", "id-$it") }).toString()
    val saved = (0 until 806).map { "id-$it" }.toMutableSet()
    val missing = mutableListOf<String>()
    repeat(2) {
        restoreSelection(org.json.JSONArray(intake), "owner", saved::contains) {
            val id = it.getString("intakeId")
            check(saved.add(id))
            missing.add(id)
        }
    }
    check(missing == (806 until 1250).map { "id-$it" })
    println("Interrupted intake restores only missing IDs, once")
}
