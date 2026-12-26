package app.cloudspace.storage

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

private const val CHANNEL = "app_updates"
private const val NOTICE = 7492
internal fun Context.prefs() = getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)

class DismissUpdate : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val code = intent.getIntExtra("code", 0)
        if (code > 0) UpdateWorker.dismiss(context, code)
    }
}

class UpdateWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    companion object {
        fun wake(context: Context, delay: Long = 0) {
            val request = androidx.work.OneTimeWorkRequest.Builder(UpdateWorker::class.java)
                .setInitialDelay(delay,TimeUnit.MILLISECONDS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueue(request)
        }

        @Synchronized
        fun remind(context: Context, code: Int) {
            val day = TimeUnit.HOURS.toMillis(24)
            context.prefs().edit().putInt("later",code).putLong("until",System.currentTimeMillis()+day)
                .remove("dismissed").remove("seen").apply()
            NotificationManagerCompat.from(context).cancel(NOTICE)
            wake(context,day)
        }

        fun schedule(context: Context) {
            val request = PeriodicWorkRequest.Builder(UpdateWorker::class.java, 6, TimeUnit.HOURS)
                .setInitialDelay(6, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(CHANNEL, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun dismissed(context: Context, code: Int) = context.prefs().getInt("dismissed", 0) == code ||
            (context.prefs().getInt("later",0) == code && context.prefs().getLong("until",0) > System.currentTimeMillis())

        @Synchronized
        fun dismiss(context: Context, code: Int) {
            context.prefs().edit().putInt("dismissed", code).apply()
            if (context.prefs().getInt("seen", 0) == code) NotificationManagerCompat.from(context).cancel(NOTICE)
        }

        @Synchronized
        fun seen(context: Context, code: Int) {
            NotificationManagerCompat.from(context).cancel(NOTICE)
            context.prefs().edit().putInt("seen", code).apply()
        }

        @Synchronized
        internal fun notify(context: Context, release: Release) {
            val code = release.code
            if (!release.compatible || dismissed(context, code) || context.prefs().getInt("seen", 0) == code) return
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled()) return
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
            }
            val dismiss = PendingIntent.getBroadcast(context, code,
                Intent(context, DismissUpdate::class.java).putExtra("code", code), PendingIntent.FLAG_IMMUTABLE)
            val track = if (release.channel == "beta") "beta " else ""
            val message = "Tap to review what’s new and update Project Cloud to the latest ${track}version, ${release.version}."
            val notification = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.cloud_entry)
                .setContentTitle("Project Cloud ${track}${release.version} is available")
                .setContentText("Tap to update to the latest ${track}version.")
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
                .setAutoCancel(true)
                .setDeleteIntent(dismiss)
                .setContentIntent(CloudEntrances.pending(context, "updates"))
                .build()
            manager.notify(NOTICE, notification)
            context.prefs().edit().putInt("seen", code).apply()
        }
    }

    override fun doWork(): Result {
        try {
            val release = Release.latest(applicationContext)
            if (release == null) seen(applicationContext, 0) else notify(applicationContext, release)
        } catch (_: Exception) {
            // Leave the installed app alone. WorkManager will check again next period.
        }
        return Result.success()
    }
}
