package app.projectcloud.media

import app.cloudspace.storage.EncryptedPart
import app.cloudspace.storage.BufferedRangeChannel
import java.io.ByteArrayOutputStream
import java.net.URL
import java.net.URLStreamHandler
import java.security.cert.Certificate
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

fun checkPlayerReads() {
  check(BufferedRangeChannel.nextWindow(65536,65536,1000000L,65536)==262144)
  check(BufferedRangeChannel.nextWindow(65536,262144,5000000000L,327680)==65536)
  check(BufferedRangeChannel.nextWindow(1048576,1048576,1000000L,2097152)==2097152)
  // A 375 ms first response grows to 128 KiB, then 512 KiB on a fast link.
  check(BufferedRangeChannel.nextWindow(65536,65536,375000000L,65536)==131072)
  check(BufferedRangeChannel.nextWindow(65536,524288,1000000L,720896)==1048576)
  check(BufferedRangeChannel.nextWindow(65536,1048576,1000000L,1769472)==2097152)
  val owner = UUID.randomUUID()
  val version = UUID.randomUUID()
  val key = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }
  val size = 5 * 1024 * 1024
  val plain = ByteArray(size + 70000) { (it % 251).toByte() }
  val body = ByteArrayOutputStream()
  for (index in 1..2) {
    val part = EncryptedPart(key, owner, version, plain.size.toLong(), size, 65536, index)
    part.encrypt(plain.inputStream(part.offset.toInt(),part.length.toInt()),body)
  }
  val encrypted = body.toByteArray()
  var requests = 0
  var renewed = false
  var received = 0
  var allowed = true
  var wrongRange = false
  val url = URL(null,"https://s3.eu-central-003.backblazeb2.com/project-cloud/users/$owner/objects/$version",
    object: URLStreamHandler() {
      override fun openConnection(url:URL) = object: HttpsURLConnection(url) {
        override fun connect() {}
        override fun disconnect() {}
        override fun usingProxy() = false
        override fun getCipherSuite() = "test"
        override fun getLocalCertificates(): Array<Certificate>? = null
        override fun getServerCertificates(): Array<Certificate> = emptyArray()
        override fun getResponseCode() = when(++requests) { 1 -> 403; 2 -> 503; else -> 206 }
        override fun getHeaderField(key:String):String? {
          if(key!="Content-Range" || wrongRange) return null
          return "bytes " + getRequestProperty("Range").substringAfter("=") + "/" + encrypted.size
        }
        override fun getInputStream():java.io.InputStream {
          val (first,last) = getRequestProperty("Range").substringAfter("=").split("-").map { it.toInt() }
          received += last-first+1
          return encrypted.inputStream(first,last-first+1)
        }
      }
    })
  fun source()=SeekableStorageSource(owner,version,plain.size.toLong(),size,65536,key,{check(allowed)}) {
    if(it) renewed=true
    url
  }
  val target=ByteArray(2048)
  source().use { stream ->
    var pos=0
    while(pos<1048576) {
      val count=stream.readAt(pos.toLong(),target,0,target.size)
      check(count>0 && target.copyOf(count).contentEquals(plain.copyOfRange(pos,pos+count)))
      pos+=count
    }
    check(requests<=7 && received<plain.size/2)
    for (offset in listOf(size-50, size, size+68000, 10, 66000)) {
      val read=stream.readAt(offset.toLong(),target,0,target.size)
      check(read>0 && target.copyOf(read).contentEquals(plain.copyOfRange(offset,offset+read)))
    }
    check(renewed && received < plain.size)
    allowed=false
    check(runCatching { stream.readAt(0,target,0,1) }.isFailure)
  }
  allowed=true
  wrongRange=true
  source().use { check(runCatching { it.readAt(0,target,0,1) }.isFailure) }
  wrongRange=false
  encrypted[1000]=(encrypted[1000]+1).toByte()
  target.fill(42)
  source().use { check(runCatching { it.readAt(0,target,0,1) }.isFailure) }
  check(target.all { it==42.toByte() })
  println("PASS Tink player reads across parts, seeks, renewal, retry, invalid ranges, revocation and tampering")
}
