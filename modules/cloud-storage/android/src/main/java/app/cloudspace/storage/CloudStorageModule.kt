package app.cloudspace.storage

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CloudStorageModule : Module() {
    private val context get() = requireNotNull(appContext.reactContext)
    override fun definition() = ModuleDefinition {
        Name("CloudStorage")
        AsyncFunction("enqueue") { request: String -> Transfers.enqueue(context, request) }
        AsyncFunction("command") { id: String, action: String -> Transfers.command(context, id, action) }
        AsyncFunction("status") { id: String -> Transfers.status(context, id) }
        AsyncFunction("list") { account: String -> Transfers.list(context, account) }
    }
}

