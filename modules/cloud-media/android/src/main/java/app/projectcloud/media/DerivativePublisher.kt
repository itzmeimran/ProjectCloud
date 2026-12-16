package app.projectcloud.media

import java.io.File

/** Installed by the authenticated storage engine. The ticket identifies an existing reservation;
 * the adapter resolves owner, source version and encryption context independently of JS. */
object DerivativePublisher {
  @Volatile var commit: ((String, File, Int, Int) -> Unit)? = null
}
