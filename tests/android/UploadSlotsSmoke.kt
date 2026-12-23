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
    check(limit == 4 && UploadSlots.OTHER_LIMIT == 2)
    val total = 10_000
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
    check(slots.active == limit + 2 && slots.next(limit, UploadSlots.OTHER_LIMIT) == null)
    slots.update("video", false, false, false, false)
    admit("document", false)
    for (id in listOf("second-video", "document")) slots.update(id, false, false, false, false)
    // Pause and resume moves the waiting job to the back without duplicating it.
    slots.update(limit.toString(), true, false, false, false)
    queue(limit.toString())
    queue(limit.toString())
    check(slots.waitingIds().size == total - limit && slots.waitingIds().last() == limit.toString())
    val order = (0 until limit).toList() + (limit + 1 until total).toList() + limit
    for ((i, id) in order.withIndex()) {
        slots.update(id.toString(), true, true, false, true)
        if (i + limit < order.size) admit(order[i + limit].toString())
        check(slots.active <= limit && slots.verifying == 1)
        slots.update(id.toString(), true, false, false, false)
        check(slots.remaining == total - i - 1)
    }
    check(slots.next(limit, 2) == null)
    check(slots.localRemaining == 0)
    val mixed = UploadSlots()
    repeat(total) { mixed.update("$it", it >= 5000, true, true, false) }
    val first = mutableListOf<Int>()
    repeat(6) {
        val id = checkNotNull(mixed.next(limit, 2))
        first.add(id.toInt())
        mixed.update(id, id.toInt() >= 5000, true, false, false)
    }
    check(first == listOf(5000, 0, 5001, 1, 5002, 5003))
    // Both long videos stay active while all 5,000 photos drain.
    repeat(5000) {
        mixed.update("${5000 + it}", true, false, false, false)
        val id = mixed.next(limit, 2)
        if (it < 5000 - limit) {
            check(id == "${5000 + it + limit}")
            mixed.update(checkNotNull(id), true, true, false, false)
        } else check(id == null)
    }
    check(mixed.remaining == 5000 && mixed.active == 2)
    val paths = UploadPaths<String>()
    val both = listOf("wifi", "cell")
    check(paths.take(both, 0) == "wifi")
    check(paths.take(both, 0) == "cell")
    paths.release("wifi", true, 1)
    check(paths.take(listOf("cell"), 2) == "cell")
    check(paths.take(both, 3) == "cell")
    check(paths.take(emptyList(), 4) == null)
    check(paths.take(listOf("wifi"), 5) == "wifi")
    check(paths.take(both, 31_000) == "wifi")
    paths.release("cell", true, 32_000)
    check(paths.take(both, 32_001) == "wifi")
    check(paths.take(listOf("cell"), 32_002) == "cell")
    println("Mixed queue made progress with both videos busy. Route loss and restoration passed.")
    println("$total uploads drained, lanes and verification counts correct")
}
