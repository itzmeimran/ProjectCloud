package app.cloudspace.storage

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import org.json.JSONObject

internal object TransferNotifications {
    private const val PROGRESS = "transfer_progress"
    private const val RESULTS = "transfer_results"
    private const val ID = 1

    private fun preferences(context: Context) =
        context.getSharedPreferences("transfer-notifications", Context.MODE_PRIVATE)

    @Synchronized
    fun setUploadsEnabled(context: Context, account: String, enabled: Boolean) {
        preferences(context).edit().putBoolean(account, enabled).apply()
        if (!enabled) withManager(context) { manager ->
            manager.activeNotifications
                .filter { it.tag?.startsWith("upload:$account:") == true }
                .forEach { manager.cancel(it.tag, it.id) }
        }
    }

    @Synchronized
    fun progress(context: Context, id: String, job: JSONObject, done: Long = job.getLong("done")) {
        post(context, id, job, PROGRESS) { builder, upload ->
            val total = job.getLong("total")
            val verifying = job.optBoolean("verifying")
            val percent = if (total > 0) (100.0 * done / total).toInt().coerceIn(0, 100) else 0
            builder.setSmallIcon(if (upload) android.R.drawable.stat_sys_upload else android.R.drawable.stat_sys_download)
                .setContentTitle(if (verifying) "Verifying upload" else if (upload) "Uploading file" else "Downloading file")
                .setContentText(if (verifying) "Checking the uploaded file" else if (total > 0) "$percent%" else "Preparing transfer")
                .setProgress(100, percent, total <= 0 || verifying)
                .setShowWhen(false)
                .setOngoing(true)
                .setPriority(Notification.PRIORITY_LOW)
        }
    }

    @Synchronized
    fun result(context: Context, id: String, job: JSONObject) {
        cancel(context, id, job, PROGRESS)
        val complete = job.getString("state") == "complete"
        post(context, id, job, RESULTS) { builder, upload ->
            val direction = if (upload) "Upload" else "Download"
            builder.setSmallIcon(
                when {
                    !complete -> android.R.drawable.stat_notify_error
                    upload -> android.R.drawable.stat_sys_upload_done
                    else -> android.R.drawable.stat_sys_download_done
                }
            )
                .setContentTitle(if (complete) "$direction complete" else "$direction failed")
                .setContentText(if (complete) "File transfer finished" else "Open Project Cloud to check the transfer")
                .setAutoCancel(true)
                .setPriority(Notification.PRIORITY_DEFAULT)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O)
                builder.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
        }
    }

    @Synchronized
    fun clear(context: Context, id: String, job: JSONObject) {
        cancel(context, id, job, PROGRESS)
        cancel(context, id, job, RESULTS)
    }

    private fun tag(id: String, job: JSONObject, channel: String) =
        "${job.getString("direction")}:${job.getString("account")}:$id:$channel"

    private fun cancel(context: Context, id: String, job: JSONObject, channel: String) =
        withManager(context) { it.cancel(tag(id, job, channel), ID) }

    private fun post(
        context: Context,
        id: String,
        job: JSONObject,
        channel: String,
        configure: (Notification.Builder, Boolean) -> Unit,
    ) {
        val upload = job.getString("direction") == "upload"
        if (upload && !preferences(context).getBoolean(job.getString("account"), true)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return

        withManager(context) { manager ->
            if (!manager.areNotificationsEnabled()) return@withManager
            @Suppress("DEPRECATION")
            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (manager.getNotificationChannel(channel) == null) {
                    val settings = if (channel == PROGRESS) {
                        NotificationChannel(PROGRESS, "Transfer progress", NotificationManager.IMPORTANCE_LOW)
                    } else {
                        NotificationChannel(RESULTS, "Transfer results", NotificationManager.IMPORTANCE_DEFAULT).apply {
                            setSound(
                                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build(),
                            )
                        }
                    }
                    manager.createNotificationChannel(settings)
                }
                Notification.Builder(context, channel)
            } else {
                Notification.Builder(context)
            }
            builder.setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { intent ->
                builder.setContentIntent(PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE))
            }
            configure(builder, upload)
            manager.notify(tag(id, job, channel), ID, builder.build())
        }
    }

    private fun withManager(context: Context, action: (NotificationManager) -> Unit) {
        try {
            context.getSystemService(NotificationManager::class.java)?.let(action)
        } catch (e: RuntimeException) {
            Log.w("TransferNotifications", "Unable to update the transfer notification", e)
        }
    }
}
