package app.projectcloud.media

import android.content.Context

object MediaDisk {
  private var current: CipherCache? = null
  private fun prefs(context: Context) = context.getSharedPreferences("media-cache", Context.MODE_PRIVATE)
  fun large(context: Context) = prefs(context).getBoolean("large", false)
  private fun bytes(large: Boolean) = (if (large) 500L else 250L) * 1024 * 1024

  @Synchronized fun get(context: Context): CipherCache =
    current ?: CipherCache(context.cacheDir, bytes(large(context))).also {
      it.recover()
      current = it
    }

  @Synchronized fun resize(context: Context, large: Boolean) {
    get(context).resize(bytes(large))
    prefs(context).edit().putBoolean("large", large).apply()
  }
}
