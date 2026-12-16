package app.projectcloud.media

import android.media.MediaDataSource
import app.cloudspace.storage.EncryptedPart
import java.io.EOFException
import java.io.IOException
import java.net.URL
import java.nio.ByteBuffer
import java.nio.channels.SeekableByteChannel
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

/** Tink performs header parsing, segment selection and verification within each existing storage part. */
class SeekableStorageSource(private val owner:UUID, private val version:UUID, private val total:Long,
  private val partSize:Int, private val segment:Int, key:ByteArray, private val access:()->Unit,
  private val sign:(Boolean)->URL):MediaDataSource() {
  private val secret=key.copyOf()
  private fun part(n:Int)=EncryptedPart(secret,owner,version,total,partSize,segment,n)
  private val physical=part(part(1).count).let {it.storedOffset+it.storedLength}
  private var current=0
  private var reader:SeekableByteChannel?=null
  private var closed=false
  override fun getSize()=total
  @Synchronized override fun readAt(position:Long,target:ByteArray,offset:Int,size:Int):Int {
    check(!closed)
    access()
    require(position>=0 && offset>=0 && size in 0..target.size-offset)
    if(size==0)return 0
    if(position>=total)return -1
    val number=(position/partSize+1).toInt()
    if(number!=current) {
      reader?.close()
      current=0
      val frame=part(number)
      reader=frame.openPlainChannel(RangeChannel(frame.storedOffset,frame.storedLength,physical,owner,version,sign,access))
      current=number
    }
    val amount=minOf(size,65536,(total-position).coerceAtMost(65536L).toInt(),partSize-(position%partSize).toInt())
    val output=ByteArray(amount)
    try {
      val channel=requireNotNull(reader)
      channel.position(position%partSize)
      val count=channel.read(ByteBuffer.wrap(output))
      if(count<=0) throw EOFException()
      access()
      output.copyInto(target,offset,0,count)
      return count
    } finally {output.fill(0)}
  }
  @Synchronized override fun close(){closed=true;try {reader?.close()} finally {reader=null;secret.fill(0)}}
}

private class RangeChannel(val base:Long,val length:Long,val total:Long,val owner:UUID,val version:UUID,val sign:(Boolean)->URL,val access:()->Unit):SeekableByteChannel {
  private var pos=0L
  private var open=true
  override fun isOpen()=open
  override fun close(){open=false}
  override fun size()=length
  override fun position()=pos
  override fun position(n:Long):SeekableByteChannel {require(n>=0);pos=n;return this}
  override fun truncate(size:Long):SeekableByteChannel=throw UnsupportedOperationException()
  override fun write(src:ByteBuffer):Int=throw UnsupportedOperationException()
  override fun read(dst:ByteBuffer):Int {
    check(open);access()
    if(!dst.hasRemaining())return 0
    if(pos>=length)return -1
    val bytes=ByteArray(minOf(length-pos,dst.remaining().toLong(),1048576L).toInt())
    val first=base+pos
    val last=first+(bytes.size-1)
    var renew=false
    repeat(3) { attempt ->
      val url=sign(renew)
      require(url.protocol=="https" && url.host=="s3.eu-central-003.backblazeb2.com" && url.port == -1 &&
        url.userInfo==null && (url.path.startsWith("/project-cloud/uploads/") ||
          url.path == "/project-cloud/users/$owner/objects/$version"))
      val conn=url.openConnection() as HttpsURLConnection
      try {
        conn.instanceFollowRedirects=false
        conn.useCaches=false;conn.connectTimeout=8000;conn.readTimeout=12000
        conn.setRequestProperty("Range","bytes=$first-$last")
        conn.setRequestProperty("Accept-Encoding","identity")
        val code=conn.responseCode
        if(code in listOf(401,403) && !renew){renew=true;return@repeat}
        if(code in 500..599 && attempt<2)return@repeat
        if(code!=206 || conn.getHeaderField("Content-Range")!="bytes $first-$last/$total")throw IOException("Invalid media range")
        conn.inputStream.use { input ->
          java.io.DataInputStream(input).readFully(bytes)
          if(input.read()!=-1) throw IOException("Excess range bytes")
        }
        dst.put(bytes);pos+=bytes.size;return bytes.size
      } catch(e:java.net.SocketTimeoutException){if(attempt==2)throw e}
        catch(e:java.net.SocketException){if(attempt==2)throw e}
        catch(e:EOFException){if(attempt==2)throw e}
      finally {conn.disconnect()}
    }
    throw IOException("Range unavailable")
  }
}
