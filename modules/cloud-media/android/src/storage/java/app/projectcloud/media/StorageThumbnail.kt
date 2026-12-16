package app.projectcloud.media

import app.cloudspace.storage.EncryptedPart
import java.io.File
import java.io.OutputStream
import java.util.UUID

/** The storage adapter creates a fresh derivative key/version and a conditional, immutable upload.
 * It owns URL signing, multipart reconciliation, provider verification and cleanup on failure.
 * The plaintext input must be one of CloudMedia's account-private outputs. */
interface ThumbnailUpload : AutoCloseable {
  val owner: UUID
  val version: UUID
  fun takeFileKey(): ByteArray
  fun put(number: Int, bytes: Long, write: (OutputStream) -> Unit)
  fun verifyAndPublish(logical: Long, stored: Long)
}
fun uploadThumbnail(cacheDir:File,thumbnail:File,upload:ThumbnailUpload) {
  upload.use { ticket ->
    val root=File(File(cacheDir,"cloud-media-v1"),ticket.owner.toString()).canonicalFile
    val source=thumbnail.canonicalFile
    require(source.parentFile==root && source.isFile)
    val total=source.length()
    require(total in 1..32L*1024*1024)
    val key=ticket.takeFileKey()
    try {
      val partSize=5*1024*1024
      val count=((total+partSize-1)/partSize).toInt()
      var stored=0L
      for(number in 1..count) {
        val part=EncryptedPart(key,ticket.owner,ticket.version,total,partSize,65536,number)
        ticket.put(number,part.storedLength) { sink ->
          source.inputStream().use { input ->
            input.channel.position(part.offset)
            part.encrypt(input,sink)
          }
        }
        stored+=part.storedLength
      }
      ticket.verifyAndPublish(total,stored)
    } finally {key.fill(0)}
  }
}
