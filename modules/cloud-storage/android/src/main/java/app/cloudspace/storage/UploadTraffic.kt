package app.cloudspace.storage

// Count encrypted bytes accepted by the PUT output stream, including retries.
// Never infer usage from permission, a network request or the default route.
internal class UploadTraffic {
    enum class Route { WIFI, MOBILE, OTHER }
    private class Sample(val second: Long) {
        val bytes = LongArray(Route.entries.size)
    }
    private val accounts = mutableMapOf<String, ArrayDeque<Sample>>()

    @Synchronized fun record(account: String, route: Route, count: Int, now: Long) {
        if (count <= 0) return
        val second = now / 1000
        val samples = accounts.getOrPut(account) {
            accounts.entries.removeAll { it.value.last().second <= second - 5 }
            ArrayDeque()
        }
        val last = samples.lastOrNull()
        if (last == null || second > last.second) {
            while (samples.isNotEmpty() && samples.first().second <= second - 5) samples.removeFirst()
            samples.addLast(Sample(second))
        }
        samples.last().bytes[route.ordinal] += count.toLong()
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
