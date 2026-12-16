package app.projectcloud.media

import android.content.*
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Only explicit Android URI grants can reach this non-exported provider. */
class DocumentShareProvider:ContentProvider() {
  private data class Grant(val file:File,val mime:String,val until:Long,val epoch:Long)
  companion object {
    private val grants=ConcurrentHashMap<String,Grant>()
    fun issue(context:Context,source:Uri,mime:String):Uri {
      require(source.scheme=="file")
      val file=File(requireNotNull(source.path)).canonicalFile
      val job=UUID.fromString(requireNotNull(file.parentFile).name)
      require(file==File(context.noBackupFilesDir,"transfers/$job/content").canonicalFile && file.isFile)
      val row=org.json.JSONObject(app.cloudspace.storage.Transfers.status(context,job.toString()))
      require(row.getString("account")==PlaybackSession.active?.account?.toString())
      require(row.getString("direction")=="download" && row.getString("state")=="complete")
      val now=SystemClock.elapsedRealtime()
      grants.entries.removeAll {it.value.until<=now}
      val id=UUID.randomUUID().toString()
      grants[id]=Grant(file,mime,now+120000,PrivatePlayback.epoch)
      return Uri.parse("content://${context.packageName}.openDocument/$id")
    }
    fun clear()=grants.clear()
  }
  private fun resolve(uri:Uri):Grant {
    val grant=grants[uri.lastPathSegment] ?: throw FileNotFoundException()
    if(grant.until<=SystemClock.elapsedRealtime() || grant.epoch!=PrivatePlayback.epoch)throw FileNotFoundException()
    return grant
  }
  override fun onCreate()=true
  override fun getType(uri:Uri)=resolve(uri).mime
  override fun openFile(uri:Uri,mode:String):ParcelFileDescriptor {
    if(mode!="r")throw FileNotFoundException()
    return ParcelFileDescriptor.open(resolve(uri).file,ParcelFileDescriptor.MODE_READ_ONLY)
  }
  override fun query(uri:Uri,projection:Array<out String>?,selection:String?,args:Array<out String>?,order:String?):MatrixCursor {
    val file=resolve(uri).file
    val columns=projection ?: arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE)
    return MatrixCursor(columns).apply {
      addRow(columns.map {when(it){
        OpenableColumns.DISPLAY_NAME->"Document"
        OpenableColumns.SIZE->file.length()
        else->null
      }})
    }
  }
  override fun insert(uri:Uri,values:ContentValues?):Uri?=null
  override fun delete(uri:Uri,selection:String?,args:Array<out String>?)=0
  override fun update(uri:Uri,values:ContentValues?,selection:String?,args:Array<out String>?)=0
}
