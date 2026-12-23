package app.cloudspace.storage

import android.app.Notification
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import android.widget.RemoteViews
import java.util.UUID
import kotlin.concurrent.thread

class UploadActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action !in listOf("pause", "resume", "cancel")) return
        val path = intent.data?.pathSegments ?: return
        if (path.size != 3) return
        val pending = goAsync()
        thread(name = "upload-notification-action") {
            try {
                Transfers.notificationCommand(context.applicationContext, UUID.fromString(path[0]),
                    UUID.fromString(path[1]).toString(), path[2].toInt(), action)
            } catch (_: Exception) {
                Log.w("UploadActionReceiver", "Upload is no longer available")
            } finally {
                pending.finish()
            }
        }
    }
}

internal data class UploadNotice(
    val account: String, val id: String, val generation: Int, val name: String,
    val summary: UploadTotals.Summary, val paused: Boolean, val waiting: String
) {
    private fun action(context: Context, command: String): PendingIntent {
        val intent = Intent(context, UploadActionReceiver::class.java)
            .setAction(command).setData(Uri.parse("projectcloud://upload/$account/$id/$generation"))
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
    }

    fun applyTo(context: Context, builder: Notification.Builder) {
        val percent = summary.percent
        val status = when {
            waiting == "verifying" -> "Verifying"
            paused -> "Paused"
            waiting == "wifi" -> "Waiting for Wi-Fi"
            waiting == "network" -> "Waiting for network"
            waiting == "queue" -> "Queued"
            waiting.isNotEmpty() -> "Waiting"
            else -> "Uploading"
        } + (percent?.let { " · $it%" } ?: " · Calculating…") + " · ${summary.completed} of ${summary.count} done"
        builder.setContentTitle(name).setContentText(status).setProgress(100, percent ?: 0, percent == null && !paused)
        // Only a named, actionable job may receive pause/cancel intents.
        if (id.isEmpty()) return
        val view = RemoteViews(context.packageName, R.layout.cloud_upload_progress)
        view.setTextViewText(R.id.upload_name, name)
        view.setTextViewText(R.id.upload_status, status)
        view.setProgressBar(R.id.upload_progress, 100, percent ?: 0, percent == null && !paused)
        view.setImageViewResource(R.id.upload_toggle, if (paused) R.drawable.cloud_upload_resume else R.drawable.cloud_upload_pause)
        view.setImageViewResource(R.id.upload_cancel, R.drawable.cloud_upload_cancel)
        view.setContentDescription(R.id.upload_toggle, if (paused) "Resume upload" else "Pause upload")
        view.setContentDescription(R.id.upload_cancel, "Cancel upload")
        view.setOnClickPendingIntent(R.id.upload_toggle, action(context, if (paused) "resume" else "pause"))
        view.setOnClickPendingIntent(R.id.upload_cancel, action(context, "cancel"))
        if (Build.VERSION.SDK_INT >= 24) {
            builder.setStyle(Notification.DecoratedCustomViewStyle())
                .setCustomContentView(view).setCustomBigContentView(view)
        } else {
            @Suppress("DEPRECATION")
            builder.setContent(view)
        }
    }
}
