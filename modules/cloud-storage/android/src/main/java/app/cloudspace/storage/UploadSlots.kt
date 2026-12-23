package app.cloudspace.storage

// Rebuilt from durable job records once per account. All access is under the
// Transfers monitor. A file being verified no longer occupies an upload slot.
internal class UploadSlots {
    companion object {
        // Admission ceilings. Android may schedule fewer workers at a time.
        const val PHOTO_LIMIT = 20
        const val OTHER_LIMIT = 2
    }

    private class Lane {
        val waiting = linkedSetOf<String>()
        val manual = linkedSetOf<String>()
        val active = mutableSetOf<String>()
    }
    private val backups = mutableSetOf<String>()
    fun waitingBackup() = backups.isNotEmpty()
    private val photos = Lane()
    private val others = Lane()
    private var preferPhoto = true
    private val checking = mutableSetOf<String>()
    private val local = mutableSetOf<String>()
    private val downloads = mutableMapOf<String, String>()
    val localRemaining get() = local.size + downloads.size
    fun download(id: String, version: String, running: Boolean) {
        if (running) downloads[id] = version else downloads.remove(id)
    }
    fun hasDownload(id: String, version: String) = downloads[id] == version
    val photoCount get() = photos.active.size
    val otherCount get() = others.active.size
    val active get() = photos.active.size + others.active.size
    val queued get() = photos.waiting.size + others.waiting.size
    val verifying get() = checking.size
    val remaining get() = active + queued + verifying

    fun update(id: String, photo: Boolean, running: Boolean, waiting: Boolean, verifying: Boolean,
               localSource: Boolean = true, backup: Boolean = false) {
        if (running && waiting && backup) backups.add(id) else backups.remove(id)
        if (running && localSource) local.add(id) else local.remove(id)
        val lane = if (photo) photos else others
        if (running && waiting && !verifying && !backup) lane.manual.add(id) else lane.manual.remove(id)
        if (running && verifying) checking.add(id) else checking.remove(id)
        if (running && !verifying && waiting) lane.waiting.add(id) else lane.waiting.remove(id)
        if (running && !verifying && !waiting) lane.active.add(id) else lane.active.remove(id)
    }

    fun promote(id: String) {
        val lane = if (id in photos.waiting) photos else others
        if (!lane.waiting.remove(id)) return
        if (lane.manual.remove(id)) {
            val behind = lane.manual.toList()
            lane.manual.clear()
            lane.manual.add(id)
            lane.manual.addAll(behind)
        }
        val rest = lane.waiting.toList()
        lane.waiting.clear()
        lane.waiting.add(id)
        lane.waiting.addAll(rest)
    }

    fun waitingIds() = photos.waiting.toList() + others.waiting
    fun activeIds() = photos.active.toList() + others.active

    fun next(photoLimit: Int, otherLimit: Int, allowBackup: Boolean = true): String? {
        val photo = if (photos.active.size < photoLimit) (if (allowBackup) photos.waiting else photos.manual).firstOrNull() else null
        val other = if (others.active.size < otherLimit) (if (allowBackup) others.waiting else others.manual).firstOrNull() else null
        val next = if (preferPhoto) photo ?: other else other ?: photo
        if (next != null) preferPhoto = next != photo
        return next
    }
}
