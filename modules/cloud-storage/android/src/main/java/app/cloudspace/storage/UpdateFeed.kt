package app.cloudspace.storage

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

private const val FEED = "https://eoneamhdbajbgvetxdav.supabase.co/rest/v1/rpc/cloud_android_latest"
private const val PUBLIC_KEY = "sb_publishable_IHUmoI0nzAJMohXeug5a0w__kEKhWq2"
private const val LIMIT = 200 * 1024 * 1024

@Suppress("DEPRECATION")
private val flags get() = if (Build.VERSION.SDK_INT >= 28)
    PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

@Suppress("DEPRECATION")
private fun PackageInfo.code() = if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()

@Suppress("DEPRECATION")
private fun PackageInfo.signer() = requireNotNull(
    if (Build.VERSION.SDK_INT >= 28) signingInfo?.apkContentsSigners?.singleOrNull()
    else signatures?.singleOrNull()
)

private fun ByteArray.sha256() = MessageDigest.getInstance("SHA-256").digest(this).hex()
private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }

private fun <T> get(path: String, read: (InputStream) -> T): T {
    val connection = URL(path).openConnection() as HttpsURLConnection
    try {
        if (path == FEED) connection.setRequestProperty("apikey", PUBLIC_KEY)
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 12_000
        connection.readTimeout = 20_000
        check(connection.responseCode == 200)
        return connection.inputStream.use(read)
    } finally {
        connection.disconnect()
    }
}

internal data class Release(val version: String, val code: Int, val bytes: Int,
                            val digest: String, val notes: String, val compatible: Boolean) {
    // Neither the feed nor a deep link may supply a URL or an arbitrary file path.
    private val filename = "ProjectCloud_v$version.apk"
    fun file(context: Context) = File(context.cacheDir, "app-updates/$code-$digest.apk")

    fun download(context: Context, url: String, cancelled: () -> Boolean, progress: (Int) -> Unit) {
        val expected = "https://s3.eu-central-003.backblazeb2.com/project-cloud-apk/project-cloud/stable/$code/$digest/$filename"
        check(url.substringBefore('?') == expected && url.length <= 8192 && '#' !in url)
        val apk = file(context)
        if (apk.exists() && runCatching { verify(context) }.isSuccess) return
        apk.parentFile!!.mkdirs()
        val temp = File.createTempFile("pending", ".part", apk.parentFile)
        try {
            get(url) { stream ->
                temp.outputStream().use { output ->
                    val buffer = ByteArray(65536)
                    var total = 0
                    var reported = 0
                    while (!cancelled()) {
                        val count = stream.read(buffer)
                        if (count < 0) break
                        total += count
                        check(total <= bytes)
                        output.write(buffer, 0, count)
                        val percent = (100L * total / bytes).toInt()
                        if (percent > reported) {
                            reported = percent
                            progress(percent)
                        }
                    }
                    check(!cancelled() && total == bytes)
                }
            }
            check(temp.renameTo(apk))
            try { verify(context) } catch (error: Exception) {
                apk.delete()
                throw error
            }
        } finally {
            temp.delete()
        }
    }

    fun verify(context: Context) {
        val apk = file(context)
        check(compatible && apk.length() == bytes.toLong())
        val hash = MessageDigest.getInstance("SHA-256")
        apk.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                hash.update(buffer, 0, count)
            }
        }
        check(hash.digest().hex() == digest)
        val installed = installed(context)
        val candidate = requireNotNull(context.packageManager.getPackageArchiveInfo(apk.path, flags))
        check(candidate.packageName == context.packageName && candidate.code() == code.toLong())
        check(candidate.versionName == version && candidate.code() > installed.code())
        check(candidate.signer() == installed.signer())
    }

    companion object {
        fun installed(context: Context): PackageInfo =
            context.packageManager.getPackageInfo(context.packageName, flags)

        fun latest(context: Context): Release? {
            val json = get(FEED) { input ->
                val data = ByteArrayOutputStream()
                val buffer = ByteArray(4096)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    check(data.size() + count <= 16384)
                    data.write(buffer, 0, count)
                }
                JSONObject(data.toString("UTF-8"))
            }
            check(json.getInt("schema") == 1 && json.getString("package") == context.packageName)
            val code = json.getLong("versionCode")
            check(code in 0..2100000000L)
            val current = installed(context)
            if (code <= current.code()) return null
            val bytes = json.getLong("bytes")
            val version = json.getString("version")
            val digest = json.getString("sha256")
            val notes = json.getString("notes")
            val cert = json.getString("certificate")
            check(version.matches(Regex("""\d{1,9}\.\d{1,9}\.\d{1,9}""")))
            check(bytes in 1..LIMIT.toLong() && notes.length <= 1000)
            check(listOf(digest, cert).all { it.matches(Regex("[a-f0-9]{64}")) })
            val compatible = cert == current.signer().toByteArray().sha256() &&
                Build.SUPPORTED_ABIS.contains("arm64-v8a") && Build.VERSION.SDK_INT >= json.getInt("minSdk")
            return Release(version, code.toInt(), bytes.toInt(), digest, notes, compatible)
        }
    }
}
