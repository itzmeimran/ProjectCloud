package app.projectcloud.media

import android.util.Base64
import app.cloudspace.storage.Transfers
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

object StorageGrant {
  fun open(context:android.content.Context,account:String,item:String,previewId:String?=null,allowed:()->Unit):SeekableStorageSource {
    val subject=UUID.fromString(account)
    val version=UUID.fromString(item)
    val session=requireNotNull(Transfers.session ?: PlaybackSession.active)
    fun checkSession(){allowed();check((Transfers.session ?: PlaybackSession.active)===session && session.accessTokenFor(subject)!=null)}
    fun grant():JSONObject {
      checkSession()
      val endpoint=session.endpoint
      require(endpoint.protocol=="https")
      val c=endpoint.openConnection() as HttpsURLConnection
      try {
        c.instanceFollowRedirects=false;c.useCaches=false;c.requestMethod="POST";c.doOutput=true
        c.connectTimeout=8000;c.readTimeout=15000
        c.setRequestProperty("Authorization","Bearer "+requireNotNull(session.accessTokenFor(subject)))
        c.setRequestProperty("Content-Type","application/json")
        val request=JSONObject().put("action","read").put("version",item).put("previewId",previewId)
        c.outputStream.use { it.write(request.toString().toByteArray()) }
        check(c.responseCode==200){"File access unavailable"}
        val data=JSONObject(c.inputStream.bufferedReader().use {it.readText()})
        require(data.getString("version")==item)
        return data
      } finally {c.disconnect()}
    }
    val first=grant()
    val owner=UUID.fromString(first.getString("owner"))
    val total=first.getLong("total");val size=first.getInt("partSize");val segment=first.getInt("segment")
    var signed=URL(first.getString("url"))
    val key=Base64.decode(first.remove("dek") as String,Base64.DEFAULT)
    return try { SeekableStorageSource(owner,version,total,size,segment,key,::checkSession) {renew->
      if(renew){
        val next=grant()
        require(next.getString("owner")==owner.toString() && next.getLong("total")==total &&
          next.getInt("partSize")==size && next.getInt("segment")==segment)
        signed=URL(next.getString("url"))
      }
      signed
    }.also { source ->
      if (owner == subject) {
        val cache = MediaDisk.get(context)
        source.cachedFetch = { first, bytes, download ->
          cache.range(subject, version, segment, first, bytes, ::checkSession, download)
        }
        source.discardCache = { cache.invalidate(subject, version) }
      }
    }} finally {key.fill(0)}
  }
}
