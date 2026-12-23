package app.cloudspace.storage

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import androidx.work.*
import java.util.concurrent.TimeUnit

// This worker has no account credentials. Transfer admission stays behind foreground authentication.
class MediaDiscovery(private val c: Context, params: WorkerParameters) : Worker(c,params) {
    companion object {
        private const val NAME = "cloud-media-discovery"
        private const val ID = 7406
        private fun newest(c: Context, camera: Boolean, video: Boolean) =
            (DeviceMedia.page(c,video,camera,"").firstOrNull()?.get("id") as? String)?.toLongOrNull() ?: 0L
        fun stop(c: Context) {
            WorkManager.getInstance(c).cancelUniqueWork(NAME)
            c.getSystemService(NotificationManager::class.java)?.cancel(ID)
        }
        fun configure(c: Context, enabled: Boolean, camera: Boolean, images: Boolean, videos: Boolean) {
            if (!enabled || (!images && !videos)) return stop(c)
            val data = workDataOf("camera" to camera,
                "photo" to if (images) newest(c,camera,false) else -1L,
                "video" to if (videos) newest(c,camera,true) else -1L)
            val work = PeriodicWorkRequestBuilder<MediaDiscovery>(30, TimeUnit.MINUTES)
                .setInputData(data).setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build()).build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(NAME,ExistingPeriodicWorkPolicy.CANCEL_AND_REENQUEUE,work)
            c.getSystemService(NotificationManager::class.java)?.cancel(ID)
        }
    }
    override fun doWork(): Result {
        val manager = c.getSystemService(NotificationManager::class.java) ?: return Result.success()
        if (!manager.areNotificationsEnabled()) return Result.success()
        val camera = inputData.getBoolean("camera",false)
        val changed = listOf("photo","video").any { key ->
            val last = inputData.getLong(key,-1)
            last >= 0 && runCatching { newest(c,camera,key=="video") > last }.getOrDefault(false)
        }
        if (changed && !isStopped) {
            val launch = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return Result.success()
            val notice = if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(NAME,"Backup reminders",NotificationManager.IMPORTANCE_LOW))
                Notification.Builder(c,NAME)
            } else Notification.Builder(c)
            notice.setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("ProjectCloud")
                .setContentText("New media found. Open the app to check your backup.")
                .setOnlyAlertOnce(true).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(c,ID,launch,PendingIntent.FLAG_IMMUTABLE))
            if (!isStopped) runCatching { manager.notify(ID,notice.build()) }
        }
        return Result.success()
    }
}
