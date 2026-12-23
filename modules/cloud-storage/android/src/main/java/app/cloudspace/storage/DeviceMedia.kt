package app.cloudspace.storage

import android.content.ContentUris
import android.content.Context
import android.os.Build
import android.provider.MediaStore
import android.provider.MediaStore.MediaColumns as Column
import android.net.Uri

internal object DeviceMedia {
    // Query each collection separately so a long run of videos cannot hide photos.
    // Android applies selected-media permissions to these queries too.
    fun page(c: Context, video: Boolean, camera: Boolean, before: String): List<Map<String, Any>> {
        val collection = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        val columns = mutableListOf(Column._ID, Column.DISPLAY_NAME, Column.SIZE, Column.DATE_MODIFIED)
        val filters = mutableListOf("${Column.SIZE} > 0", "${Column._ID} < ?")
        if (Build.VERSION.SDK_INT >= 29) {
            filters.add("${Column.IS_PENDING} = 0")
            if (camera) filters.add("lower(${Column.RELATIVE_PATH}) LIKE 'dcim/camera/%'")
        } else if (camera) {
            @Suppress("DEPRECATION")
            filters.add("lower(${Column.DATA}) LIKE '%/dcim/camera/%'")
        }
        if (Build.VERSION.SDK_INT >= 30) {
            filters.add("${Column.IS_TRASHED} = 0")
            columns.add(Column.GENERATION_MODIFIED)
        }
        val rows = mutableListOf<Map<String, Any>>()
        val bound = before.toLongOrNull() ?: Long.MAX_VALUE
        requireNotNull(c.contentResolver.query(collection, columns.toTypedArray(), filters.joinToString(" AND "),
            arrayOf(bound.toString()), "${Column._ID} DESC")).use { cursor ->
            while (rows.size < 100 && cursor.moveToNext()) {
                val id = cursor.getLong(0)
                rows.add(mapOf("id" to id.toString(), "uri" to ContentUris.withAppendedId(collection, id).toString(),
                    "name" to (cursor.getString(1) ?: "Media-$id"), "size" to cursor.getLong(2),
                    "modified" to cursor.getLong(3), "revision" to (if (columns.size > 4) cursor.getLong(4) else 0L),
                    "mime" to if (video) "video/*" else "image/*"))
            }
        }
        return rows
    }

    fun isLibrarySource(uri: Uri): Boolean = uri.scheme == "content" && uri.authority == MediaStore.AUTHORITY &&
        uri.pathSegments.let { it.size == 4 && it[0] == "external" && it[1] in listOf("images", "video") &&
            it[2] == "media" && it[3].toLongOrNull() != null }
}
