package app.cloudspace.storage

// Assign the next independent PUT to the least busy healthy path. Faster
// paths naturally free their slots sooner. Never split or race a part.
internal class UploadPaths<T> {
    private val busy = mutableMapOf<T, Int>()
    private val cooling = mutableMapOf<T, Long>()

    fun take(candidates: List<T>, now: Long): T? {
        cooling.entries.removeAll { it.value <= now }
        val chosen = candidates.filterNot { it in cooling }.ifEmpty { candidates }
            .minByOrNull { busy[it] ?: 0 } ?: return null
        busy[chosen] = (busy[chosen] ?: 0) + 1
        return chosen
    }

    fun release(path: T, failed: Boolean, now: Long) {
        val remaining = (busy[path] ?: 1) - 1
        if (remaining == 0) busy.remove(path) else busy[path] = remaining
        if (failed) cooling[path] = now + 30_000
    }
}
