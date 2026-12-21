package app.cloudspace.storage

// Pure JVM check. Uses no device, network, file content or Android storage.
fun main() {
    val slots = UploadSlots()
    val limit = 4
    val total = 774
    fun queue(id: String, photo: Boolean = true) = slots.update(id, photo, true, true, false)
    fun admit(id: String, photo: Boolean = true) {
        check(slots.next(limit, 2) == id)
        slots.update(id, photo, true, false, false)
    }
    repeat(total) { queue(it.toString()) }
    repeat(limit) { admit(it.toString()) }
    check(slots.active == limit && slots.queued == total - limit && slots.next(limit, 2) == null)
    queue("video", false)
    admit("video", false)
    queue("document", false)
    check(slots.next(limit, 1) == null)
    admit("document", false)
    for (id in listOf("video", "document")) slots.update(id, false, false, false, false)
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
    println("$total uploads drained, lanes and verification counts correct")
}
