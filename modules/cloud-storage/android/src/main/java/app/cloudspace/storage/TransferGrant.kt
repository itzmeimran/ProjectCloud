package app.cloudspace.storage

import java.net.URL

/** No refresh token or disk persistence. This is never exposed to media,
 * enqueue, queue listing or cloud-to-cloud copies. */
internal class TransferGrant(
    val account: String,
    val endpoint: URL,
    private val token: String,
    val expires: Long,
) {
    fun forUpload(owner: String, localUpload: Boolean, action: String, now: Long): String? =
        token.takeIf { localUpload && owner == account && now < expires &&
            action in actions }

    fun forDownload(owner: String, queued: Boolean, action: String, now: Long): String? =
        token.takeIf { queued && owner == account && now < expires && action == "read" }

    fun renewed(owner: String, value: String, expiry: Long): TransferGrant? =
        if (owner == account && value.isNotBlank() && expiry > expires)
            TransferGrant(account, endpoint, value, expiry) else null

    private companion object {
        val actions = setOf("reserve", "status", "resume", "list", "part", "verifyPart", "stage", "pause", "cancel")
    }
}
