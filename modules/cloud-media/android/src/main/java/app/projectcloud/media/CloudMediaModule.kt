package app.projectcloud.media

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

class CloudMediaModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val root get() = File(context.cacheDir, "cloud-media-v1")
  private fun space(account: String) = File(root, UUID.fromString(account).toString())

  override fun definition() = ModuleDefinition {
    Name("CloudMedia")
    AsyncFunction("thumbnail") { account: String, source: String, kind: String, edge: Int ->
      synchronized(this@CloudMediaModule) {
        val dir = space(account)
        dir.mkdirs()
        val now = System.currentTimeMillis()
        root.walkTopDown().filter { it.isFile && now - it.lastModified() > 900000L }.forEach { it.delete() }
        require(root.walkTopDown().filter { it.isFile }.sumOf { it.length() } < 48L * 1024 * 1024) { "Preview cache full" }
        val bitmap = render(context, local(source), kind, edge)
        val output = File.createTempFile("preview-", ".png", dir)
        try {
          output.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
          mapOf("uri" to Uri.fromFile(output).toString(), "width" to bitmap.width, "height" to bitmap.height,
            "mime" to "image/png", "bytes" to output.length())
        } catch (e: Throwable) { output.delete(); throw e }
        finally { bitmap.recycle() }
      }
    }
    AsyncFunction("release") { account: String, value: String ->
      val file = File(requireNotNull(local(value).path)).canonicalFile
      require(file.parentFile == space(account).canonicalFile)
      file.delete()
    }
    AsyncFunction("clearTemporary") {
      synchronized(this@CloudMediaModule) { check(root.deleteRecursively()) }
    }
    AsyncFunction("commitThumbnail") { ticket: String, account: String, uri: String, width: Int, height: Int ->
      val image = File(requireNotNull(local(uri).path)).canonicalFile
      require(image.parentFile == space(account).canonicalFile && image.isFile)
      require(width in 1..2048 && height in 1..2048)
      requireNotNull(DerivativePublisher.commit).invoke(ticket,image,width,height)
    }
    Function("hasStreaming") { PrivatePlayback.open != null }
    AsyncFunction("openStream") { item: String ->
      val activity = requireNotNull(appContext.currentActivity)
      check(PrivatePlayback.open != null)
      activity.startActivity(Intent(activity, StreamActivity::class.java).putExtra("item", item))
    }
    AsyncFunction("openExternal") { value: String ->
      val uri = local(value)
      require(uri.scheme == "content")
      val activity = requireNotNull(appContext.currentActivity)
      val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri,context.contentResolver.getType(uri) ?: "application/octet-stream")
      view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      activity.startActivity(Intent.createChooser(view, "Open original with"))
    }
    AsyncFunction("openDocument") { source: String ->
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(activity, DocumentActivity::class.java).setData(local(source)))
    }
  }
}



