package app.cloudspace.storage

// Count encrypted bytes accepted by the PUT output stream, including retries.
// Never infer usage from permission, a network request or the default route.
internal class UploadTraffic {
    enum class Route { WIFI, MOBILE, OTHER }
    private val window = 10L
    private class Sample(val second: Long) {
        val bytes = LongArray(Route.entries.size)
    }
    private val accounts = mutableMapOf<String, ArrayDeque<Sample>>()

    @Synchronized fun record(account: String, route: Route, count: Int, now: Long) {
        if (count <= 0) return
        val second = now / 1000
        val samples = accounts.getOrPut(account) {
            accounts.entries.removeAll { it.value.last().second < second - window }
            ArrayDeque()
        }
        val last = samples.lastOrNull()
        if (last == null || second > last.second) {
            while (samples.isNotEmpty() && samples.first().second < second - window) samples.removeFirst()
            samples.addLast(Sample(second))
        }
        samples.last().bytes[route.ordinal] += count.toLong()
    }

    // Use whole seconds so a partial bucket cannot make the display pulse.
    // Ignore a single exceptional buffer flush. Sustained changes still enter the average.
    @Synchronized fun speed(account: String, now: Long): Double {
        val end = now / 1000
        val samples = accounts[account] ?: return 0.0
        if (end - samples.last().second > 4) return 0.0
        val elapsed = minOf(window, end - samples.first().second)
        if (elapsed < 3) return 0.0
        val rates = samples.filter { it.second in (end - elapsed) until end }
            .map { it.bytes.sum() }.sortedDescending()
        if (rates.isEmpty()) return 0.0
        val spike = if (rates.size >= 3 && rates[0] > 2 * rates[1]) rates[0] - rates[1] else 0L
        return (rates.sum() - spike).toDouble() / elapsed
    }

    @Synchronized fun snapshot(account: String, now: Long): Map<String, Double> {
        val samples = accounts[account].orEmpty().filter { it.second > now / 1000 - 5 }
        fun total(route: Route) = samples.sumOf { it.bytes[route.ordinal] }.toDouble()
        val sharedSeconds = samples.count {
            it.bytes[Route.WIFI.ordinal] > 0 && it.bytes[Route.MOBILE.ordinal] > 0
        }
        return mapOf("wifi" to total(Route.WIFI), "mobile" to total(Route.MOBILE),
            "other" to total(Route.OTHER), "sharedSeconds" to sharedSeconds.toDouble())
    }
}
