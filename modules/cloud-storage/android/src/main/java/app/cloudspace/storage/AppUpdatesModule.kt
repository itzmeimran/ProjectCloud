package app.cloudspace.storage

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.plus
import kotlinx.coroutines.withContext
import java.io.File

class UpdateProvider : FileProvider()

class AppUpdatesModule : Module() {
    private val context get() = requireNotNull(appContext.reactContext)
    private var release: Release? = null
    @Volatile private var cancelled = 0

    private fun canInstall() =
        Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    private fun selected(code: Int) = requireNotNull(release).also {
        check(it.code == code && it.compatible)
    }

    override fun definition() = ModuleDefinition {
        Name("AppUpdates")
        Constant("version") { Release.installed(context).versionName.orEmpty() }
        Events("progress")
        val dispatcher = Dispatchers.IO.limitedParallelism(1)
        val io = appContext.backgroundCoroutineScope + dispatcher
        OnCreate { runCatching { UpdateWorker.schedule(context) } }
        AsyncFunction("check") {
            val next = Release.latest(context)
            release = next
            val file = next?.file(context)
            File(context.cacheDir, "app-updates").listFiles()?.forEach { if (it != file) it.delete() }
            if (next == null) {
                UpdateWorker.seen(context, 0)
                null
            } else {
                val ready = file!!.exists() && runCatching { next.verify(context) }.isSuccess
                mapOf("version" to next.version, "code" to next.code, "bytes" to next.bytes,
                    "notes" to next.notes, "compatible" to next.compatible, "ready" to ready,
                    "dismissed" to UpdateWorker.dismissed(context, next.code))
            }
        }.runOnQueue(io)
        Function("seen") { code: Int -> UpdateWorker.seen(context, code) }
        Function("dismiss") { code: Int -> UpdateWorker.dismiss(context, code) }
        Function("cancel") { id: Int -> cancelled = id }
        AsyncFunction("download") { code: Int, id: Int, url: String ->
            val next = selected(code)
            check(Release.latest(context) == next && cancelled != id)
            next.download(context, url, { cancelled == id }) {
                sendEvent("progress", mapOf("id" to id, "percent" to it))
            }
        }.runOnQueue(io)
        Function("canInstall") { canInstall() }
        AsyncFunction("openSettings") {
            val activity = requireNotNull(appContext.currentActivity)
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.packageName)))
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("install") Coroutine { code: Int ->
            val uri = withContext(dispatcher) {
                val next = selected(code)
                check(canInstall())
                check(Release.latest(context) == next)
                next.verify(context)
                FileProvider.getUriForFile(context, context.packageName + ".updates", next.file(context))
            }
            withContext(Dispatchers.Main) {
                val activity = requireNotNull(appContext.currentActivity)
                check(activity is LifecycleOwner && activity.lifecycle.currentState == Lifecycle.State.RESUMED)
                activity.startActivity(Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            }
        }
    }
}
