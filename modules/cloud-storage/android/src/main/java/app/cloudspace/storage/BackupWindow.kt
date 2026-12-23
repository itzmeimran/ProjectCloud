package app.cloudspace.storage

import java.util.Calendar

internal fun delayToWindow(start: Int, end: Int, now: Calendar = Calendar.getInstance()): Long {
    val hour = now.get(Calendar.HOUR_OF_DAY)
    if (start == end || (if (start < end) hour in start until end else hour >= start || hour < end)) return 0
    val target = now.clone() as Calendar
    if (hour >= start) target.add(Calendar.DATE, 1)
    target.set(Calendar.HOUR_OF_DAY, start)
    target.set(Calendar.MINUTE, 0)
    target.set(Calendar.SECOND, 0)
    target.set(Calendar.MILLISECOND, 0)
    return maxOf(1L, target.timeInMillis - now.timeInMillis)
}

internal class UploadPacer {
    private val next = mutableMapOf<String, Long>()
    @Synchronized fun reserve(account: String, now: Long, bytes: Int, limit: Int): Long {
        if (limit <= 0) { next.remove(account); return 0 }
        val at = maxOf(now, next[account] ?: now)
        next[account] = at + (bytes * 1000L + limit - 1) / limit
        return at - now
    }
}
