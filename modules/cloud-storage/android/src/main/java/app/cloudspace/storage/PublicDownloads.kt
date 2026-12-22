package app.cloudspace.storage

import android.content.ContentValues
import android.content.Context
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

internal object PublicDownloads {
    fun safe(path: String): String {
        require(path.split('/').all { it.isNotBlank() && it != "." && it != ".." && '\\' !in it && '\u0000' !in it })
        return path
    }

    private fun insert(c: Context, path: String): android.net.Uri {
        check(android.os.Build.VERSION.SDK_INT >= 29)
        val name = safe(path).substringAfterLast('/')
        val folder = path.dropLast(name.length)
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime ?: "application/octet-stream")
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + folder)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        return checkNotNull(c.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
    }

    fun emptyFolder(c: Context, path: String) {
        require(path.endsWith("/"))
        val uri = insert(c, path + "temporary.tmp")
        c.contentResolver.delete(uri, null, null)
    }

    fun publish(c: Context, path: String, current: () -> Boolean, write: (OutputStream) -> Unit): String {
        val resolver = c.contentResolver
        val uri = insert(c, path)
        try {
            checkNotNull(resolver.openOutputStream(uri)).buffered(131072).use(write)
            check(current())
            val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            check(resolver.update(uri, values, null, null) == 1)
            return uri.toString()
        } catch (failure: Exception) {
            resolver.delete(uri, null, null)
            throw failure
        }
    }

    fun copy(file: File, output: OutputStream, current: () -> Boolean) {
        file.inputStream().use { input ->
            val buffer = ByteArray(131072)
            var blocks = 0
            while (true) {
                if (blocks++ % 32 == 0) check(current())
                val n = input.read(buffer)
                if (n < 0) break
                output.write(buffer, 0, n)
            }
        }
    }

    fun zip(dir: File, manifest: JSONObject, output: OutputStream, current: () -> Boolean) {
        ZipOutputStream(output).use { zip ->
            zip.setLevel(1)
            val folders = manifest.getJSONArray("directories")
            for (i in 0 until folders.length()) {
                zip.putNextEntry(ZipEntry(folders.getString(i)))
                zip.closeEntry()
            }
            val files = manifest.getJSONArray("members")
            for (i in 0 until files.length()) {
                zip.putNextEntry(ZipEntry(files.getJSONObject(i).getString("path")))
                copy(File(dir, "member-$i"), zip, current)
                zip.closeEntry()
            }
        }
    }
}
