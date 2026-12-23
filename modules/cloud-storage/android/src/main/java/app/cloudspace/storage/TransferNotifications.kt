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
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject

internal object TransferNotifications {
    private const val PROGRESS = "transfer_progress"
    private const val RESULTS = "transfer_results"
    private const val ID = 1
    const val SERVICE_ID = 7401
    private fun speed(context:Context,account:String):String {
        val sample=UploadNetworks.traffic.snapshot(account,SystemClock.elapsedRealtime())
        val bytes=((sample.getValue("wifi")+sample.getValue("mobile")+sample.getValue("other"))/5).toLong()
        return if(bytes>0) " · "+android.text.format.Formatter.formatShortFileSize(context,bytes)+"/s" else ""
    }
    private const val SUMMARY = "queue"
    private val lastUpdate = mutableMapOf<String, Long>()
    private val failures = mutableSetOf<String>()
    private val notices = mutableMapOf<String, UploadNotice>()

    @Synchronized
    fun started(context: Context, account: String, slots: UploadSlots) {
        if (notices[account]?.paused == false && lastUpdate.containsKey(account)) return
        val id = slots.activeIds().firstOrNull() ?: return
        uploads(context, Transfers.read(context, id), slots)
    }

    private fun preferences(context: Context) =
        context.getSharedPreferences("transfer-notifications", Context.MODE_PRIVATE)

    @Synchronized
    fun setUploadsEnabled(context: Context, account: String, enabled: Boolean) {
        preferences(context).edit().putBoolean(account, enabled).apply()
        if (!enabled) {
            lastUpdate.remove(account)
            notices.remove(account)
        }
        // Retire per-file notifications left by earlier versions on upgrade.
        withManager(context) { manager ->
            manager.activeNotifications
                .filter { it.tag?.startsWith("upload:$account:") == true &&
                    (!enabled || it.tag != "upload:$account:$SUMMARY:$PROGRESS") }
                .forEach { manager.cancel(it.tag, it.id) }
        }
    }

    @Synchronized
    fun uploads(context: Context, job: JSONObject, slots: UploadSlots) {
        val account = job.getString("account")
        val state = job.getString("state")
        if (state == "failed") failures.add(account)
        val finished = slots.remaining == 0
        val now = SystemClock.elapsedRealtime()
        val pausedId = if (finished) Transfers.pausedUpload(account) else null
        val paused = pausedId != null
        val previous = notices[account]
        if (finished) {
            lastUpdate.remove(account)
            notices.remove(account)
            if (!paused && state != "complete" && state != "failed") {
                failures.remove(account)
                cancel(context, SUMMARY, job, PROGRESS)
                return
            }
        } else {
            if (state == "running" && !job.optBoolean("verifying") && previous != null && previous.id == slots.activeIds().firstOrNull() &&
                !previous.paused && now - (lastUpdate[account] ?: -1500L) < 1500L) return
            lastUpdate[account] = now
        }
        val notice = if ((!finished || paused) && preferences(context).getBoolean(account, true))
            runCatching { Transfers.uploadNotice(context, account, slots, pausedId) }.getOrNull()
        else null
        if (notice != null) notices[account] = notice else notices.remove(account)
        if (paused) {
            post(context, SUMMARY, job, PROGRESS) { builder ->
                builder.setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("Upload paused")
                    .setShowWhen(false).setOngoing(false)
                notice?.applyTo(context, builder)
            }
            return
        }
        val failed = finished && failures.remove(account)
        if (!finished && BackgroundTransfers.grant?.account == account && slots.localRemaining > 0) {
            withManager(context) { manager ->
                manager.cancel(tag(SUMMARY, job, PROGRESS), ID)
                manager.notify(SERVICE_ID, foreground(context, slots.localRemaining))
            }
            return
        }
        // Use a tagged result once the mandatory foreground notification ends.
        post(context, SUMMARY, job, PROGRESS) { builder ->
            builder.setSmallIcon(when {
                failed -> android.R.drawable.stat_notify_error
                finished -> android.R.drawable.stat_sys_upload_done
                else -> android.R.drawable.stat_sys_upload
            }).setContentTitle(when {
                failed -> "Some uploads failed"
                finished -> "Upload queue finished"
                slots.remaining == slots.verifying -> "Verifying uploads"
                else -> "Upload queue"
            }).setContentText(
                if (finished) "Open ProjectCloud for transfer details"
                else "${slots.active} active · ${slots.queued} queued · ${slots.verifying} verifying"
            ).setShowWhen(false).setOngoing(!finished).setAutoCancel(finished)
                .setPriority(Notification.PRIORITY_LOW)
            if (!finished) {
                if (notice != null) notice.applyTo(context, builder) else builder.setProgress(0, 0, true)
                builder.setSubText(speed(context,account).removePrefix(" · "))
            }
        }
    }

    @Synchronized
    fun downloadProgress(context: Context, id: String, job: JSONObject, done: Long = job.getLong("done")) {
        if (BackgroundTransfers.grant?.account == job.getString("account")) {
            withManager(context) { manager ->
                manager.cancel(tag(id, job, PROGRESS), ID)
                manager.notify(SERVICE_ID, foreground(context, BackgroundTransfers.remaining))
            }
            return
        }
        post(context, id, job, PROGRESS) { builder ->
            val total = job.getLong("total")
            val percent = if (total > 0) (100.0 * done / total).toInt().coerceIn(0, 100) else 0
            builder.setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Downloading file")
                .setContentText(if (total > 0) "$percent%" else "Preparing transfer")
                .setProgress(100, percent, total <= 0)
                .setShowWhen(false)
                .setOngoing(true)
                .setPriority(Notification.PRIORITY_LOW)
        }
    }

    @Synchronized
    fun downloadResult(context: Context, id: String, job: JSONObject) {
        cancel(context, id, job, PROGRESS)
        val complete = job.getString("state") == "complete"
        post(context, id, job, RESULTS) { builder ->
            builder.setSmallIcon(if (complete) android.R.drawable.stat_sys_download_done else android.R.drawable.stat_notify_error)
                .setContentTitle(if (complete) "Download complete" else "Download failed")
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

    @Suppress("DEPRECATION")
    @Synchronized fun foreground(context: Context, remaining: Int): Notification {
        val manager = requireNotNull(context.getSystemService(NotificationManager::class.java))
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(PROGRESS, "Transfer progress", NotificationManager.IMPORTANCE_LOW))
            Notification.Builder(context, PROGRESS)
        } else Notification.Builder(context)
        context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            builder.setContentIntent(PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE))
        }
        val detailed = BackgroundTransfers.grant?.let { preferences(context).getBoolean(it.account, true) } == true
        builder.setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("Project Cloud transfers")
            .setContentText(if (detailed) "$remaining remaining" else "Transfer in progress")
            .setOnlyAlertOnce(true).setShowWhen(false).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOngoing(true).setPriority(Notification.PRIORITY_LOW)
        if (detailed) BackgroundTransfers.grant?.account?.let { account ->
            notices[account]?.takeUnless { it.paused }?.applyTo(context, builder)
            builder.setSubText(speed(context,account).removePrefix(" · "))
        }
        return builder.build()
    }

    private fun cancel(context: Context, id: String, job: JSONObject, channel: String) =
        withManager(context) { it.cancel(tag(id, job, channel), ID) }

    private fun post(
        context: Context,
        id: String,
        job: JSONObject,
        channel: String,
        configure: (Notification.Builder) -> Unit,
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
            configure(builder)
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
