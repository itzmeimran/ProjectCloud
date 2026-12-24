package app.cloudspace.storage

import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import android.provider.MediaStore
import android.content.ContentUris
import java.io.FileNotFoundException

// Only already-public exports created by this app. Never expose vault, cache or cloud credentials.
class CloudDocuments:DocumentsProvider(){
    override fun onCreate()=true
    private val fields=arrayOf(Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_FLAGS)
    override fun queryRoots(projection:Array<out String>?):MatrixCursor {
        val cursor=MatrixCursor(projection?:arrayOf(Root.COLUMN_ROOT_ID,Root.COLUMN_DOCUMENT_ID,Root.COLUMN_TITLE,Root.COLUMN_FLAGS,Root.COLUMN_ICON))
        if(android.os.Build.VERSION.SDK_INT>=29)cursor.newRow().add(Root.COLUMN_ROOT_ID,"exports").add(Root.COLUMN_DOCUMENT_ID,"exports")
            .add(Root.COLUMN_TITLE,"ProjectCloud exports").add(Root.COLUMN_FLAGS,0).add(Root.COLUMN_ICON,R.drawable.cloud_entry)
        return cursor
    }
    private fun scan(id:String?,projection:Array<out String>?):MatrixCursor{
        val c=requireNotNull(context)
        val result=MatrixCursor(projection?:fields)
        if(id=="exports"){
            result.newRow().add(Document.COLUMN_DOCUMENT_ID,"exports").add(Document.COLUMN_DISPLAY_NAME,"ProjectCloud exports")
                .add(Document.COLUMN_MIME_TYPE,Document.MIME_TYPE_DIR).add(Document.COLUMN_FLAGS,0)
            return result
        }
        if(android.os.Build.VERSION.SDK_INT<29)throw FileNotFoundException()
        val uri=MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val target=if(id==null)uri else ContentUris.withAppendedId(uri,id.toLongOrNull()?.takeIf{it>0}?:throw FileNotFoundException())
        c.contentResolver.query(target,arrayOf("_id","_display_name","mime_type","_size"),
            "owner_package_name=? AND relative_path LIKE ? AND is_pending=0",arrayOf(c.packageName,"Download/ProjectCloud/%"),null)?.use{ rows->
            while(rows.moveToNext())result.newRow().add(Document.COLUMN_DOCUMENT_ID,rows.getString(0))
                .add(Document.COLUMN_DISPLAY_NAME,rows.getString(1)).add(Document.COLUMN_MIME_TYPE,rows.getString(2))
                .add(Document.COLUMN_SIZE,rows.getLong(3)).add(Document.COLUMN_FLAGS,0)
        }
        if(id!=null && result.count!=1)throw FileNotFoundException()
        return result
    }
    override fun queryDocument(id:String,projection:Array<out String>?)=scan(id,projection)
    override fun queryChildDocuments(parent:String,projection:Array<out String>?,sortOrder:String?):MatrixCursor{
        if(parent!="exports")throw FileNotFoundException()
        return scan(null,projection)
    }
    override fun openDocument(id:String,mode:String,signal:CancellationSignal?):ParcelFileDescriptor{
        if(mode!="r"||id=="exports")throw FileNotFoundException()
        scan(id,null).close()
        return requireNotNull(context).contentResolver.openFileDescriptor(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI,id.toLong()),"r",signal)?:throw FileNotFoundException()
    }
}
