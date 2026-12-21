package app.projectcloud.media

import app.cloudspace.storage.StorageSession
import app.cloudspace.storage.Transfers
import java.net.URL
import java.util.UUID

/** The unlocked workspace supplies this short-lived identity. Only the active
 * transfer service may retain its own in-memory copy across a screen lock. */
class PlaybackSession(override val endpoint:URL, val account:UUID):StorageSession {
  @Volatile private var token:String?=null
  @Volatile private var expiry=0L
  override val expiresAtSeconds:Long get()=expiry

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
      if (active!==session) active?.token=null
      active=session
      Transfers.session=session
    }
    @Synchronized fun clear() {
      active?.token=null
      if (Transfers.session===active) Transfers.session=null
      active=null
      PrivatePlayback.epoch++
    }
  }
}
