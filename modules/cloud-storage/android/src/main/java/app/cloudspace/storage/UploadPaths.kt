package app.cloudspace.storage

// Assign the next independent PUT to the least busy healthy path. Faster
// paths naturally free their slots sooner. Never split or race a part.
internal class UploadPaths<T> {
    private val busy = mutableMapOf<T, Int>()
    private val cooling = mutableMapOf<T, Long>()

    private val speeds = mutableMapOf<T,Double>()
    fun sample(path:T,bytes:Long,ms:Long) {
        if(bytes<262144 || ms<250) return
        val speed=bytes.toDouble()/ms
        speeds[path]=(speeds[path] ?: speed)*0.7+speed*0.3
        if(speeds.size>12) speeds.clear()
    }

    fun take(candidates: List<T>, now: Long): T? {
        cooling.entries.removeAll { it.value <= now }
        val chosen = candidates.filterNot { it in cooling }.ifEmpty { candidates }
            .minByOrNull { path ->
                val load=busy[path] ?: 0
                val best=candidates.maxOfOrNull { speeds[it] ?: 0.0 } ?: 0.0
                val speed=speeds[path] ?: best
                if(best<=0 || load==0) load.toDouble()
                else load*minOf(4.0,best/speed)
            } ?: return null
        busy[chosen] = (busy[chosen] ?: 0) + 1
        return chosen
    }

    fun release(path: T, failed: Boolean, now: Long) {
        val remaining = (busy[path] ?: 1) - 1
        if (remaining == 0) busy.remove(path) else busy[path] = remaining
        if (failed) cooling[path] = now + 30_000
    }
}
