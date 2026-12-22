package app.cloudspace.storage

import org.json.JSONObject

// An eligible initial request can survive in WorkManager without ever
// starting. Only re-arm a local pre-reservation job once per admission.
internal fun overdueUpload(job: JSONObject, attempts: Int, overdueMs: Long): Boolean =
    attempts == 0 && overdueMs >= 60_000L && !job.optBoolean("rearmed") &&
        job.optString("direction") == "upload" && job.optString("state") == "running" &&
        job.has("source") && !job.has("copyFrom") && !job.optBoolean("queued") &&
        !job.optBoolean("requested") && !job.optBoolean("reserved") && !job.optBoolean("verifying") &&
        !job.optBoolean("storageLimit") && !job.optBoolean("storageRetry") && job.optLong("done") == 0L

internal fun shouldWakeUpload(job: JSONObject): Boolean {
    if (job.optString("direction") != "upload" || job.optString("state") != "running" ||
        job.optBoolean("queued") || job.optBoolean("storageRetry") || job.optBoolean("storageLimit")) return false
    if (job.has("waitingSession")) return job.optBoolean("waitingSession")
    // Older workers did not record a missing credential. Only wake an untouched
    // local source, before any reservation or remote side effect was possible.
    return job.has("source") && !job.has("copyFrom") && !job.optBoolean("requested") &&
        !job.optBoolean("reserved") && !job.optBoolean("verifying") && job.optLong("done") == 0L
}

internal fun sourceUnavailable(job: JSONObject, failure: Exception): Boolean =
    job.optString("direction") == "upload" && job.optString("state") == "running" &&
        job.has("source") && !job.has("copyFrom") && !job.optBoolean("requested") &&
        !job.optBoolean("reserved") &&
        (failure is java.io.FileNotFoundException || failure is SecurityException)
