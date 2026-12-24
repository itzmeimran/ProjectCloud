package app.projectcloud.media

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Base64
import app.cloudspace.storage.BucketUrl
import app.cloudspace.storage.EncryptedPart
import java.io.*
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

class RemoteMedia(val context:Context, account:String, item:String, val wifiOnly:Boolean) {
  val subject=UUID.fromString(account)
  val file=UUID.fromString(item)
  private val session=requireNotNull(PlaybackSession.active)
  private val epoch=PrivatePlayback.epoch
  private val connectivity=requireNotNull(context.getSystemService(ConnectivityManager::class.java))

  fun access() {
    check(session===PlaybackSession.active && epoch==PrivatePlayback.epoch && session.accessTokenFor(subject)!=null)
    if(wifiOnly) check(connectivity.getNetworkCapabilities(connectivity.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)==true)
  }

  private fun request(action:String,fields:JSONObject=JSONObject()):JSONObject {
    access()
    val c=session.endpoint.openConnection() as HttpsURLConnection
    try {
      c.instanceFollowRedirects=false
      c.useCaches=false
      c.connectTimeout=8000
      c.readTimeout=15000
      c.requestMethod="POST"
      c.doOutput=true
      c.setRequestProperty("Authorization","Bearer "+requireNotNull(session.accessTokenFor(subject)))
      c.setRequestProperty("Content-Type","application/json")
      fields.put("action",action).put("version",file.toString())
      c.outputStream.use {it.write(fields.toString().toByteArray())}
      check(c.responseCode==200)
      val response=JSONObject(c.inputStream.bufferedReader().use {it.readText()})
      access()
      return response
    } finally {c.disconnect()}
  }

  private fun connection(grant:JSONObject):HttpsURLConnection {
    val url=URL(grant.getString("url"))
    val owner=UUID.fromString(grant.getString("owner"))
    val version=UUID.fromString(grant.getString("version"))
    BucketUrl.requireThumbnail(url, owner, version)
    access()
    return (url.openConnection() as HttpsURLConnection).apply {
      instanceFollowRedirects=false
      useCaches=false
      connectTimeout=8000
      readTimeout=15000
      setRequestProperty("Accept-Encoding","identity")
    }
  }

  fun publish(image:File,width:Int,height:Int) {
    require(image.extension=="webp" && image.length() in 1L..32768L)
    val grant=request("thumbnailReserve",JSONObject().put("total",image.length()).put("width",width).put("height",height).put("mime","image/webp"))
    if(grant.optBoolean("ready"))return
    require(grant.getString("owner")==subject.toString())
    require(grant.getString("mime")=="image/webp")
    uploadThumbnail(context.cacheDir,image,object:ThumbnailUpload {
      override val owner=subject
      override val version=UUID.fromString(grant.getString("version"))
      override fun takeFileKey()=Base64.decode(grant.remove("dek") as String,Base64.DEFAULT)
      override fun put(number:Int,bytes:Long,write:(OutputStream)->Unit){
        require(number==1 && bytes==grant.getLong("stored"))
        val c=connection(grant)
        try {
          c.requestMethod="PUT"
          c.doOutput=true
          c.setFixedLengthStreamingMode(bytes)
          write(c.outputStream)
          check(c.responseCode==200)
        } finally {c.disconnect()}
      }
      override fun verifyAndPublish(logical:Long,stored:Long) {
        check(request("thumbnailFinish",JSONObject().put("ticket",version.toString())).getBoolean("ready"))
      }
      override fun close() {}
    })
  }

  fun gallery(items:List<String>):JSONObject {
    require(items.size in 1..8)
    return request("gallery",JSONObject().put("items",org.json.JSONArray(items))).getJSONObject("grants")
  }

  fun fetch(cache:CipherCache,dir:File,grant:JSONObject=request("thumbnailRead")):File {
    access()
    if(grant.optBoolean("missing")) {
      cache.invalidate(subject,file)
      throw FileNotFoundException()
    }
    val id=UUID.fromString(grant.getString("version"))
    val owner=UUID.fromString(grant.getString("owner"))
    val length=grant.getLong("total")
    val mime=grant.optString("mime","image/png")
    require((mime=="image/png" && length in 1L..2097152L) || (mime=="image/webp" && length in 1L..32768L))
    val key=Base64.decode(grant.remove("dek") as String,Base64.DEFAULT)
    val part=try {EncryptedPart(key,owner,id,length,5242880,65536,1)} finally {key.fill(0)}
    val cached=runCatching {cache.read(subject,file,id)}.getOrNull()
    val encrypted=cached ?: run {
      val c=connection(grant)
      try {
        check(c.responseCode==200 && c.contentLengthLong==part.storedLength)
        ByteArray(part.storedLength.toInt()).also { bytes ->
          DataInputStream(c.inputStream).use {it.readFully(bytes);check(it.read()==-1)}
        }
      } finally {c.disconnect()}
    }
    val result=File.createTempFile("preview-",if(mime=="image/webp") ".webp" else ".png",dir)
    try {
      result.outputStream().use {part.decrypt(encrypted.inputStream(),it)}
      val bounds=android.graphics.BitmapFactory.Options().apply {inJustDecodeBounds=true}
      android.graphics.BitmapFactory.decodeFile(result.path,bounds)
      check(bounds.outMimeType==mime && bounds.outWidth==grant.getInt("width") && bounds.outHeight==grant.getInt("height"))
      access()
      if(cached==null)runCatching {cache.store(subject,file,id,encrypted)}
      return result
    } catch(e:Exception) {
      result.delete()
      cache.invalidate(subject,file)
      throw e
    }
  }
}
