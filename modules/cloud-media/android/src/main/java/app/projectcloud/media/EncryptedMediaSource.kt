package app.projectcloud.media

import android.media.MediaDataSource
import java.io.EOFException
import java.io.IOException
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** Implemented by the transfer and key services for one authorized immutable file version. */
interface MediaReadSession : AutoCloseable {
  val plainSize: Long
  val storedSize: Long
  val cache: EncryptedChunkCache? get() = null
  fun checkAccess()
  fun chunkAt(position: Long): Chunk
  fun downloadUrl(renew: Boolean): URL
  fun authenticate(chunk: Chunk, ciphertext: ByteArray): ByteArray
}
/** A binding must scope reads to the authorized owner, item, immutable version and chunk. */
interface EncryptedChunkCache {
  fun read(chunk: Chunk): ByteArray?
  fun store(chunk: Chunk, bytes: ByteArray)
  fun invalidate(chunk: Chunk)
}
data class Chunk(val plainStart: Long, val plainLength: Int, val storedStart: Long, val storedLength: Int)

/** Supply to MediaPlayer.setDataSource(source). One authenticated chunk is retained per player. */
class EncryptedMediaSource(private val session: MediaReadSession) : MediaDataSource() {
  private var cached: Chunk? = null
  private var clear = ByteArray(0)
  private var closed = false
  override fun getSize() = session.plainSize

  @Synchronized override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
    check(!closed)
    require(position >= 0 && offset >= 0 && size in 0..buffer.size - offset)
    session.checkAccess()
    if (size == 0) return 0
    if (position >= session.plainSize) return -1
    val part = session.chunkAt(position)
    require(part.plainLength in 1..8388608 && part.storedLength in 1..16777216)
    require(part.plainStart in 0..session.plainSize - part.plainLength && position - part.plainStart in 0 until part.plainLength.toLong())
    require(part.storedStart in 0..session.storedSize - part.storedLength)
    if (cached != part) {
      clear.fill(0)
      cached = null
      val disk = session.cache
      val saved = disk?.read(part)
      val opened = if (saved?.size == part.storedLength) runCatching { session.authenticate(part,saved) }.getOrNull() else null
      if (opened != null) clear = opened else {
        if (saved != null) disk?.invalidate(part)
        val bytes = retrieve(part)
        clear = session.authenticate(part, bytes)
        if (clear.size == part.plainLength) disk?.store(part,bytes)
      }
      if (clear.size != part.plainLength) { clear.fill(0); throw IOException("Chunk length mismatch") }
      cached = part
    }
    session.checkAccess()
    val within = (position - part.plainStart).toInt()
    val length = minOf(size, clear.size - within)
    clear.copyInto(buffer, offset, within, within + length)
    return length
  }
  private fun retrieve(part: Chunk): ByteArray {
    val end = part.storedStart + (part.storedLength - 1)
    var renew = false
    repeat(3) { attempt ->
      session.checkAccess()
      val connection = session.downloadUrl(renew).openConnection() as HttpsURLConnection
      try {
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 8000
        connection.readTimeout = 12000
        connection.setRequestProperty("Accept-Encoding", "identity")
        connection.setRequestProperty("Range", "bytes=${part.storedStart}-$end")
        val status = connection.responseCode
        if (status in listOf(401,403) && !renew) { renew = true; return@repeat }
        if (status in 500..599 && attempt < 2) return@repeat
        if (status != 206 || connection.getHeaderField("Content-Range") != "bytes ${part.storedStart}-$end/${session.storedSize}")
          throw IOException("Invalid media range response")
        val bytes = ByteArray(part.storedLength)
        connection.inputStream.use { input ->
          java.io.DataInputStream(input).readFully(bytes)
          if (input.read() != -1) throw IOException("Oversized media range")
        }
        return bytes
      } catch (e: java.net.SocketException) { if (attempt == 2) throw e }
        catch (e: java.net.SocketTimeoutException) { if (attempt == 2) throw e }
        catch (e: EOFException) { if (attempt == 2) throw e }
      finally { connection.disconnect() }
    }
    throw IOException("Media authorization expired")
  }
  @Synchronized override fun close() {
    if (closed) return
    closed = true
    clear.fill(0)
    cached = null
    session.close()
  }
}

