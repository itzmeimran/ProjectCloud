package app.projectcloud.media

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.plus
import java.io.File
import java.util.UUID

class CloudMediaModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val root get() = File(context.cacheDir, "cloud-media-v1")
  private fun space(account: String) = File(root, UUID.fromString(account).toString())

  private val cipherCache by lazy { MediaDisk.get(context) }

  private val noisy=object:android.content.BroadcastReceiver(){
    override fun onReceive(context:android.content.Context,intent:Intent){
      if(intent.action==android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY) sendEvent("audioDisconnected")
    }
  }
  override fun definition() = ModuleDefinition {
    Name("CloudMedia")
    // SecureStore uses Expo's shared serial queue before each authenticated request.
    // Keep preview I/O and cleanup ordered without blocking session reads.
    val previews = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
    // Publishing an upload can wait on the provider. Let visible cells render meanwhile.
    val publication = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
    Events("audioDisconnected")
    AsyncFunction("largeCache") { MediaDisk.large(context) }.runOnQueue(previews)
    AsyncFunction("resizeCache") { large:Boolean -> MediaDisk.resize(context, large) }.runOnQueue(previews)
    AsyncFunction("copySetupKey") { secret:String ->
      val clip = android.content.ClipData.newPlainText("Authenticator setup key", secret)
      if (android.os.Build.VERSION.SDK_INT >= 24) {
        clip.description.extras = android.os.PersistableBundle().apply {
          putBoolean("android.content.extra.IS_SENSITIVE", true)
        }
      }
      requireNotNull(context.getSystemService(android.content.ClipboardManager::class.java)).setPrimaryClip(clip)
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    OnStartObserving {
      val filter=android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      if(android.os.Build.VERSION.SDK_INT>=33) context.registerReceiver(noisy,filter,android.content.Context.RECEIVER_NOT_EXPORTED)
      else context.registerReceiver(noisy,filter)
    }
    OnStopObserving {runCatching {context.unregisterReceiver(noisy)};Unit}
    AsyncFunction("screenPrivacy") { _:Boolean ->
      val activity=requireNotNull(appContext.currentActivity)
      if(android.os.Build.VERSION.SDK_INT>=33)activity.setRecentsScreenshotEnabled(false)
      val flag=android.view.WindowManager.LayoutParams.FLAG_SECURE
      // Older JS bundles may still pass false. Capture protection is permanent.
      activity.window.addFlags(flag)
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    val vaultQueue = appContext.backgroundCoroutineScope + Dispatchers.IO.limitedParallelism(1)
    AsyncFunction("privateVault") { owner:String, action:String, request:String, wifi:Boolean ->
      CloudVault(context,UUID.fromString(owner),wifi).run(action,org.json.JSONObject(request)).toString()
    }.runOnQueue(vaultQueue)
    AsyncFunction("videoQuality") { tag: Int, height: Int ->
      val root = requireNotNull(appContext.currentActivity?.findViewById<android.view.View>(tag))
      fun video(view: android.view.View): androidx.media3.common.Player? {
        if (view is androidx.media3.ui.PlayerView) return view.player
        if (view is android.view.ViewGroup) for (i in 0 until view.childCount)
          video(view.getChildAt(i))?.let { return it }
        return null
      }
      val player = requireNotNull(video(root))
      val options = player.currentTracks.groups.filter { it.type == androidx.media3.common.C.TRACK_TYPE_VIDEO }
        .flatMap { group -> (0 until group.length).filter { group.isTrackSupported(it) }.map { group.getTrackFormat(it).height } }
        .filter { it > 0 }.distinct().sortedDescending()
      if (height >= 0) {
        require(height == 0 || options.contains(height))
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
          .setMaxVideoSize(Int.MAX_VALUE, if(height == 0) Int.MAX_VALUE else height).build()
      }
      options
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    AsyncFunction("saveFrame") { image: expo.modules.kotlin.sharedobjects.SharedRef<Bitmap> ->
      require(android.os.Build.VERSION.SDK_INT >= 29)
      val resolver = context.contentResolver
      val values = android.content.ContentValues().apply {
        put("_display_name", "ProjectCloud-" + System.currentTimeMillis() + ".jpg")
        put("mime_type", "image/jpeg")
        put("relative_path", "Pictures/ProjectCloud")
        put("is_pending", 1)
      }
      val uri = checkNotNull(resolver.insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values))
      try {
        checkNotNull(resolver.openOutputStream(uri)).use { check(image.ref.compress(Bitmap.CompressFormat.JPEG, 95, it)) }
        values.clear()
        values.put("is_pending", 0)
        check(resolver.update(uri, values, null, null) == 1)
      } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw e
      }
    }.runOnQueue(previews)
    AsyncFunction("thumbnail") { account: String, source: String, kind: String, edge: Int ->
      synchronized(this@CloudMediaModule) {
        val dir = space(account)
        dir.mkdirs()
        val now = System.currentTimeMillis()
        root.walkTopDown().filter { it.isFile && now - it.lastModified() > 900000L }.forEach { it.delete() }
        require(root.walkTopDown().filter { it.isFile }.sumOf { it.length() } < 48L * 1024 * 1024) { "Preview cache full" }
        val bitmap = render(context, local(source), kind, edge)
        if (edge == 512) {
          try { return@synchronized compactThumbnail(bitmap, dir) }
          finally { bitmap.recycle() }
        }
        val output = File.createTempFile("preview-", ".png", dir)
        try {
          output.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
          mapOf("uri" to Uri.fromFile(output).toString(), "width" to bitmap.width, "height" to bitmap.height,
            "mime" to "image/png", "bytes" to output.length())
        } catch (e: Throwable) { output.delete(); throw e }
        finally { bitmap.recycle() }
      }
    }.runOnQueue(previews)
    AsyncFunction("release") { account: String, value: String ->
      val file = File(requireNotNull(local(value).path)).canonicalFile
      require(file.parentFile == space(account).canonicalFile)
      file.delete()
    }.runOnQueue(previews)
    AsyncFunction("clearTemporary") {
      PrivatePlayback.epoch++
      synchronized(this@CloudMediaModule) { check(root.deleteRecursively()) }
    }.runOnQueue(previews)
    Function("issueSource") { account:String,item:String,kind:String,wifi:Boolean ->
      MediaProvider.issue(RemoteMedia(context,account,item,wifi),kind)
    }
    Function("releaseSource") { uri:String -> MediaProvider.remove(uri) }
    AsyncFunction("invalidate") { account:String,item:String ->
      cipherCache.invalidate(UUID.fromString(account),UUID.fromString(item))
    }.runOnQueue(previews)
    AsyncFunction("logout") { account:String -> cipherCache.logout(UUID.fromString(account)) }.runOnQueue(previews)
    AsyncFunction("fetchThumbnail") { account:String,item:String,wifi:Boolean ->
      val dir=space(account)
      dir.mkdirs()
      val image=RemoteMedia(context,account,item,wifi).fetch(cipherCache,dir)
      Uri.fromFile(image).toString()
    }.runOnQueue(previews)
    fun galleryImage(account:String,item:String,wifi:Boolean,edge:Int,grant:org.json.JSONObject?=null):Map<String,Any> {
      val dir = space(account)
      dir.mkdirs()
      val media=RemoteMedia(context,account,item,wifi)
      val image = if(grant==null) media.fetch(cipherCache,dir) else media.fetch(cipherCache,dir,grant)
      return try {
        // Keep only a grid-sized copy of the decrypted image. The encrypted original stays intact.
        if ((edge == 128 || edge == 256) && android.os.Build.VERSION.SDK_INT >= 28) {
          val bitmap = render(context, Uri.fromFile(image), "image", edge)
          try {
            @Suppress("DEPRECATION")
            val format = if (image.extension == "webp") Bitmap.CompressFormat.WEBP else Bitmap.CompressFormat.PNG
            image.outputStream().use { check(bitmap.compress(format, 95, it)) }
          } finally { bitmap.recycle() }
        }
        mapOf("uri" to Uri.fromFile(image).toString(), "bytes" to image.length())
      } catch (e: Throwable) { image.delete(); throw e }
    }
    AsyncFunction("fetchGalleryThumbnail") { account:String, item:String, wifi:Boolean, edge:Int ->
      galleryImage(account,item,wifi,edge)
    }.runOnQueue(previews)
    AsyncFunction("fetchGalleryBatch") { account:String, items:List<String>, wifi:Boolean, edge:Int ->
      require(items.size in 1..8 && edge in listOf(128,256,512))
      val request=RemoteMedia(context,account,items.first(),wifi)
      val grants=request.gallery(items)
      val results=mutableMapOf<String,Map<String,Any>>()
      for (item in items.distinct()) {
        val grant=grants.optJSONObject(item) ?: continue
        try {
          request.access()
          check(grant.getString("owner")==account)
          results[item]=galleryImage(account,item,wifi,edge,grant)
        } catch (_:Exception) {
          // A failed item can fall back independently without losing its siblings.
        }
      }
      results
    }.runOnQueue(previews)
    AsyncFunction("commitThumbnail") { ticket: String, account: String, uri: String, width: Int, height: Int,wifi:Boolean ->
      val image = File(requireNotNull(local(uri).path)).canonicalFile
      require(image.parentFile == space(account).canonicalFile && image.isFile)
      require(width in 1..2048 && height in 1..2048)
      RemoteMedia(context,account,ticket,wifi).publish(image,width,height)
    }.runOnQueue(publication)
    AsyncFunction("completedDownload") { account:String, job:String, item:String ->
      val record = org.json.JSONObject(app.cloudspace.storage.Transfers.status(context,job))
      require(record.getString("account")==account && record.getString("version")==item)
      require(record.getString("direction")=="download" && record.getString("state")=="complete")
      require(!record.has("members"))
      if (record.has("destination")) {
        val uri = Uri.parse(record.getString("path"))
        require(uri.scheme == "content" && uri.authority == "media")
        checkNotNull(context.contentResolver.openFileDescriptor(uri, "r")).close()
        return@AsyncFunction uri.toString()
      }
      val file = File(context.noBackupFilesDir,"transfers/" + UUID.fromString(job) + "/content")
      require(file.isFile && file.absolutePath==record.getString("path"))
      Uri.fromFile(file).toString()
    }
    Function("setPlaybackSession") { endpoint:String,owner:String,token:String,expiresAt:Double ->
      PlaybackSession.install(endpoint,owner,token,expiresAt.toLong())
    }
    Function("clearPlaybackSession") { PlaybackSession.clear();MediaProvider.clear();DocumentShareProvider.clear() }
    OnDestroy { PlaybackSession.clear();MediaProvider.clear();DocumentShareProvider.clear() }
    AsyncFunction("openStream") { account:String,item: String,wifiOnly:Boolean ->
      val activity = requireNotNull(appContext.currentActivity)
      check(app.cloudspace.storage.Transfers.session != null || PlaybackSession.active != null)
      activity.startActivity(Intent(activity, StreamActivity::class.java).putExtra("item", item).putExtra("account",account).putExtra("wifi",wifiOnly).putExtra("epoch",PrivatePlayback.epoch))
    }
    AsyncFunction("openExternal") { value:String, extension:String ->
      val source=local(value)
      require(source.authority!=context.packageName+".privateMedia")
      val mime=android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase())
        ?: "application/octet-stream"
      val uri=if(source.scheme=="file") DocumentShareProvider.issue(context,source,mime) else source
      val activity=requireNotNull(appContext.currentActivity)
      val view=Intent(Intent.ACTION_VIEW).setDataAndType(uri,context.contentResolver.getType(uri) ?: mime)
      view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      activity.startActivity(Intent.createChooser(view,"Open original with"))
    }
    AsyncFunction("openDocument") { source: String ->
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(activity, DocumentActivity::class.java).setData(local(source)))
    }
    AsyncFunction("pdfPage") { source: String, page: Int ->
      val descriptor = requireNotNull(context.contentResolver.openFileDescriptor(local(source), "r"))
      descriptor.use { fd ->
        android.graphics.pdf.PdfRenderer(fd).use { pdf ->
          val bitmap = pageBitmap(pdf, page, 1280)
          try {
            val bytes = java.io.ByteArrayOutputStream()
            check(bitmap.compress(Bitmap.CompressFormat.JPEG, 90, bytes))
            mapOf("count" to pdf.pageCount, "uri" to
              "data:image/jpeg;base64," + android.util.Base64.encodeToString(bytes.toByteArray(), android.util.Base64.NO_WRAP))
          } finally { bitmap.recycle() }
        }
      }
    }
  }
}
