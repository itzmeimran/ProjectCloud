package app.cloudspace.storage

import org.json.JSONObject

// Recheck the exact jobs shown to the user after confirmation. Progress may
// have advanced, or a per-file action may have superseded the selection.
internal fun batchEligible(job: JSONObject, account: String, generation: Int, action: String): Boolean =
    job.optString("account") == account && job.optString("direction") == "upload" &&
        job.getInt("generation") == generation && !job.optBoolean("verifying") &&
        when (action) {
            "retry" -> job.optString("state") == "failed"
            "pause" -> job.optString("state") == "running"
            "resume" -> job.optString("state") == "paused" && job.optBoolean("batchPaused")
            "cancel" -> job.optString("state") in listOf("running", "paused")
            else -> false
        }

internal fun prepareCommand(job: JSONObject, action: String, bulk: Boolean = false): Boolean {
    val current = job.getString("state")
    val upload = job.getString("direction") == "upload"
    val state = when (action) {
        "pause" -> if (current == "running") "paused" else return false
        "resume" -> if (current == "paused") "running" else return false
        "retry" -> if (current == "failed") "running" else return false
        "cancel" -> {
            if (current !in listOf("running", "paused", "failed")) return false
            if (bulk && upload && !job.optBoolean("requested")) "cancelled" else "cancelling"
        }
        else -> error("Invalid command")
    }
    if (action == "retry" && upload) {
        job.put("retryUpload", true).put("verifying", false)
        job.remove("uploadedAt")
    }
    if (bulk && action == "pause") job.put("batchPaused", true) else job.remove("batchPaused")
    job.put("state", state).put("generation", job.getInt("generation") + 1)
    job.remove("sourceUnavailable")
    job.remove("needsSpace")
    job.remove("waitingSession")
    job.remove("storageRetry")
    job.remove("storageLimit")
    job.put("speed", 0).remove("etaSeconds")
    val queue = upload && state == "running" && !job.optBoolean("verifying")
    job.put("queued", queue)
    if (queue) job.put("queuedAt", System.currentTimeMillis())
    return true
}
