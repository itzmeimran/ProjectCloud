package app.projectcloud.media

import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import java.io.ByteArrayOutputStream
import java.io.File

// Try the full grid resolution first. Always resample from the rendered
// bitmap, never from a previously compressed attempt.
@Suppress("DEPRECATION")
internal fun compactThumbnail(bitmap: Bitmap, dir: File): Map<String, Any> {
  val codec = if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP
  val attempts = listOf(512 to 82, 448 to 80, 384 to 78, 320 to 76, 288 to 74, 256 to 72,
    224 to 70, 192 to 68, 160 to 68, 128 to 68, 96 to 68)
  val bytes = ByteArrayOutputStream()
  for ((edge, quality) in attempts) {
    val (width, height) = fit(bitmap.width, bitmap.height, edge)
    val scaled = Bitmap.createScaledBitmap(bitmap, width, height, true)
    try {
      bytes.reset()
      check(scaled.compress(codec, quality, bytes))
      if (bytes.size() !in 1..32768) continue
      val output = File.createTempFile("preview-", ".webp", dir)
      try {
        output.outputStream().use { bytes.writeTo(it) }
        return mapOf("uri" to Uri.fromFile(output).toString(), "width" to width, "height" to height,
          "mime" to "image/webp", "bytes" to output.length())
      } catch (e: Throwable) { output.delete(); throw e }
    } finally { if (scaled !== bitmap) scaled.recycle() }
  }
  error("Unable to fit thumbnail")
}
