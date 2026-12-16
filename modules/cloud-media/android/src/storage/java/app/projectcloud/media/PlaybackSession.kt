package app.projectcloud.media

import app.cloudspace.storage.StorageSession
import java.net.URL
import java.util.UUID

/** In-memory fallback for playback until the transfer engine registers its own session. */
class PlaybackSession(override val endpoint:URL, val account:UUID):StorageSession {
  @Volatile private var token:String?=null
  @Volatile private var expiry=0L

  fun update(value:String, expiresAt:Long) {
    token=value
    expiry=expiresAt
  }
  override fun accessTokenFor(account:UUID):String? =
    token?.takeIf { this.account==account && System.currentTimeMillis()/1000 < expiry }

  companion object {
    @Volatile var active:PlaybackSession?=null
      private set
    @Synchronized fun install(endpoint:String, owner:String, token:String, expiry:Long) {
      val url=URL(endpoint)
      require(url.protocol=="https" && url.userInfo==null && url.path=="/functions/v1/cloud-storage")
      val subject=UUID.fromString(owner)
      val session=active?.takeIf { it.account==subject && it.endpoint.toExternalForm()==endpoint }
        ?: PlaybackSession(url,subject)
      session.update(token,expiry)
      active=session
    }
    @Synchronized fun clear() {
      active?.token=null
      active=null
      PrivatePlayback.epoch++
    }
  }
}
