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
  val base = "https://s3.eu-central-003.backblazeb2.com/project-cloud/"
  fun read(path: String) = app.cloudspace.storage.BucketUrl.requireFile(URL(base + path), owner, version)
  read("users/$owner/files/$version.enc")
  read("$owner/Day%202/%C3%A9%23%25.jpg")
  for (path in listOf("${UUID.randomUUID()}/file", "$owner/%2e%2e/file", "$owner/a%2fb")) {
    check(runCatching { read(path) }.isFailure)
  }
  val key=ByteArray(32).also {java.security.SecureRandom().nextBytes(it)}
  val size=5*1024*1024
  val tail=ByteArray(321){it.toByte()}
  val total=size+tail.size.toLong()
  val part=EncryptedPart(key,owner,version,total,size,65536,2)
  val output=ByteArrayOutputStream()
  part.encrypt(tail.inputStream(),output)
  val copyKey=ByteArray(32).also {java.security.SecureRandom().nextBytes(it)}
  val copy=EncryptedPart(copyKey,owner,UUID.randomUUID(),total,size,65536,2)
  val copied=ByteArrayOutputStream()
  part.reencrypt(output.toByteArray().inputStream(),copy,copied)
  check(!copied.toByteArray().contentEquals(output.toByteArray()))
  val recovered=ByteArrayOutputStream()
  copy.decrypt(copied.toByteArray().inputStream(),recovered)
  check(recovered.toByteArray().contentEquals(tail))
  check(runCatching {part.decrypt(copied.toByteArray().inputStream(),ByteArrayOutputStream())}.isFailure)
  check(runCatching {part.reencrypt(output.toByteArray().inputStream(),part,ByteArrayOutputStream())}.isFailure)
  val corrupted=output.toByteArray()
  corrupted[0]=(corrupted[0]+1).toByte()
  check(runCatching {part.reencrypt(corrupted.inputStream(),copy,ByteArrayOutputStream())}.isFailure)
  println("PASS independent encrypted copy, wrong key, same context and tamper rejection")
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
