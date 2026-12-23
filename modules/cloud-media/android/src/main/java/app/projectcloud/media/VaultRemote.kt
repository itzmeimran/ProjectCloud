package app.projectcloud.media

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.io.*
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

internal class VaultRemote(context:Context, private val owner:UUID, private val wifi:Boolean) {
    private val session = requireNotNull(PlaybackSession.active)
    private val network = requireNotNull(context.getSystemService(ConnectivityManager::class.java))
    private fun access():String {
        check(session === PlaybackSession.active)
        if (wifi) check(network.getNetworkCapabilities(network.activeNetwork)
            ?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true)
        return requireNotNull(session.accessTokenFor(owner))
    }
    private fun connection(url:URL) = (url.openConnection() as HttpsURLConnection).apply {
        useCaches=false
        instanceFollowRedirects=false
        connectTimeout=10000
        readTimeout=30000
        setRequestProperty("Accept-Encoding","identity")
    }
    fun request(op:String, id:UUID=owner, data:JSONObject=JSONObject()):JSONObject {
        val token = access()
        val c = connection(session.endpoint)
        try {
            c.requestMethod="POST"
            c.doOutput=true
            c.setRequestProperty("Authorization","Bearer $token")
            c.setRequestProperty("Content-Type","application/json")
            val body=data.put("op",op).put("version",id.toString()).put("action","vault")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            check(c.responseCode==200) { "Vault service unavailable. Check storage and connection." }
            val result = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            access()
            return result
        } finally { c.disconnect() }
    }
    private fun provider(id:UUID, grant:JSONObject):HttpsURLConnection {
        val url=URL(grant.getString("url"))
        require(url.protocol=="https" && url.host=="s3.eu-central-003.backblazeb2.com" &&
            url.port == -1 && url.userInfo==null && url.ref==null &&
            url.path=="/project-cloud/$owner/.projectcloud/vault/$id.enc")
        return connection(url)
    }
    private fun copy(input:InputStream, output:OutputStream, length:Long) {
        var left=length
        val buffer=ByteArray(65536)
        while (left>0) {
            if ((length-left)%1048576==0L) access()
            val count=input.read(buffer,0,minOf(left,buffer.size.toLong()).toInt())
            if (count<=0) throw EOFException()
            output.write(buffer,0,count)
            left-=count
        }
        access()
    }
    fun upload(id:UUID, header:String, file:File) {
        val size=file.length()
        request("reserve",id,JSONObject().put("header",header).put("bytes",size))
        val start=request("start",id)
        if(start.optBoolean("ready")) return
        val part=start.getLong("part")
        require(part in 33554432L..268435456L)
        val parts=start.getJSONArray("done")
        val done=(0 until parts.length()).map { parts.getInt(it) }.toSet()
        file.inputStream().use { input ->
            for(i in 1..((size+part-1)/part).toInt()) {
                if(i in done) continue
                val offset=(i-1)*part
                val length=minOf(part,size-offset)
                val grant=request("part",id,JSONObject().put("number",i))
                if(grant.optBoolean("ready")) return
                val c=provider(id,grant)
                try {
                    c.requestMethod="PUT"
                    c.doOutput=true
                    c.setFixedLengthStreamingMode(length)
                    input.channel.position(offset)
                    c.outputStream.use { copy(input,it,length) }
                    check(c.responseCode in 200..299)
                } finally { c.disconnect() }
            }
        }
        check(request("finish",id).getBoolean("ready"))
    }
    fun download(id:UUID, target:File, size:Long) {
        val c=provider(id,request("read",id))
        try {
            check(c.responseCode==200 && c.contentLengthLong==size)
            c.inputStream.use { input -> target.outputStream().use { copy(input,it,size) } }
        } finally { c.disconnect() }
    }
}
