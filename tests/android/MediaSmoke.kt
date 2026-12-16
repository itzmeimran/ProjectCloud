package app.projectcloud.media

import android.graphics.*
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.media.MediaMetadataRetriever
import android.os.ParcelFileDescriptor
import java.io.*
import java.net.*
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import java.security.cert.Certificate

// Run in a fresh app_process on an emulator. The first argument names a disposable directory.
fun main(args: Array<String>) {
  val root = File(args.single())
  val startTime=android.os.SystemClock.elapsedRealtime()
  val raw=Bitmap.createBitmap(4000,3000,Bitmap.Config.ARGB_8888)
  raw.eraseColor(Color.TRANSPARENT)
  val png=File(root,"transparent.png")
  png.outputStream().use { check(raw.compress(Bitmap.CompressFormat.PNG,100,it)) }
  raw.recycle()
  val bitmap=decode(ImageDecoder.createSource(png),256)
  check(bitmap.width==256 && bitmap.height==192 && Color.alpha(bitmap.getPixel(0,0))==0)
  bitmap.recycle()
  check(runCatching {decode(ImageDecoder.createSource(java.nio.ByteBuffer.wrap(byteArrayOf(1,2,3))),128)}.isFailure)
  check(fit(16,24,128)==(16 to 24))
  println("PASS high-resolution transparent image, corrupt input and no upscaling")
  val small=Bitmap.createBitmap(48,24,Bitmap.Config.ARGB_8888)
  val jpeg=File(root,"rotated.jpg")
  jpeg.outputStream().use {check(small.compress(Bitmap.CompressFormat.JPEG,95,it))}
  // APP1 Exif, big-endian TIFF with orientation 6. No application context needed.
  val original=jpeg.readBytes()
  val app1=byteArrayOf(-1,-31,0,34,69,120,105,102,0,0,77,77,0,42,0,0,0,8,0,1,1,18,0,3,0,0,0,1,0,6,0,0,0,0,0,0)
  jpeg.writeBytes(original.take(2).toByteArray()+app1+original.drop(2).toByteArray())
  val oriented=decode(ImageDecoder.createSource(jpeg),128)
  check(oriented.width==24 && oriented.height==48)
  oriented.recycle()
  val webp=File(root,"small.webp")
  webp.outputStream().use {check(small.compress(Bitmap.CompressFormat.WEBP,80,it))}
  check(decode(ImageDecoder.createSource(webp),128).width==48)
  small.recycle()
  val gif=File(root,"animated.gif")
  val frame=byteArrayOf(33,-7,4,0,10,0,0,0,44,0,0,0,0,1,0,1,0,0,2,2,68,1,0)
  gif.writeBytes("GIF89a".toByteArray()+byteArrayOf(1,0,1,0,-128,0,0,0,0,0,-1,-1,-1)+frame+frame+byteArrayOf(59))
  check(decode(ImageDecoder.createSource(gif),128).width==1)
  check(ImageDecoder.decodeDrawable(ImageDecoder.createSource(gif)) is android.graphics.drawable.AnimatedImageDrawable)
  println("PASS JPEG orientation, WebP and animated GIF still frame")
  println("HEIC decoder advertised="+ImageDecoder.isMimeTypeSupported("image/heic"))
  val account = UUID.randomUUID()
  val item = UUID.randomUUID()
  val objectId = UUID.randomUUID()
  val cache = CipherCache(root,8)
  cache.store(account,item,objectId,byteArrayOf(1,2,3,4,5,6))
  check(cache.read(UUID.randomUUID(),item,objectId)==null)
  check(cache.read(account,item,objectId)!!.size==6)
  Thread.sleep(10)
  cache.store(account,item,UUID.randomUUID(),ByteArray(6))
  check(cache.read(account,item,objectId)==null)
  cache.invalidate(account,item)
  cache.recover()
  cache.logout(account)
  println("PASS cache isolation, LRU and invalidation")

  val interrupted=File(root,"media-cipher-v1/incomplete.part")
  interrupted.parentFile?.mkdirs()
  interrupted.writeBytes(byteArrayOf(1))
  cache.recover()
  check(!interrupted.exists())
  val audio=File(root,"sample.mp3")
  val audioReader=MediaMetadataRetriever()
  try {
    audioReader.setDataSource(object:android.media.MediaDataSource(){
      val input=RandomAccessFile(audio,"r")
      override fun getSize()=input.length()
      override fun readAt(position:Long,buffer:ByteArray,offset:Int,size:Int):Int {input.seek(position);return input.read(buffer,offset,size)}
      override fun close()=input.close()
    })
    check(requireNotNull(audioReader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)).toLong()>0)
  } finally {audioReader.release()}
  println("PASS process-recovery cleanup and MP3 duration")
  val large = File(root,"large.mp4")
  val total = 10L*1024*1024*1024
  val sample = File(root,"sample.mp4").readBytes()
  RandomAccessFile(large,"rw").use { file ->
    file.write(sample)
    file.writeInt(1); file.writeBytes("free"); file.writeLong(total-sample.size)
    file.setLength(total)
    file.seek(total-4); file.write(byteArrayOf(1,2,3,4))
  }
  val media=MediaMetadataRetriever()
  try {
    media.setDataSource(object: android.media.MediaDataSource() {
      val fd=RandomAccessFile(large,"r")
      override fun getSize()=fd.length()
      override fun readAt(position:Long,buffer:ByteArray,offset:Int,size:Int):Int {fd.seek(position);return fd.read(buffer,offset,size)}
      override fun close()=fd.close()
    })
    check(requireNotNull(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)).toLong()>0)
    val frame=requireNotNull(media.getScaledFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,64,64))
    frame.recycle()
  } finally { media.release() }
  println("PASS native video metadata and frame from 10 GiB sparse MP4")

  var requests=0
  var allow=true
  var authenticate=true
  val fakeUrl=URL(null,"https://fixture.invalid/media",object:URLStreamHandler(){
    override fun openConnection(url:URL)=object:HttpsURLConnection(url) {
      override fun connect(){}; override fun disconnect(){}; override fun usingProxy()=false
      override fun getCipherSuite()="fixture"
      override fun getLocalCertificates():Array<Certificate>?=null
      override fun getServerCertificates():Array<Certificate> = emptyArray()
      override fun getResponseCode()=if (++requests==1) 403 else 206
      override fun getHeaderField(key:String)=if(key=="Content-Range") "bytes ${total-4}-${total-1}/$total" else null
      override fun getInputStream():InputStream {
        check(getRequestProperty("Range")=="bytes=${total-4}-${total-1}")
        val data=ByteArray(4)
        RandomAccessFile(large,"r").use { it.seek(total-4);it.readFully(data) }
        return data.inputStream()
      }
    }
  })
  val session=object:MediaReadSession {
    override val plainSize=total
    override val storedSize=total
    override fun checkAccess(){ check(allow) }
    override fun chunkAt(position:Long)=Chunk(total-4,4,total-4,4)
    override fun downloadUrl(renew:Boolean):URL { if(requests==1) check(renew);return fakeUrl }
    override fun authenticate(chunk:Chunk,ciphertext:ByteArray):ByteArray {check(authenticate);return ciphertext.copyOf()}
    override fun close(){}
  }
  val result=ByteArray(2)
  EncryptedMediaSource(session).use { stream ->
    check(stream.readAt(total-3,result,0,2)==2 && result.contentEquals(byteArrayOf(2,3)))
    check(stream.readAt(total-1,result,0,2)==1 && requests==2)
    allow=false
    check(runCatching { stream.readAt(total-1,result,0,1) }.isFailure)
  }
  allow=true;authenticate=false
  result.fill(9)
  EncryptedMediaSource(session).use { stream -> check(runCatching { stream.readAt(total-4,result,0,2) }.isFailure) }
  check(result.all { it==9.toByte() })
  println("PASS high-offset seek, renewal, chunk reuse, revocation and rejection before copy (mock transport and authenticator)")

  val pdf=File(root,"many.pdf")
  val doc = PdfDocument()
  try {
    repeat(250) { i ->
      val page=doc.startPage(PdfDocument.PageInfo.Builder(600,800,i+1).create())
      page.canvas.drawColor(Color.BLUE); doc.finishPage(page)
    }
    pdf.outputStream().use { doc.writeTo(it) }
  }
  finally { doc.close() }
  PdfRenderer(ParcelFileDescriptor.open(pdf,ParcelFileDescriptor.MODE_READ_ONLY)).use { renderer ->
    check(renderer.pageCount==250)
    val image=pageBitmap(renderer,249,512)
    check(image.width==384 && image.height==512 && image.getPixel(0,0)==Color.BLUE)
    image.recycle()
  }
  println("PASS native rendering of page 250 at 384 x 512")
  println("Elapsed ms=" + (android.os.SystemClock.elapsedRealtime()-startTime) + " process PSS KiB=" + android.os.Debug.getPss())
  large.delete()
}
