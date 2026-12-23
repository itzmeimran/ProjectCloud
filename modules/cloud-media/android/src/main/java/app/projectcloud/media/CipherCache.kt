package app.projectcloud.media

import java.io.File
import java.util.UUID

/** Only authenticated-session adapters may use this cache. Bytes remain encrypted on disk. */
class CipherCache(cacheDir: File, limit: Long) {
  var limit = limit
    private set
  private val entries = LinkedHashMap<File, Long>()
  private var used = 0L
  private var indexed = false
  @Synchronized fun resize(bytes: Long) {
    require(bytes >= 0)
    limit = bytes
    trim()
  }
  private val root = File(cacheDir, "media-cipher-v1")
  init { require(limit >= 0) }
  private fun folder(owner: UUID, file: UUID) = File(File(root, owner.toString()), file.toString())
  private fun trim() {
    if (!indexed) {
      entries.clear()
      root.walkTopDown().filter { it.isFile }.sortedBy { it.lastModified() }.forEach { entries[it] = it.length() }
      used = entries.values.sum()
      indexed = true
    }
    val iterator = entries.iterator()
    while (used > limit && iterator.hasNext()) {
      val (entry, bytes) = iterator.next()
      if (entry.delete() || !entry.exists()) {
        iterator.remove()
        used -= bytes
      }
    }
  }
  @Synchronized fun recover() {
    indexed = false
    root.walkTopDown().filter { it.isFile && it.name.endsWith(".part") }.forEach { it.delete() }
    trim()
  }
  @Synchronized fun store(owner: UUID, file: UUID, objectId: UUID, encrypted: ByteArray) {
    if (encrypted.size > limit || encrypted.size > 16*1024*1024) return
    val folder = folder(owner,file)
    folder.mkdirs()
    val output = File(folder,objectId.toString())
    val temporary = File.createTempFile("write-", ".part",folder)
    try {
      temporary.outputStream().use { it.write(encrypted) }
      check(temporary.renameTo(output))
      used += encrypted.size - (entries.remove(output) ?: 0L)
      entries[output] = encrypted.size.toLong()
      trim()
    } finally { temporary.delete() }
  }
  @Synchronized fun read(owner: UUID, file: UUID, objectId: UUID): ByteArray? {
    val entry = File(folder(owner,file),objectId.toString())
    if (!entry.isFile || entry.length() > minOf(limit,16L*1024*1024)) return null
    entry.setLastModified(System.currentTimeMillis())
    entries.remove(entry)?.let { entries[entry] = it }
    return entry.readBytes()
  }
  @Synchronized fun invalidate(owner: UUID, file: UUID) { indexed=false; check(folder(owner,file).deleteRecursively()) }
  @Synchronized fun logout(owner: UUID) { indexed=false; check(File(root,owner.toString()).deleteRecursively()) }

  // Split adaptive network windows at fixed segment boundaries so seeks and
  // different connection speeds can reuse the same encrypted bytes.
  fun range(account: UUID, version: UUID, segment: Int, first: Long, bytes: ByteArray,
            access: () -> Unit, download: (Long, ByteArray) -> Unit) {
    access()
    fun id(offset: Int) = UUID.nameUUIDFromBytes("range:${first+offset}:$segment".toByteArray())
    var missing = -1
    fun fill(end: Int) {
      if (missing < 0) return
      val data = if (end - missing == bytes.size) bytes else ByteArray(end - missing)
      download(first + missing, data)
      if (data !== bytes) data.copyInto(bytes, missing)
      for (offset in missing until end step segment) {
        val block = bytes.copyOfRange(offset, minOf(offset + segment, end))
        synchronized(this) {
          access()
          runCatching { store(account, version, id(offset), block) }
        }
      }
      missing = -1
    }
    for (offset in bytes.indices step segment) {
      val data = runCatching { read(account, version, id(offset)) }.getOrNull()
      if (data == null || data.size != minOf(segment, bytes.size-offset)) {
        if (missing < 0) missing = offset
      } else {
        fill(offset)
        data.copyInto(bytes, offset)
      }
    }
    fill(bytes.size)
    access()
  }
}
