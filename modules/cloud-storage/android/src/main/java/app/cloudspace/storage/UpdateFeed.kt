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
internal fun PackageInfo.code() = if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()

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
        if (path == FEED || path == FEED.replace("latest","beta")) connection.setRequestProperty("apikey", PUBLIC_KEY)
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
                            val digest: String, val notes: String, val compatible: Boolean,
                            val channel: String, val patchHash: String?, val patchBytes: Int) {
    // Neither the feed nor a deep link may supply a URL or an arbitrary file path.
    private val filename = "ProjectCloud_v$version.apk"
    fun file(context: Context) = File(context.cacheDir, "app-updates/$code-$digest.apk")

    fun download(context: Context, url: String, patch: String?, active: () -> Boolean, progress: (Int) -> Unit) {
        val expected = "https://s3.eu-central-003.backblazeb2.com/project-cloud-apk/project-cloud/$channel/$code/$digest/$filename"
        val apk = file(context)
        if (apk.exists() && runCatching { verify(context) }.isSuccess) return
        apk.parentFile!!.mkdirs()
        val full = File(apk.path + ".part")
        fun transfer(link: String, path: String, dest: File, limit: Int) {
            check(link.substringBefore('?') == path && link.length <= 8192 && '#' !in link)
            check(active())
            var total = dest.length()
            if (total == limit.toLong()) return
            if (total > limit) total = 0
            val address = URL(link)
            val conn = if (context.prefs().getBoolean("wifi",true)) {
                val manager = context.getSystemService(android.net.ConnectivityManager::class.java)
                val network = manager.activeNetwork ?: throw java.io.IOException("Waiting for Wi-Fi")
                val caps = manager.getNetworkCapabilities(network)
                if (caps?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) != true ||
                    caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR))
                    throw java.io.IOException("Waiting for Wi-Fi")
                network.openConnection(address) as HttpsURLConnection
            } else address.openConnection() as HttpsURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 12000
                conn.readTimeout = 20000
                conn.setRequestProperty("Accept-Encoding","identity")
                if (total > 0) conn.setRequestProperty("Range","bytes=$total-")
                when (conn.responseCode) {
                    200 -> total = 0
                    206 -> check(conn.getHeaderField("Content-Range") == "bytes $total-${limit-1}/$limit")
                    else -> throw java.io.IOException("Refresh update link")
                }
                conn.inputStream.use { stream ->
                    java.io.FileOutputStream(dest,total > 0).use { out ->
                        val buf = ByteArray(65536)
                        var last = -1
                        while (active()) {
                            val n = stream.read(buf)
                            if (n < 0) break
                            total += n
                            check(total <= limit)
                            out.write(buf,0,n)
                            val percent = (total * 100 / limit).toInt()
                            if (percent != last) progress(percent)
                            last = percent
                        }
                        if (!active() || total != limit.toLong()) throw java.io.IOException("Paused")
                    }
                }
            } finally { conn.disconnect() }
        }
        fun finish(temp: File) {
            check(active() && temp.renameTo(apk))
            try { verify(context) } catch (e: Exception) { apk.delete(); throw e }
        }
        if (patch != null && patchHash != null && !full.exists()) {
            val diff = File(apk.path + ".$patchHash.delta")
            val rebuilt = File(apk.path + ".rebuilt")
            try {
                transfer(patch,"$expected.$patchHash.delta",diff,patchBytes)
                val hash = MessageDigest.getInstance("SHA-256")
                java.security.DigestInputStream(diff.inputStream(),hash).use { input ->
                    val buffer = ByteArray(65536)
                    while (input.read(buffer) >= 0) { }
                }
                check(hash.digest().hex() == patchHash)
                reconstruct(File(context.applicationInfo.sourceDir),diff,rebuilt,bytes)
                finish(rebuilt)
                diff.delete()
                return
            } catch (e: Exception) {
                if (!active() || e is java.io.IOException && diff.length() in 1L until patchBytes.toLong()) throw e
                diff.delete()
            } finally { rebuilt.delete() }
        }
        transfer(url,expected,full,bytes)
        finish(full)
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
            val feed = if (context.prefs().getBoolean("beta",false)) FEED.replace("latest","beta") else FEED
            val json = get(feed) { input ->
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
            val channel = json.optString("channel","stable")
            check(channel == "stable" || (channel == "beta" && feed != FEED))
            val delta = json.optJSONObject("delta")?.takeIf {
                it.optLong("base") == current.code() && it.optInt("bytes").toLong() in 1L until bytes &&
                    it.optString("sha256").matches(Regex("[a-f0-9]{64}"))
            }
            return Release(version, code.toInt(), bytes.toInt(), digest, notes, compatible,
                channel, delta?.getString("sha256"), delta?.getInt("bytes") ?: 0)
        }
    }
}
