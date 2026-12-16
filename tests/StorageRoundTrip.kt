package app.projectcloud.media

import app.cloudspace.storage.EncryptedPart
import java.io.ByteArrayOutputStream
import java.net.URL
import java.util.UUID
import java.nio.file.Files
import java.nio.ByteBuffer

fun main() {
  checkPlayerReads()
  val owner=UUID.randomUUID()
  val version=UUID.randomUUID()
  val key=ByteArray(32).also {java.security.SecureRandom().nextBytes(it)}
  val size=5*1024*1024
  val tail=ByteArray(321){it.toByte()}
  val total=size+tail.size.toLong()
  val part=EncryptedPart(key,owner,version,total,size,65536,2)
  val output=ByteArrayOutputStream()
  part.encrypt(tail.inputStream(),output)
  val temporary=Files.createTempFile("cloudspace-tink", ".enc")
  try {
    Files.write(temporary,output.toByteArray())
    part.openPlainChannel(Files.newByteChannel(temporary)).use { channel ->
      channel.position(220)
      val selected=ByteBuffer.allocate(32)
      check(channel.read(selected)==32 && selected.array().contentEquals(tail.copyOfRange(220,252)))
    }
  } finally {Files.delete(temporary)}
  val session=StorageReadSession(owner,version,total,size,65536,key,{}, {URL("https://example.invalid")})
  val chunk=session.chunkAt(total-1)
  check(chunk.plainStart==size.toLong() && chunk.storedStart==part.storedOffset)
  val bytes=output.toByteArray()
  check(session.authenticate(chunk,bytes).contentEquals(tail))
  bytes[bytes.lastIndex]=(bytes.last()+1).toByte()
  check(runCatching {session.authenticate(chunk,bytes)}.isFailure)
  session.close()
  check(runCatching {session.authenticate(chunk,output.toByteArray())}.isFailure)
  val cache=java.nio.file.Files.createTempDirectory("media-fixture").toFile()
  val privateDir=java.io.File(cache,"cloud-media-v1/"+owner).also {it.mkdirs()}
  val image=java.io.File(privateDir,"derived.png").also {it.writeBytes(tail)}
  var published=false
  val thumbVersion=UUID.randomUUID()
  uploadThumbnail(cache,image,object:ThumbnailUpload {
    override val owner=owner
    override val version=thumbVersion
    override fun takeFileKey()=key.copyOf()
    override fun put(number:Int,bytes:Long,write:(java.io.OutputStream)->Unit) {
      val body=ByteArrayOutputStream().also(write).toByteArray()
      check(body.size.toLong()==bytes && !body.contentEquals(tail))
      val decrypt=EncryptedPart(key,owner,thumbVersion,tail.size.toLong(),size,65536,number)
      val plain=ByteArrayOutputStream()
      decrypt.decrypt(body.inputStream(),plain)
      check(plain.toByteArray().contentEquals(tail))
    }
    override fun verifyAndPublish(logical:Long,stored:Long){check(logical==tail.size.toLong() && stored>logical);published=true}
    override fun close(){}
  })
  check(published && image.readBytes().contentEquals(tail))
  image.delete();privateDir.delete();privateDir.parentFile?.delete();cache.delete()
  println("PASS thumbnail Tink encryption, round trip, physical accounting and original preservation")
  println("PASS storage Tink part decrypt, tail offset, tamper rejection and closed session")
}
