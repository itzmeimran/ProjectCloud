package app.projectcloud.media

import android.content.*
import android.net.Uri
import android.os.*
import android.os.storage.StorageManager
import android.system.ErrnoException
import android.system.OsConstants
import java.io.FileNotFoundException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** A non-exported, read-only, seekable descriptor backed by the storage service. */
class MediaProvider:ContentProvider() {
  companion object {
    private val grants=ConcurrentHashMap<String,RemoteMedia>()
    fun issue(media:RemoteMedia,kind:String):String {
      require(kind in listOf("image","pdf","audio","video"))
      val id=UUID.randomUUID().toString()
      grants[id]=media
      return "content://${media.context.packageName}.privateMedia/$kind/$id"
    }
    fun remove(uri:String){grants.remove(Uri.parse(uri).lastPathSegment ?: "")}
    fun clear(){grants.clear()}
  }
  override fun onCreate()=true
  override fun getType(uri:Uri)=when(uri.pathSegments.firstOrNull()){
    "pdf"->"application/pdf"
    "image"->"image/*"
    "audio"->"audio/*"
    else->"video/*"
  }
  override fun openFile(uri:Uri,mode:String):ParcelFileDescriptor {
    if(Build.VERSION.SDK_INT<26 || mode!="r" || Binder.getCallingUid()!=Process.myUid())throw FileNotFoundException()
    val media=grants[uri.lastPathSegment] ?: throw FileNotFoundException()
    val manager=requireNotNull(requireNotNull(context).getSystemService(StorageManager::class.java))
    val worker=HandlerThread("PrivateMedia").apply {start()}
    val callback=object:ProxyFileDescriptorCallback(){
      private var source:SeekableStorageSource?=null
      private fun reader():SeekableStorageSource {
        media.access()
        check(grants[uri.lastPathSegment]===media)
        return source ?: StorageGrant.open(media.context,media.subject.toString(),media.file.toString(),uri.lastPathSegment) {
          check(grants[uri.lastPathSegment]===media)
          media.access()
        }.also {source=it}
      }
      override fun onGetSize():Long = try {reader().size} catch(e:Exception){throw ErrnoException("size",OsConstants.EIO)}
      override fun onRead(offset:Long,size:Int,data:ByteArray):Int = try {
        val stream=reader()
        var count=0
        while(count<size){
          val n=stream.readAt(offset+count,data,count,size-count)
          if(n<=0)break
          count+=n
        }
        count
      } catch(e:Exception){throw ErrnoException("read",OsConstants.EIO)}
      override fun onRelease(){source?.close();worker.quitSafely()}
    }
    return try {manager.openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY,callback,Handler(worker.looper))}
      catch(e:Exception){worker.quitSafely();throw FileNotFoundException()}
  }
  override fun query(uri:Uri,projection:Array<out String>?,selection:String?,args:Array<out String>?,order:String?):android.database.Cursor?=null
  override fun insert(uri:Uri,values:ContentValues?):Uri?=null
  override fun delete(uri:Uri,selection:String?,args:Array<out String>?)=0
  override fun update(uri:Uri,values:ContentValues?,selection:String?,args:Array<out String>?)=0
}
