package app.cloudspace.storage

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.work.*
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import org.json.JSONObject

internal fun Context.wifiAllowed(): Boolean {
    if (!prefs().getBoolean("wifi",true)) return true
    val manager = getSystemService(ConnectivityManager::class.java)
    val caps = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
    return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
        !caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
}

class ApkWorker(context: Context, params: WorkerParameters) : Worker(context,params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val prefs = ctx.prefs()
        val code = inputData.getInt("code",0)
        val key = "links-$id"
        val manager = NotificationManagerCompat.from(ctx)
        fun active() = !isStopped && ctx.wifiAllowed()
        fun alert(percent: Int, done: Boolean = false) {
            runCatching {
                if (!manager.areNotificationsEnabled()) return
                if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
                    NotificationChannel("apk_transfer","Update downloads",NotificationManager.IMPORTANCE_LOW))
                val note = NotificationCompat.Builder(ctx,"apk_transfer")
                    .setSmallIcon(R.drawable.cloud_entry).setOnlyAlertOnce(true)
                    .setContentTitle(if(done) "Update ready to install" else "Downloading Project Cloud update")
                    .setContentText(if (done) "Tap to review and install the verified update." else "$percent% downloaded")
                    .setContentIntent(CloudEntrances.pending(ctx,"updates"))
                    .setAutoCancel(done).setOngoing(!done)
                if (!done) note.setProgress(100,percent,false)
                manager.notify(7493,note.build())
            }
        }
        var done = false
        var retry = false
        return try {
            if (!active()) throw java.io.IOException()
            val release = requireNotNull(Release.latest(ctx))
            check(release.code == code && release.compatible && release.digest == inputData.getString("digest"))
            val links = JSONObject(requireNotNull(prefs.getString(key,null)))
            synchronized(ApkWorker::class.java) {
                release.download(ctx,links.getString("url"),links.optString("patch").takeIf { it.startsWith("https://") },
                    ::active) { percent ->
                    setProgressAsync(workDataOf("percent" to percent))
                    if(percent % 5 == 0) alert(percent)
                }
            }
            check(!isStopped && Release.latest(ctx) == release)
            done = true
            alert(100,true)
            Result.success()
        } catch (e: Exception) {
            retry = !isStopped && (e is java.io.IOException || !ctx.wifiAllowed()) && runAttemptCount < 3
            if(retry) Result.retry() else Result.failure()
        } finally {
            if(!done) manager.cancel(7493)
            if(!retry && !isStopped) prefs.edit().remove(key).apply()
        }
    }
}
