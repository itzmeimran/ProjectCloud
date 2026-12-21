package app.cloudspace.storage

// Rebuilt from durable job records once per account. All access is under the
// Transfers monitor. A file being verified no longer occupies an upload slot.
internal class UploadSlots {
    private class Lane {
        val waiting = linkedSetOf<String>()
        val active = mutableSetOf<String>()
    }
    private val photos = Lane()
    private val others = Lane()
    private val checking = mutableSetOf<String>()
    val active get() = photos.active.size + others.active.size
    val queued get() = photos.waiting.size + others.waiting.size
    val verifying get() = checking.size
    val remaining get() = active + queued + verifying

    fun update(id: String, photo: Boolean, running: Boolean, waiting: Boolean, verifying: Boolean) {
        val lane = if (photo) photos else others
        if (running && verifying) checking.add(id) else checking.remove(id)
        if (running && !verifying && waiting) lane.waiting.add(id) else lane.waiting.remove(id)
        if (running && !verifying && !waiting) lane.active.add(id) else lane.active.remove(id)
    }

    fun waitingIds() = photos.waiting.toList() + others.waiting

    fun next(photoLimit: Int, otherLimit: Int): String? {
        if (photos.active.size < photoLimit) photos.waiting.firstOrNull()?.let { return it }
        return if (others.active.size < otherLimit) others.waiting.firstOrNull() else null
    }
}
