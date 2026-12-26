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
import androidx.work.*
import kotlinx.coroutines.delay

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
        Constant("installedCode") { Release.installed(context).code().toInt() }
        Events("progress")
        val dispatcher = Dispatchers.IO.limitedParallelism(1)
        val io = appContext.backgroundCoroutineScope + dispatcher
        OnCreate { runCatching { UpdateWorker.schedule(context) } }
        Function("preferences") {
            val prefs = context.prefs()
            mapOf("wifi" to prefs.getBoolean("wifi",true),"beta" to prefs.getBoolean("beta",false))
        }
        Function("configure") { wifi: Boolean, beta: Boolean ->
            context.prefs().edit().putBoolean("wifi",wifi).putBoolean("beta",beta).apply()
            UpdateWorker.wake(context)
        }
        Function("remind") { code: Int -> UpdateWorker.remind(context,code) }
        Function("installedUpdate") {
            val prefs = context.prefs()
            val current = Release.installed(context).code().toInt()
            val previous = prefs.getInt("previous",current)
            val target = prefs.getInt("target",0)
            prefs.edit().putInt("previous",current).apply()
            if (current > previous && target == current) prefs.getString("notes","") else null
        }
        AsyncFunction("check") {
            val next = Release.latest(context)
            release = next
            val file = next?.file(context)
            File(context.cacheDir, "app-updates").listFiles()?.forEach { if (file == null || !it.name.startsWith(file.name)) it.delete() }
            if (next == null) {
                UpdateWorker.seen(context, 0)
                null
            } else {
                val ready = file!!.exists() && runCatching { next.verify(context) }.isSuccess
                mapOf("version" to next.version, "code" to next.code, "bytes" to next.bytes,
                    "notes" to next.notes, "compatible" to next.compatible, "ready" to ready,
                    "partial" to (file.parentFile?.listFiles()?.any { it.name.startsWith(file.name+".") } == true),
                    "channel" to next.channel, "patchBytes" to next.patchBytes,
                    "dismissed" to UpdateWorker.dismissed(context, next.code))
            }
        }.runOnQueue(io)
        Function("alert") { code: Int ->
            release?.takeIf { it.code == code }?.let { runCatching { UpdateWorker.notify(context, it) } }
            Unit
        }
        Function("seen") { code: Int -> UpdateWorker.seen(context, code) }
        Function("dismiss") { code: Int -> UpdateWorker.dismiss(context, code) }
        Function("cancel") { id: Int ->
            cancelled = id
            WorkManager.getInstance(context).cancelUniqueWork("apk-transfer")
            context.prefs().getString("job",null)?.let { context.prefs().edit().remove("links-$it").apply() }
        }
        AsyncFunction("download") Coroutine { code: Int, id: Int, links: String ->
            val next = selected(code)
            withContext(dispatcher) {
                check(Release.latest(context) == next && cancelled != id)
                val manager = WorkManager.getInstance(context)
                val prefs = context.prefs()
                val request = OneTimeWorkRequest.Builder(ApkWorker::class.java)
                    .setInputData(workDataOf("code" to code,"digest" to next.digest))
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
                val job = request.id
                prefs.getString("job",null)?.let { prefs.edit().remove("links-$it").apply() }
                prefs.edit().putString("job",job.toString()).putString("links-$job",links).commit()
                manager.enqueueUniqueWork("apk-transfer",ExistingWorkPolicy.REPLACE,request).result.get()
                while (true) {
                    if (cancelled == id) { manager.cancelWorkById(job); error("Cancelled") }
                    val info = requireNotNull(manager.getWorkInfoById(job).get())
                    if (info.state.isFinished) {
                        check(info.state == WorkInfo.State.SUCCEEDED)
                        break
                    }
                    sendEvent("progress",mapOf("id" to id,"percent" to info.progress.getInt("percent",0),
                        "waiting" to !context.wifiAllowed()))
                    delay(700)
                }
            }
        }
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
                context.prefs().edit().putInt("target",code).putString("notes",selected(code).notes).commit()
                androidx.core.app.NotificationManagerCompat.from(context).cancel(7493)
                activity.startActivity(Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            }
        }
    }
}
