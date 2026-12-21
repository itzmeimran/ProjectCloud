package app.cloudspace.smoke

import android.app.*
import android.os.Bundle
import android.util.*
import java.net.*
import java.io.*
import java.security.*
import java.security.cert.Certificate
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import app.cloudspace.storage.*
import org.json.JSONObject

const val TAG="CloudQueueSmoke"
val account=UUID.fromString("00000000-0000-4000-8000-000000000001")
const val size=5242880
const val total=4L*size+123L
class Fixture: Application() {
 override fun onCreate() {
  super.onCreate()
  URL.setURLStreamHandlerFactory { scheme -> if(scheme=="https") object:URLStreamHandler(){
    override fun openConnection(u:URL)=Reply(u,filesDir)
  } else null }
  Transfers.session=object:StorageSession {
   override val endpoint=URL("https://test.invalid/function")
   override fun accessTokenFor(a:UUID)=if(a==account) "fixture" else null
  }
 }
}
open class Reply(u:URL,val dir:File):HttpsURLConnection(u) {
 val request=ByteArrayOutputStream()
 override fun getOutputStream()=request
 override fun connect(){}
 @Volatile var stopped=false
 override fun disconnect(){stopped=true}
 override fun usingProxy()=false
 override fun getCipherSuite()="fixture"
 override fun getLocalCertificates():Array<Certificate>?=null
 override fun getServerCertificates():Array<Certificate> = emptyArray()
 val api=url.host=="test.invalid"
 val state=File(dir,"remote")
 // A provider read is bound to a version and a byte range, not a request counter.
 val source by lazy { url.path.startsWith("/project-cloud/uploads/") }
 fun ciphertext(i:Int) = File(dir,"cipher"+(if(source) i+10 else i))
 val n by lazy {
  if(requestMethod!="GET") url.query.substringAfterLast('&').toInt()
  else {
   val range=requireNotNull(getRequestProperty("Range"))
   var offset=0L
   (1..5).first { i ->
    val start=offset
    offset+=ciphertext(i).length()
    range=="bytes=$start-${offset-1}"
   }
  }
 }
 // The driver kills the process here, after the receipt or partial write.
 // The marker survives the kill, so a recovery attempt passes through.
 fun interruptOnce(stage:String) {
  if(File(dir,"hold-$stage").createNewFile()){
   Log.i(TAG,"INTERRUPT $stage")
   while(!stopped) Thread.sleep(100)
   throw IOException("Stopped")
  }
 }
 override fun getResponseCode():Int {
  if(api) return if(getRequestProperty("Authorization")=="Bearer fixture") 200 else 401
  if(requestMethod=="GET") return 206
  File(dir,"cipher$n").writeBytes(request.toByteArray())
  val fields=url.query.split("&")
  if(fields[1].toLong()<System.currentTimeMillis()) {
   Log.i(TAG,"403 expired part $n")
   return 403
  }
  Log.i(TAG,"PUT $n")
  val part=EncryptedPart(Base64.decode(fields[0],10),account,UUID.fromString(File(dir,"version").readText()),total,size,65536,n)
  check(request.size().toLong()==part.storedLength)
  val output=File(dir,"receipt$n")
  check(!output.exists()){"duplicate part"}
  val tmp=File(dir,"temp$n")
  tmp.outputStream().use { part.decrypt(request.toByteArray().inputStream(),it) }
  check(tmp.renameTo(output))
  Log.i(TAG,"accepted $n")
  if(n==3 && File(dir,"original").exists()) interruptOnce("copy")
  return 200
 }
 override fun getHeaderField(name:String):String?=when(name){
 "ETag" -> "receipt-$n"
 "Content-Length" -> ciphertext(n).length().toString()
 "Content-Range" -> "bytes "+getRequestProperty("Range").removePrefix("bytes=")+"/"+(1..5).sumOf{ciphertext(it).length()}
 else -> null
 }
 override fun getInputStream():InputStream {
  if(!api) {
   val number=n
   Log.i(TAG,"GET $number original=$source")
   val stream=ciphertext(number).inputStream()
   if(source || number!=3) return stream
   return object:FilterInputStream(stream){
    var count=0
    override fun read(bytes:ByteArray,off:Int,len:Int):Int {
     if(count>=1048576) interruptOnce("download")
     val read=super.read(bytes,off,len)
     if(read>0)count+=read
     return read
    }
   }
  }
  val body=JSONObject(request.toString())
  val id=body.getString("version")
  val action=body.getString("action")
  val answer=JSONObject().put("owner",account.toString()).put("version",id).put("segment",65536).put("partSize",size).put("total",total).put("count",5)
  val status=if(state.exists())state.readText() else "missing"
  val receipts=(1..5).filter{File(dir,"receipt$it").exists()}
  Log.i(TAG,"$action $status receipts=$receipts")
  when(action){
   "read" -> {
    val old=File(dir,"original").takeIf { it.exists() }?.readText()==id
    check(old || (File(dir,"version").readText()==id && status=="complete"))
    val key=File(dir,if(old) "oldkey" else "key").readText()
    val path=if(old) "uploads/$id" else "$account/Trips/Day%202/copy.mp4"
    answer.put("dek",key).put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/$path")
      .put("sha256",File(dir,"digest").readText())
   }
   "reserve" -> {
    check(status!="paused")
    check(body.getLong("total")==total)
    File(dir,"version").writeText(id)
    File(dir,"digest").writeText(body.getString("sha256"))
    val rejected=File(dir,"rejectedVersion")
    if(!rejected.exists()){
      rejected.writeText(id)
      state.writeText("failed")
    }else{
      check(rejected.readText()!=id)
      state.writeText("running")
    }
    val key=File(dir,"key")
    if(!key.exists()) key.writeText(Base64.encodeToString(ByteArray(32).also{SecureRandom().nextBytes(it)},2))
   }
   "pause" -> state.writeText("paused")
   "resume" -> state.writeText("running")
   "status" -> answer.put("status",status)
   "list" -> answer.put("parts",org.json.JSONArray(receipts))
   "part" -> {
    check(status=="running")
    val num=body.getInt("number")
    val key=Base64.decode(File(dir,"key").readText(),2)
    val expiry=System.currentTimeMillis()+180000
    answer.put("dek",Base64.encodeToString(key,2)).put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/$account/.projectcloud/uploads/$id?"+Base64.encodeToString(key,10)+"&"+expiry+"&"+num)
   }
   "stage" -> {
    check(receipts.size==5)
    val sha=MessageDigest.getInstance("SHA-256")
    for(i in receipts) File(dir,"receipt$i").inputStream().use {input->
      val buf=ByteArray(65536)
      while(true){val read=input.read(buf); if(read<0)break;sha.update(buf,0,read)}
    }
    val hash=sha.digest().joinToString(""){"%02x".format(it)}
    check(hash==File(dir,"digest").readText())
    if(File(dir,"original").exists()){
      check(File(dir,"version").readText()!=File(dir,"original").readText())
      check(File(dir,"key").readText()!=File(dir,"oldkey").readText())
      for(i in 1..5) {
        check(!File(dir,"cipher$i").readBytes().contentEquals(File(dir,"cipher${i+10}").readBytes()))
      }
      Log.i(TAG,"PASS independent copy $hash")
    }
    Log.i(TAG,"PASS sha256=$hash")
    state.writeText("complete")
    answer.put("status","complete")
   }
  }
  return answer.toString().byteInputStream()
 }
}
class Smoke:Activity(){
 override fun onCreate(saved:Bundle?){
  super.onCreate(saved)
  Thread {
   try{
    val c=applicationContext
    val action=intent.getStringExtra("action")?:"status"
    val who=account.toString()
    val file=File(filesDir,"source")
    if(!file.exists())file.outputStream().use {out->
     for(i in 1..4)out.write(ByteArray(size){i.toByte()})
     out.write(ByteArray(123){5})
    }
    if(action=="recover"){
      val ids=Transfers.list(c,who)
      check(ids.isNotEmpty())
      check(Transfers.list(c,UUID.randomUUID().toString()).isEmpty())
      Log.i(TAG,"Recovered $ids")
      return@Thread
    }
    if(action=="retryUpload"){
      Transfers.command(c,File(filesDir,"uploadId").readText(),"retry")
      File(filesDir,"retryStarted").writeText("ok")
      return@Thread
    }
    if(action=="copy"){
      val original=File(filesDir,"version").readText()
      File(filesDir,"original").writeText(original)
      check(File(filesDir,"key").renameTo(File(filesDir,"oldkey")))
      for(i in 1..5) {
        check(File(filesDir,"cipher$i").renameTo(File(filesDir,"cipher${i+10}")))
        check(File(filesDir,"receipt$i").renameTo(File(filesDir,"oldreceipt$i")))
      }
      val copy=Transfers.enqueue(c,JSONObject().put("account",who).put("direction","upload").put("copyFrom",original).put("name","copy.bin").put("kind","other").toString())
      check(copy!=original)
      File(filesDir,"copyId").writeText(copy)
      Log.i(TAG,"copy queued $copy")
      return@Thread
    }
    if(action=="download"){
      val uploadId=File(filesDir,"version").readText()
      val downloadId=Transfers.enqueue(c,JSONObject().put("account",who).put("direction","download").put("version",uploadId).toString())
      File(filesDir,"downloadId").writeText(downloadId)
      return@Thread
    }
    check(action=="upload" && Transfers.list(c,who).isEmpty())
    val ready = java.util.concurrent.CountDownLatch(20)
    val finish = java.util.concurrent.CountDownLatch(1)
    repeat(20) {
      Transfers.uploadExecutor.execute { ready.countDown(); finish.await() }
    }
    try {
      check(ready.await(10, java.util.concurrent.TimeUnit.SECONDS))
      val overflow = Transfers.uploadExecutor.submit { true }
      check(!overflow.isDone)
      finish.countDown()
      overflow.get(10, java.util.concurrent.TimeUnit.SECONDS)
    } finally { finish.countDown() }
    check(Transfers.acquire("probe"))
    check(!Transfers.acquire("probe"))
    Transfers.release("probe")
    val id=Transfers.enqueue(c,JSONObject().put("account",who).put("direction","upload").put("wifi",true).put("source",android.net.Uri.fromFile(file).toString()).put("name","test.bin").put("kind","other").put("partSize",size).put("segment",65536).toString())
    File(filesDir,"uploadId").writeText(id)
    Log.i(TAG,action+" "+Transfers.status(c,id))
   }catch(e:Throwable){Log.e(TAG,"FAIL",e)}
  }.start()
 }
}
