package app.projectcloud.media

import java.io.File
import java.util.UUID

fun main(args: Array<String>) {
  val root = File(args.single())
  val owner = UUID.randomUUID()
  val item = UUID.randomUUID()
  var cache = CipherCache(root, 32)
  val downloads = mutableListOf<Pair<Long, Int>>()
  fun read(start: Long, size: Int, account: UUID = owner) {
    val output = ByteArray(size)
    cache.range(account, item, 4, start, output, {}) { first, bytes ->
      downloads.add(first to bytes.size)
      for (i in bytes.indices) bytes[i] = (first+i).toByte()
    }
    check(output.indices.all { output[it] == (start+it).toByte() })
  }
  read(4, 4)
  read(0, 14)
  check(downloads == listOf(4L to 4, 0L to 4, 8L to 6))
  cache = CipherCache(root, 32).also { it.recover() }
  read(0, 14)
  check(downloads.size == 3)
  read(0, 4, UUID.randomUUID())
  check(downloads.size == 4)
  check(runCatching { cache.range(owner, item, 4, 0, ByteArray(4), { error("denied") }) { _, _ -> } }.isFailure)
  read(4, 4)
  cache.resize(4)
  read(4, 4)
  check(downloads.size == 4)
  cache.logout(owner)
  read(4, 4)
  check(downloads.size == 5)
  println("PASS range reuse, partial hits, restart, access, isolation, eviction and logout")
}
