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
class Reply(u:URL,val dir:File):HttpsURLConnection(u) {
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
 val n by lazy { url.path.substringAfterLast('/').toInt() }
 fun waitFor(i:Int) {
  while(!stopped && i>(File(dir,"allow").takeIf{it.exists()}?.readText()?.trim()?.toIntOrNull()?:0)) Thread.sleep(100)
  if(stopped) throw IOException()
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
  if(n==2 || n==4) waitFor(n)
  val part=EncryptedPart(Base64.decode(fields[0],10),account,UUID.fromString(File(dir,"version").readText()),total,size,65536,n)
  check(request.size().toLong()==part.storedLength)
  val output=File(dir,"receipt$n")
  check(!output.exists()){"duplicate part"}
  val tmp=File(dir,"temp$n")
  tmp.outputStream().use { part.decrypt(request.toByteArray().inputStream(),it) }
  check(tmp.renameTo(output))
  Log.i(TAG,"accepted $n")
  if(n==3) waitFor(3)
  return 200
 }
 override fun getHeaderField(name:String):String?=when(name){
 "ETag" -> "receipt-$n"
 "Content-Length" -> File(dir,"cipher$n").length().toString()
 "Content-Range" -> "bytes "+getRequestProperty("Range").removePrefix("bytes=")+"/"+(1..5).sumOf{File(dir,"cipher$it").length()}
 else -> null
 }
 override fun getInputStream():InputStream {
  if(!api) return File(dir,"cipher$n").inputStream()
  val body=JSONObject(request.toString())
  val id=body.getString("version")
  val action=body.getString("action")
  val answer=JSONObject().put("owner",account.toString()).put("version",id).put("segment",65536).put("partSize",size).put("total",total).put("count",5)
  val status=if(state.exists())state.readText() else "missing"
  val receipts=(1..5).filter{File(dir,"receipt$it").exists()}
  Log.i(TAG,"$action $status receipts=$receipts")
  when(action){
   "read" -> {
    if(File(dir,"original").exists() && File(dir,"original").readText()==id){
      val index=receipts.size+1
      answer.put("dek",File(dir,"oldkey$index").readText()).put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/uploads/"+(index+10)).put("sha256",File(dir,"digest").readText())
      return answer.toString().byteInputStream()
    }
    val num=File(dir,"downloadPart").let{ if(it.exists()) it.readText().toInt()+1 else 1 }
    File(dir,"downloadPart").writeText(num.toString())
    val index=minOf(num,5)
    answer.put("dek",File(dir,"key$index").readText()).put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/uploads/"+index).put("sha256",File(dir,"digest").readText())
   }
   "reserve" -> {
    check(status!="paused")
    check(body.getLong("total")==total)
    File(dir,"version").writeText(id)
    File(dir,"digest").writeText(body.getString("sha256"))
    state.writeText("running")
    waitFor(1)
   }
   "pause" -> state.writeText("paused")
   "resume" -> state.writeText("running")
   "status" -> answer.put("status",status)
   "list" -> answer.put("parts",org.json.JSONArray(receipts))
   "part" -> {
    check(status=="running")
    val num=body.getInt("number")
    val key=ByteArray(32).also{SecureRandom().nextBytes(it)}
    File(dir,"key$num").writeText(Base64.encodeToString(key,2))
    val expired=false
    val expiry=System.currentTimeMillis()+if(expired) -1000 else 180000
    Log.i(TAG,"lease $num expired=$expired")
    answer.put("dek",Base64.encodeToString(key,2)).put("url","https://s3.eu-central-003.backblazeb2.com/project-cloud/uploads/"+num+"?"+Base64.encodeToString(key,10)+"&"+expiry)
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
      for(i in 1..5) {
        check(File(dir,"key$i").readText()!=File(dir,"oldkey$i").readText())
        check(!File(dir,"cipher$i").readBytes().contentEquals(File(dir,"cipher${i+10}").readBytes()))
      }
      Log.i(TAG,"PASS independent copy $hash")
    }
    Log.i(TAG,"PASS sha256=$hash")
    state.writeText("complete")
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
    File(filesDir,"allow").writeText("5")
    if(action=="copy"){
      val original=File(filesDir,"version").readText()
      File(filesDir,"original").writeText(original)
      for(i in 1..5) {
        check(File(filesDir,"cipher$i").renameTo(File(filesDir,"cipher${i+10}")))
        check(File(filesDir,"key$i").renameTo(File(filesDir,"oldkey$i")))
        check(File(filesDir,"receipt$i").renameTo(File(filesDir,"oldreceipt$i")))
      }
      val copy=Transfers.enqueue(c,JSONObject().put("account",who).put("direction","upload").put("copyFrom",original).put("name","copy.bin").put("kind","other").toString())
      check(copy!=original)
      Log.i(TAG,"copy queued $copy")
      return@Thread
    }
    if(action=="download"){
      val uploadId=File(filesDir,"version").readText()
      val downloadId=Transfers.enqueue(c,JSONObject().put("account",who).put("direction","download").put("version",uploadId).toString())
      File(filesDir,"downloadId").writeText(downloadId)
      return@Thread
    }
    val id=Transfers.list(c,who).firstOrNull() ?: Transfers.enqueue(c,JSONObject().put("account",who).put("direction","upload").put("wifi",true).put("source",android.net.Uri.fromFile(file).toString()).put("name","test.bin").put("kind","other").put("partSize",size).put("segment",65536).toString())
    if(action in listOf("pause","resume","cancel","retry")) Transfers.command(c,id,action)
    Log.i(TAG,action+" "+Transfers.status(c,id))
   }catch(e:Throwable){Log.e(TAG,"FAIL",e)}
  }.start()
 }
}
