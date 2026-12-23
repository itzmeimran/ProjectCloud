package app.cloudspace.storage

fun main() {
    val totals = UploadTotals()
    fun add(id: String, size: Long, done: Long, state: String = "running", session: String = "batch",
            verify: Boolean = false, skip: Boolean = false, generation: Int = 1) {
        totals.record(id, session, generation, state, size, done, verify, skip)
    }
    repeat(20) { add("photo$it", 5, 5, "complete") }
    add("history", 900, 900, "complete", "previous")
    add("cancelled", 500, 200, "cancelled")
    add("duplicate", 1000, 1000, "complete", skip = true)
    add("a", 450, 0)
    add("b", 450, 0)
    check(totals.summary() == UploadTotals.Summary(20, 22, 10))
    totals.sample("a", 1, 200)
    totals.sample("a", 1, 30)
    add("a", 450, 0)
    check(totals.summary().percent == 30)
    add("b", 0, 0)
    check(totals.summary().percent == null)
    add("b", 450, 450, "complete")
    add("a", 450, 450, verify = true)
    check(totals.summary() == UploadTotals.Summary(21, 22, 99))
    add("a", 450, 0, "paused", generation = 2)
    totals.sample("a", 1, 440)
    check(totals.summary().percent == 55)
    add("a", 450, 450, "complete")
    check(totals.summary().count == 0)
    println("Upload totals passed")
}
