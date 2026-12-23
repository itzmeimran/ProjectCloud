package app.cloudspace.storage

// Presentation only. Never write these optimistic byte counts back to worker checkpoints.
// Rebuilt with the admission index and accessed under the Transfers monitor.
internal class UploadTotals {
    data class Summary(val completed: Int, val count: Int, val percent: Int?)
    private class Row(val session: String, val generation: Int, val state: String,
                      val size: Long, var done: Long) {
        val pending get() = state == "running" || state == "paused" || state == "cancelling"
    }
    private val rows = mutableMapOf<String, Row>()
    private val sessions = mutableMapOf<String, MutableSet<String>>()
    private val pending = mutableSetOf<String>()

    fun record(id: String, session: String, generation: Int, state: String,
               size: Long, done: Long, verifying: Boolean, skip: Boolean) {
        val old = rows[id]
        if (skip || state == "cancelled" || old?.session != session) {
            old?.let { sessions[it.session]?.remove(id) }
            rows.remove(id)
            pending.remove(id)
            if (skip || state == "cancelled") return
        }
        val previous = if (old?.generation == generation) old.done else 0L
        val bytes = if (state == "complete" || verifying) size else maxOf(done, previous)
        val row = Row(session, generation, state, size, bytes.coerceIn(0L, size.coerceAtLeast(0)))
        rows[id] = row
        if (session.isNotEmpty()) sessions.getOrPut(session) { mutableSetOf() }.add(id)
        if (row.pending) pending.add(id) else pending.remove(id)
    }

    fun sample(id: String, generation: Int, done: Long) {
        val row = rows[id] ?: return
        if (row.generation == generation && row.state == "running")
            row.done = maxOf(row.done, minOf(done, row.size))
    }

    fun pausedId() = pending.firstOrNull { rows[it]?.state == "paused" }

    fun bytes(id: String, generation: Int) = rows[id]?.takeIf { it.generation == generation }?.done

    // Match uploadProgress and aggregate in the app, including legacy jobs without a session.
    fun summary(): Summary {
        val active = mutableSetOf<String>()
        var total = 0L
        var sent = 0L
        var completed = 0
        var count = 0
        var unknown = false
        fun include(row: Row) {
            count++
            if (row.state == "complete") completed++ else if (row.size <= 0) unknown = true
            total += row.size.coerceAtLeast(0)
            sent += row.done
        }
        for (id in pending) {
            val row = rows.getValue(id)
            if (row.session.isEmpty()) include(row) else active.add(row.session)
        }
        for (session in active) for (id in sessions[session].orEmpty()) include(rows.getValue(id))
        val percent = when {
            unknown || count == 0 -> null
            completed == count -> 100
            total <= 0 -> 0
            else -> (100.0 * sent / total).toInt().coerceIn(0, 99)
        }
        return Summary(completed, count, percent)
    }
}
