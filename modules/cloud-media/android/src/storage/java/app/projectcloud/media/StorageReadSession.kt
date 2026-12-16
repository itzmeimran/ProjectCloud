package app.projectcloud.media

import app.cloudspace.storage.EncryptedPart
import java.io.OutputStream
import java.net.URL
import java.util.UUID

/** Construct only from the authenticated manifest returned by the original-file grant service.
 * The signer must bind the same immutable provider version on every renewal. */
class StorageReadSession(
  private val owner: UUID, private val version: UUID, override val plainSize: Long,
  private val partSize: Int, private val segmentSize: Int, fileKey: ByteArray,
  private val authorize: () -> Unit, private val sign: (Boolean) -> URL
) : MediaReadSession {
  private val key = fileKey.copyOf()
  private var closed = false
  init { require(partSize in 5*1024*1024..8*1024*1024) { "Use private download for larger parts" } }
  private fun part(number: Int) = EncryptedPart(key,owner,version,plainSize,partSize,segmentSize,number)
  override val storedSize=part(part(1).count).let { it.storedOffset + it.storedLength }
  override fun checkAccess() {check(!closed); authorize()}
  override fun downloadUrl(renew:Boolean): URL { checkAccess(); return sign(renew) }
  override fun chunkAt(position:Long): Chunk {
    require(position in 0 until plainSize)
    val part = part((position / partSize).toInt()+1)
    return Chunk(part.offset,part.length.toInt(),part.storedOffset,part.storedLength.toInt())
  }
  override fun authenticate(chunk:Chunk,ciphertext:ByteArray): ByteArray {
    checkAccess()
    require(chunk==chunkAt(chunk.plainStart) && ciphertext.size==chunk.storedLength)
    val output=ByteArray(chunk.plainLength)
    var written=0
    try {
      part((chunk.plainStart / partSize).toInt()+1).decrypt(ciphertext.inputStream(),object:OutputStream() {
        override fun write(b:Int) { output[written++]=b.toByte() }
        override fun write(b:ByteArray,off:Int,len:Int) { b.copyInto(output,written,off,off+len); written+=len }
      })
      check(written==output.size)
      checkAccess()
      return output
    } catch (e:Throwable) { output.fill(0);throw e }
  }
  override fun close() {closed=true;key.fill(0)}
}

