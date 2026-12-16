package app.projectcloud.media

import android.content.Context
import android.graphics.*
import android.graphics.pdf.PdfRenderer
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import kotlin.math.*

internal fun fit(width: Int, height: Int, edge: Int): Pair<Int, Int> {
  require(width > 0 && height > 0)
  val scale = min(1.0, edge.toDouble() / max(width, height))
  return max(1, (width * scale).roundToInt()) to max(1, (height * scale).roundToInt())
}

internal fun local(value: String): Uri = Uri.parse(value).also {
  require(it.scheme == "content" || it.scheme == "file") { "Local media required" }
}

internal fun pageBitmap(renderer: PdfRenderer, index: Int, edge: Int): Bitmap =
  renderer.openPage(index).use { page ->
    val scale = edge.toFloat() / max(page.width, page.height)
    val image = Bitmap.createBitmap(max(1,(page.width * scale).toInt()), max(1,(page.height * scale).toInt()), Bitmap.Config.ARGB_8888)
    image.eraseColor(Color.WHITE)
    page.render(image, null, Matrix().apply { setScale(scale, scale) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
    image
  }

internal fun decode(source: ImageDecoder.Source, edge: Int) = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
    val (w, h) = fit(info.size.width, info.size.height, edge)
    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    decoder.setTargetSize(w, h)
  }

internal fun render(context: Context, uri: Uri, kind: String, edge: Int): Bitmap {
  require(edge in 32..2048)
  val resolver = context.contentResolver
  if (kind == "pdf") return requireNotNull(resolver.openFileDescriptor(uri, "r")).use { fd ->
    PdfRenderer(fd).use { pageBitmap(it, 0, edge) }
  }
  require(Build.VERSION.SDK_INT >= 28) { "Decoder unavailable" }
  if (kind == "image") return decode(ImageDecoder.createSource(resolver, uri),edge)
  val media = MediaMetadataRetriever()
  try {
    media.setDataSource(context, uri)
    if (kind == "audio") {
      val artwork = requireNotNull(media.embeddedPicture) { "No artwork" }
      return decode(ImageDecoder.createSource(java.nio.ByteBuffer.wrap(artwork)),edge)
    }
    require(kind == "video")
    val (w,h) = fit(requireNotNull(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)).toInt(),
      requireNotNull(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)).toInt(), edge)
    return requireNotNull(media.getScaledFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, w, h))
  } finally { media.release() }
}

