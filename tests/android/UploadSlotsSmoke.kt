package app.cloudspace.storage

// Pure JVM check. Uses no device, network, file content or Android storage.
fun main() {
    val grant = TransferGrant("owner", java.net.URL("https://example.test"), "token", 100)
    check(grant.forUpload("owner", true, "part", 99) == "token")
    check(grant.forUpload("owner", true, "part", 100) == null)
    check(grant.forUpload("other", true, "stage", 50) == null)
    check(grant.forUpload("owner", false, "status", 50) == null)
    check(grant.forUpload("owner", true, "read", 50) == null)
    check(grant.renewed("other", "new", 200) == null)
    check(grant.renewed("owner", "new", 100) == null)
    check(grant.renewed("owner", "new", 200)?.forUpload("owner", true, "verifyPart", 101) == "new")
    val slots = UploadSlots()
    slots.download("d", "photo", true)
    check(slots.localRemaining == 1 && slots.remaining == 0)
    check(grant.forDownload("owner", slots.hasDownload("d", "photo"), "read", 99) == "token")
    check(grant.forDownload("owner", slots.hasDownload("d", "wrong"), "read", 99) == null)
    check(grant.forDownload("other", true, "read", 99) == null)
    check(grant.forDownload("owner", true, "part", 99) == null)
    check(grant.forDownload("owner", true, "read", 100) == null)
    slots.download("d", "photo", false)
    check(!slots.hasDownload("d", "photo") && slots.localRemaining == 0)
    val limit = UploadSlots.PHOTO_LIMIT
    check(limit == 20 && UploadSlots.OTHER_LIMIT == 2)
    val total = 774
    fun queue(id: String, photo: Boolean = true) = slots.update(id, photo, true, true, false)
    fun admit(id: String, photo: Boolean = true) {
        check(slots.next(limit, 2) == id)
        slots.update(id, photo, true, false, false)
    }
    repeat(total) { queue(it.toString()) }
    check(slots.localRemaining == total)
    slots.update("copy", true, true, true, false, false)
    check(slots.localRemaining == total)
    slots.update("copy", true, false, false, false, false)
    repeat(limit) { admit(it.toString()) }
    check(slots.active == limit && slots.queued == total - limit && slots.next(limit, 2) == null)
    queue("video", false)
    admit("video", false)
    queue("second-video", false)
    check(slots.next(limit, 1) == null)
    admit("second-video", false)
    queue("document", false)
    check(slots.active == 22 && slots.next(limit, UploadSlots.OTHER_LIMIT) == null)
    slots.update("video", false, false, false, false)
    admit("document", false)
    for (id in listOf("second-video", "document")) slots.update(id, false, false, false, false)
    // Pause and resume moves the waiting job to the back without duplicating it.
    slots.update("20", true, false, false, false)
    queue("20")
    queue("20")
    check(slots.waitingIds().size == total - limit && slots.waitingIds().last() == "20")
    val order = (0..19).toList() + (21 until total).toList() + 20
    for ((i, id) in order.withIndex()) {
        slots.update(id.toString(), true, true, false, true)
        if (i + limit < order.size) admit(order[i + limit].toString())
        check(slots.active <= limit && slots.verifying == 1)
        slots.update(id.toString(), true, false, false, false)
        check(slots.remaining == total - i - 1)
    }
    check(slots.next(limit, 2) == null)
    check(slots.localRemaining == 0)
    println("$total uploads drained, lanes and verification counts correct")
}
