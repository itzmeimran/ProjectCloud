package app.cloudspace.storage

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject

// Accept only external streams explicitly granted to this activity. A share
// is a selection for review, never an instruction to upload or pick an account.
internal class IncomingFiles {
    private val pending = linkedSetOf<Uri>()

    @Suppress("DEPRECATION")
    @Synchronized fun accept(intent: Intent?): Boolean {
        if (intent == null || intent.action !in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)) return false
        val files = linkedSetOf<Uri>()
        runCatching {
            intent.clipData?.let { clip ->
                repeat(clip.itemCount) { i -> clip.getItemAt(i).uri?.let(files::add) }
            }
            if (intent.action == Intent.ACTION_SEND_MULTIPLE)
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.forEach { files.add(it) }
            else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let(files::add)
        }
        intent.action = Intent.ACTION_MAIN
        intent.clipData = null
        intent.removeExtra(Intent.EXTRA_STREAM)
        return pending.addAll(files.filter { it.scheme == "content" && !it.authority.isNullOrBlank() })
    }

    fun read(c: Context): String {
        val files = synchronized(this) { pending.toList().also { pending.clear() } }
        val rows = JSONArray()
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        for (uri in files) {
            runCatching {
                if (c.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    != PackageManager.PERMISSION_GRANTED) return@runCatching
                if (c.packageManager.resolveContentProvider(uri.authority!!, 0)?.applicationInfo?.uid == Process.myUid())
                    return@runCatching
                c.contentResolver.query(uri, columns, null, null, null)?.use { cursor ->
                    if (!cursor.moveToFirst()) return@use
                    val name = cursor.getString(cursor.getColumnIndexOrThrow(columns[0])) ?: return@use
                    if (name.isBlank() || name.any { it == '/' || it == '\\' || it.isISOControl() }) return@use
                    val i = cursor.getColumnIndex(columns[1])
                    val size = if (i < 0 || cursor.isNull(i)) 0L else cursor.getLong(i).coerceAtLeast(0L)
                    rows.put(JSONObject().put("uri", uri.toString()).put("name", name).put("size", size)
                        .put("mime", c.contentResolver.getType(uri) ?: ""))
                }
            }
        }
        return JSONObject().put("files", rows).put("skipped", files.size - rows.length()).toString()
    }
}
