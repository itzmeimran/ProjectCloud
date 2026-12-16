package app.projectcloud.media

import java.io.File
import java.util.UUID

/** Only authenticated-session adapters may use this cache. Bytes remain encrypted on disk. */
class CipherCache(cacheDir: File, val limit: Long) {
  private val root = File(cacheDir, "media-cipher-v1")
  init { require(limit >= 0) }
  private fun folder(owner: UUID, file: UUID) = File(File(root, owner.toString()), file.toString())
  private fun trim() {
    val entries = root.walkTopDown().filter { it.isFile }.toList().sortedBy { it.lastModified() }
    var size = entries.sumOf { it.length() }
    for (entry in entries) {
      if (size <= limit) break
      val bytes = entry.length()
      if (entry.delete()) size -= bytes
    }
  }
  @Synchronized fun recover() {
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
      trim()
    } finally { temporary.delete() }
  }
  @Synchronized fun read(owner: UUID, file: UUID, objectId: UUID): ByteArray? {
    val entry = File(folder(owner,file),objectId.toString())
    if (!entry.isFile || entry.length() > minOf(limit,16L*1024*1024)) return null
    entry.setLastModified(System.currentTimeMillis())
    return entry.readBytes()
  }
  @Synchronized fun invalidate(owner: UUID, file: UUID) { check(folder(owner,file).deleteRecursively()) }
  @Synchronized fun logout(owner: UUID) { check(File(root,owner.toString()).deleteRecursively()) }
}
