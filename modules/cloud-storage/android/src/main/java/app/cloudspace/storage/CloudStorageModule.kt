package app.cloudspace.storage

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

class CloudStorageModule : Module() {
    private val context get() = requireNotNull(appContext.reactContext)
    private fun requireAccount(account: String) {
        check(Transfers.session?.accessTokenFor(UUID.fromString(account)) != null) { "Verify the active account" }
    }
    private fun requireJob(id: String) = requireAccount(Transfers.read(context,id).getString("account"))

    override fun definition() = ModuleDefinition {
        Name("CloudStorage")
        Events("uploadProgress")
        OnStartObserving {
            Transfers.onUploadProgress = { sample -> sendEvent("uploadProgress", sample) }
        }
        OnStopObserving { Transfers.onUploadProgress = null }
        OnDestroy { Transfers.onUploadProgress = null }
        AsyncFunction("enqueue") { request: String -> requireAccount(org.json.JSONObject(request).getString("account")); Transfers.enqueue(context, request) }
        AsyncFunction("setConcurrency") { account: String, limit: Int ->
            requireAccount(account)
            Transfers.setConcurrency(context, account, limit)
        }
        AsyncFunction("setWifiOnly") { account: String, wifi: Boolean -> requireAccount(account); Transfers.setWifiOnly(context, account, wifi) }
        AsyncFunction("setUploadNotifications") { account: String, enabled: Boolean ->
            requireAccount(account)
            TransferNotifications.setUploadsEnabled(context, account, enabled)
        }
        AsyncFunction("command") { id: String, action: String -> requireJob(id); Transfers.command(context, id, action) }
        AsyncFunction("status") { id: String ->
            val job = Transfers.read(context, id)
            val account = UUID.fromString(job.getString("account"))
            // The polling timer can overlap token refresh or workspace lock.
            // Disclose no job data until this account has an active credential.
            if (Transfers.session?.accessTokenFor(account) == null) null
            else Transfers.describeStatus(context, job, id)
        }
        AsyncFunction("list") { account: String -> requireAccount(account); Transfers.list(context, account) }
    }
}
