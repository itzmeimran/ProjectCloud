package app.cloudspace.storage

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.plus

class CloudStorageModule : Module() {
    private val context get() = requireNotNull(appContext.reactContext)
    private fun requireAccount(account: String) {
        check(Transfers.session?.accessTokenFor(UUID.fromString(account)) != null) { "Verify the active account" }
    }
    private fun requireJob(id: String) = requireAccount(Transfers.read(context,id).getString("account"))

    override fun definition() = ModuleDefinition {
        Name("CloudStorage")
        Constants {
            val result=mutableMapOf<String,Any>("publicDownloads" to (android.os.Build.VERSION.SDK_INT >= 29))
            if(android.os.Build.VERSION.SDK_INT>=31){
                result["accentLight"]="#%06X".format(context.getColor(android.R.color.system_accent1_600) and 0xffffff)
                result["accentDark"]="#%06X".format(context.getColor(android.R.color.system_accent1_200) and 0xffffff)
            }
            result
        }
        // Scanning imports can read entire files. Keep Expo's SecureStore queue free.
        val imports = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
        val transfers = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
        // Restored only after the JS session, MFA, account and device-lock checks.
        // Sign-out also needs access to strip history after credentials are cleared.
        val snapshots = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
        AsyncFunction("readWorkspace") { account: String ->
            WorkspaceCache(context.noBackupFilesDir, account).read()
        }.runOnQueue(snapshots)
        AsyncFunction("readLegacyWorkspace") { account: String ->
            WorkspaceCache(context.noBackupFilesDir, account).readLegacy(context.getDatabasePath("RKStorage"))
        }.runOnQueue(snapshots)
        AsyncFunction("writeWorkspace") { account: String, json: String ->
            WorkspaceCache(context.noBackupFilesDir, account).write(json)
        }.runOnQueue(snapshots)
        val incoming = IncomingFiles()
        Events("uploadProgress", "transferSessionNeeded", "filesShared")
        OnNewIntent { intent ->
            if (incoming.accept(intent)) sendEvent("filesShared", emptyMap<String, Any>())
        }
        AsyncFunction("incomingFiles") { account: String ->
            requireAccount(account)
            incoming.accept(appContext.currentActivity?.intent)
            val selection = incoming.read(context)
            requireAccount(account)
            selection
        }.runOnQueue(imports)
        AsyncFunction("reconnectUpload") { account: String, target: String ->
            requireAccount(account)
            Transfers.reconnect(context, account, target)
        }.runOnQueue(imports)
        AsyncFunction("beginSelection") { account: String, raw: String ->
            requireAccount(account)
            Transfers.beginSelection(context, account, raw)
        }.runOnQueue(imports)
        AsyncFunction("finishSelection") { account: String, batch: String ->
            Transfers.finishSelection(context, account, batch)
        }.runOnQueue(imports)
        AsyncFunction("changeIcon") { cloud:Boolean -> CloudEntrances.changeIcon(context,cloud) }
        OnCreate {
            runCatching { CloudEntrances.install(context) }
            BackgroundTransfers.refresh = { account ->
                sendEvent("transferSessionNeeded", mapOf("account" to account))
            }
        }
        Function("renewTransferSession") { account: String, token: String, expires: Double ->
            BackgroundTransfers.renew(account, token, expires.toLong())
        }
        Function("clearTransferSession") { BackgroundTransfers.clear(); MediaDiscovery.stop(context) }
        OnStartObserving {
            Transfers.onUploadProgress = { sample -> sendEvent("uploadProgress", sample) }
        }
        OnStopObserving { Transfers.onUploadProgress = null }
        OnDestroy {
            BackgroundTransfers.refresh = null
            BackgroundTransfers.clear()
            Transfers.onUploadProgress = null
        }
        AsyncFunction("folderDisplayName") { account: String, tree: String ->
            requireAccount(account)
            val root = Uri.parse(tree)
            require(root.scheme == "content" && DocumentsContract.isTreeUri(root))
            val document = DocumentsContract.buildDocumentUriUsingTree(root, DocumentsContract.getTreeDocumentId(root))
            context.contentResolver.query(document, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        }.runOnQueue(imports)
        AsyncFunction("readImageText") { account:String, id:String ->
            requireAccount(account)
            val job=Transfers.read(context,UUID.fromString(id).toString())
            require(job.getString("account")==account && job.getString("kind")=="image" &&
                job.getString("state")=="complete" && job.getString("direction")=="download")
            val uri=if(job.has("destination")) android.net.Uri.parse(job.getString("path"))
                else android.net.Uri.fromFile(java.io.File(Transfers.directory(context,id),"content"))
            val image=com.google.mlkit.vision.common.InputImage.fromFilePath(context,uri)
            val reader=com.google.mlkit.vision.text.TextRecognition.getClient(com.google.mlkit.vision.text.latin.TextRecognizerOptions.DEFAULT_OPTIONS)
            try {
                val text=com.google.android.gms.tasks.Tasks.await(reader.process(image),30,java.util.concurrent.TimeUnit.SECONDS).text
                requireAccount(account)
                text.take(100000)
            } finally { reader.close() }
        }.runOnQueue(imports)
        AsyncFunction("exportLocal") { account:String, id:String, mode:String, a:Double, b:Double ->
            requireAccount(account)
            LocalExport.run(context,account,UUID.fromString(id).toString(),mode,a,b) {
                requireAccount(account)
                true
            }
        }.runOnQueue(imports)
        AsyncFunction("analyzePhoto") { account: String, id: String ->
            requireAccount(account)
            val result = PhotoAnalysis.inspect(context,UUID.fromString(id).toString(),account)
            requireAccount(account)
            result
        }.runOnQueue(imports)
        AsyncFunction("photoLocation") { account: String, id: String ->
            requireAccount(account)
            val job = Transfers.read(context, java.util.UUID.fromString(id).toString())
            require(job.getString("account") == account && job.getString("state") == "complete")
            val uri = if (job.getString("direction") == "upload") Uri.parse(job.getString("source"))
                else if (job.has("destination")) Uri.parse(job.getString("path"))
                else Uri.fromFile(java.io.File(context.noBackupFilesDir, "transfers/" + id + "/content"))
            require(uri.scheme == "file" || uri.scheme == "content")
            val point = runCatching {
                context.contentResolver.openInputStream(uri)?.use {
                    androidx.exifinterface.media.ExifInterface(it).latLong?.toList()
                }
            }.getOrNull()
            requireAccount(account)
            point ?: emptyList<Double>()
        }.runOnQueue(imports)
        AsyncFunction("uploadFingerprint") { account: String, source: String ->
            requireAccount(account)
            val uri = Uri.parse(source)
            require(uri.scheme == "file" || uri.scheme == "content")
            val digest = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(128 * 1024)
            requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            }
            requireAccount(account)
            digest.digest().joinToString("") { "%02x".format(it) }
        }.runOnQueue(imports)
        AsyncFunction("watchMedia") { account: String, enabled: Boolean, camera: Boolean, images: Boolean, videos: Boolean ->
            requireAccount(account)
            MediaDiscovery.configure(context, enabled, camera, images, videos)
        }.runOnQueue(imports)
        AsyncFunction("reviewLocal") { account: String, ids: List<String>, trash: Boolean ->
            requireAccount(account)
            require(ids.size in 1..10)
            val checker = BackupCheck(context, account)
            val verified = ids.distinct().associateWith { checker.verify(it) }
            if (trash) {
                require(android.os.Build.VERSION.SDK_INT >= 30 && verified.values.all(DeviceMedia::isLibrarySource))
                val request = android.provider.MediaStore.createTrashRequest(context.contentResolver, verified.values.toList(), true)
                kotlinx.coroutines.runBlocking(Dispatchers.Main) {
                    requireAccount(account)
                    val activity = requireNotNull(appContext.currentActivity)
                    check(activity.hasWindowFocus())
                    activity.startIntentSenderForResult(request.intentSender, 8124, null, 0, 0, 0)
                }
            }
            verified.keys.toList()
        }.runOnQueue(imports)
        AsyncFunction("deviceMedia") { account: String, video: Boolean, camera: Boolean, before: String ->
            requireAccount(account)
            val page = DeviceMedia.page(context, video, camera, before)
            requireAccount(account)
            page
        }.runOnQueue(imports)
        AsyncFunction("galleryChildren") { account: String, tree: String, parent: String? ->
            requireAccount(account)
            val root = Uri.parse(tree)
            require(root.scheme == "content" && DocumentsContract.isTreeUri(root))
            val directory = parent ?: DocumentsContract.getTreeDocumentId(root)
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(root, directory)
            val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
            val rows = mutableListOf<Map<String, Any>>()
            requireNotNull(context.contentResolver.query(children, columns, null, null, null)).use { cursor ->
                while (cursor.moveToNext()) {
                    val id = cursor.getString(0)
                    rows.add(mapOf("id" to id, "uri" to DocumentsContract.buildDocumentUriUsingTree(root, id).toString(),
                        "name" to (cursor.getString(1) ?: id), "mime" to (cursor.getString(2) ?: ""),
                        "size" to cursor.getLong(3), "modified" to cursor.getLong(4)))
                }
            }
            rows
        }.runOnQueue(imports)
        AsyncFunction("createDownloadFolder") { account: String, path: String ->
            requireAccount(account)
            PublicDownloads.emptyFolder(context, path)
        }.runOnQueue(imports)
        AsyncFunction("enqueue") { request: String -> requireAccount(org.json.JSONObject(request).getString("account")); Transfers.enqueue(context, request) }
            .runOnQueue(imports)
        AsyncFunction("waitingUploads") { account: String ->
            requireAccount(account)
            Transfers.waitingUploads(context, account)
        }.runOnQueue(transfers)
        AsyncFunction("setConcurrency") { account: String, limit: Int ->
            requireAccount(account)
            Transfers.setConcurrency(context, account, limit)
        }.runOnQueue(transfers)
        AsyncFunction("setWifiOnly") { account: String, wifi: Boolean -> requireAccount(account); Transfers.setWifiOnly(context, account, wifi) }
            .runOnQueue(transfers)
        // Keep the old fourth argument for installed JS bundles.
        AsyncFunction("setBudget") { account: String, daily: Int, battery: Int ->
            requireAccount(account)
            UploadBudget.set(context,account,daily,battery)
        }.runOnQueue(transfers)
        AsyncFunction("setTransferLimits") { account: String, start: Int, end: Int, rate: Int ->
            requireAccount(account)
            Transfers.limits(context,account,start,end,rate)
        }.runOnQueue(transfers)
        AsyncFunction("setUploadPolicy") { account: String, wifi: Boolean, combine: Boolean, _: Boolean ->
            requireAccount(account)
            Transfers.setWifiOnly(context, account, wifi, combine)
        }.runOnQueue(transfers)
        AsyncFunction("prioritizeUpload") { account: String, id: String ->
            requireAccount(account)
            Transfers.prioritize(context, account, id)
        }.runOnQueue(transfers)
        AsyncFunction("uploadActivity") { account: String ->
            requireAccount(account)
            Transfers.uploadActivity(context, account)
        }.runOnQueue(transfers)
        AsyncFunction("setUploadNotifications") { account: String, enabled: Boolean ->
            requireAccount(account)
            TransferNotifications.setUploadsEnabled(context, account, enabled)
        }
        AsyncFunction("command") { id: String, action: String -> requireJob(id); Transfers.command(context, id, action) }
            .runOnQueue(transfers)
        AsyncFunction("commandUploads") { account: String, targets: String, action: String ->
            requireAccount(account)
            Transfers.commandUploads(context, account, targets, action)
        }.runOnQueue(transfers)
        AsyncFunction("status") { id: String ->
            val job = Transfers.read(context, id)
            val account = UUID.fromString(job.getString("account"))
            // The polling timer can overlap token refresh or workspace lock.
            // Disclose no job data until this account has an active credential.
            if (Transfers.session?.accessTokenFor(account) == null) null
            else Transfers.describeStatus(context, job, id)
        }.runOnQueue(transfers)
        AsyncFunction("list") { account: String -> requireAccount(account); Transfers.list(context, account) }
            .runOnQueue(transfers)
    }
}
