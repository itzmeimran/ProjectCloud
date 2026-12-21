package app.cloudspace.storage

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.MediaStore
import androidx.exifinterface.media.ExifInterface
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

private fun parseDate(value: String, pattern: String, timezone: TimeZone = TimeZone.getDefault()): Long? {
    val position = ParsePosition(0)
    val formatter = SimpleDateFormat(pattern, Locale.US).apply {
        isLenient = false
        timeZone = timezone
    }
    return formatter.parse(value, position)?.takeIf { position.index == value.length }?.time
}

internal fun captureTime(context: Context, uri: Uri, kind: String): Long? {
    if (kind != "image" && kind != "video") return null
    val resolver = context.contentResolver
    val embedded = runCatching {
        if (kind == "image") {
            resolver.openInputStream(uri)?.use { input ->
                val exif = ExifInterface(input)
                val date = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) ?: return@use null
                val offset = exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL)
                if (offset == null) parseDate(date, "yyyy:MM:dd HH:mm:ss")
                else parseDate(date + offset, "yyyy:MM:dd HH:mm:ssXXX")
            }
        } else {
            val media = MediaMetadataRetriever()
            try {
                media.setDataSource(context, uri)
                val date = media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE)
                val utc = TimeZone.getTimeZone("UTC")
                date?.let {
                    sequenceOf("yyyyMMdd'T'HHmmss.SSSX", "yyyyMMdd'T'HHmmssX",
                        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX")
                        .firstNotNullOfOrNull { pattern -> parseDate(date, pattern, utc) }
                }
            } finally {
                media.release()
            }
        }
    }.getOrNull()?.takeIf { it > 0 }
    if (embedded != null) return embedded

    return if (uri.scheme == "content") runCatching {
        resolver.query(uri, arrayOf(MediaStore.MediaColumns.DATE_TAKEN), null, null, null)?.use {
            if (it.moveToFirst()) it.getLong(0) else null
        }
    }.getOrNull()?.takeIf { it > 0 } else null
}
