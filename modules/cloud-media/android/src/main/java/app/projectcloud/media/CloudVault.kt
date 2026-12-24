package app.projectcloud.media

import android.content.Context
import android.net.Uri
import java.io.*
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/** All operations run on the module's serial vault queue. Only wrapped keys,
 * authenticated headers and ciphertext enter the no-backup directory. */
internal class CloudVault(private val context:Context, private val owner:UUID, wifi:Boolean) {
    private val root=File(context.noBackupFilesDir,"vault-v1/$owner").apply { mkdirs() }
    private val device=PrivateCopies(context,owner.toString())
    private val crypto=VaultCrypto(owner)
    private val server by lazy { VaultRemote(context,owner,wifi) }
    private val local=File(root,"device.key")
    private fun header(id:UUID)=File(root,"$id.header")
    private fun blob(id:UUID)=File(root,"$id.enc")
    private fun pending(id:UUID)=File(root,"$id.pending")
    private fun File.replace(data:ByteArray) {
        val temp=File(root,"$name.tmp")
        temp.outputStream().use { it.write(data); it.fd.sync() }
        check(temp.renameTo(this))
    }
    private fun ids()=root.listFiles().orEmpty().filter { it.extension=="header" }.map { UUID.fromString(it.nameWithoutExtension) }
    private fun metadata(master:ByteArray,id:UUID):JSONObject {
        val raw=crypto.open(master,"header/$id",header(id).readText())
        return try { JSONObject(String(raw)) } finally { raw.fill(0) }
    }
    private fun remember(master:ByteArray) { local.replace(device.protect(master)) }
    private fun add(master:ByteArray,name:String,input:InputStream,id:UUID=UUID.randomUUID()) {
        require(name.isNotBlank() && name.length<=255 && !name.contains('/') && !name.contains('\\'))
        if(header(id).exists()) return
        val fileKey=crypto.random()
        val temp=File(root,"$id.tmp")
        try {
            val hash=MessageDigest.getInstance("SHA-256")
            temp.outputStream().use { crypto.encrypt(fileKey,id,input,DigestOutputStream(it,hash)) }
            val info=JSONObject().put("name",name).put("key",crypto.encode(fileKey))
                .put("size",temp.length()).put("hash",crypto.encode(hash.digest()))
            val box=crypto.seal(master,"header/$id",info.toString().toByteArray())
            check(temp.renameTo(blob(id)))
            pending(id).replace(byteArrayOf())
            header(id).replace(box.toByteArray())
        } finally { fileKey.fill(0); temp.delete() }
    }
    private fun remove(id:UUID) {
        for (f in listOf(blob(id),pending(id),header(id))) check(!f.exists() || f.delete())
    }
    private fun download(id:UUID,info:JSONObject) {
        val temp=File(root,"$id.tmp")
        try {
            server.download(id,temp,info.getLong("size"))
            val hash=MessageDigest.getInstance("SHA-256")
            temp.inputStream().use { input ->
                val buffer=ByteArray(65536)
                while(true) {
                    val n=input.read(buffer)
                    if(n<0) break
                    hash.update(buffer,0,n)
                }
            }
            check(crypto.encode(hash.digest())==info.getString("hash"))
            check(temp.renameTo(blob(id)))
        } finally { temp.delete() }
    }
    // Reconciliation needs no plaintext key. Only explicit tombstones remove
    // copies. A failed or partial listing must never be interpreted as deletion.
    private fun sync():JSONObject {
        if(!local.exists()) return JSONObject()
        val checkpoint=File(root,"sync.cursor")
        var after=if(checkpoint.exists()) checkpoint.readText().toLongOrNull() ?: 0L else 0L
        var changed=0
        do {
            val page=server.request("changes",data=JSONObject().put("cursor",after.toString()))
            val rows=page.getJSONArray("rows")
            check(rows.length()>0 || !page.getBoolean("more"))
            for(i in 0 until rows.length()) {
                val row=rows.getJSONObject(i)
                val id=UUID.fromString(row.getString("id"))
                val revision=row.getString("cursor").toLong()
                check(revision>after)
                after=revision
                if(row.getBoolean("deleted")) { remove(id); continue }
                val box=row.getString("header")
                if(header(id).exists()) check(header(id).readText()==box)
                if(row.getBoolean("ready")) {
                    if(!header(id).exists()) header(id).replace(box.toByteArray())
                    pending(id).delete()
                }
            }
            // A failed page replays idempotently after restart.
            if(rows.length()>0) checkpoint.replace(after.toString().toByteArray())
            changed+=rows.length()
        } while(page.getBoolean("more"))
        var failed=0
        for(id in ids().filter { pending(it).exists() }) {
            try {
                server.upload(id,header(id).readText(),blob(id))
                pending(id).delete()
                changed++
            } catch (_:Exception) { failed++ }
        }
        return JSONObject().put("failed",failed).put("changed",changed)
    }
    private fun list(master:ByteArray):JSONObject {
        val rows=JSONArray()
        var unreadable=0
        for(id in ids()) {
            val info=try { metadata(master,id) } catch (_:Exception) { unreadable++; continue }
            rows.put(JSONObject().put("id",id.toString()).put("name",info.getString("name"))
                .put("status",when {
                    pending(id).exists() -> "Pending"
                    blob(id).exists() -> "Synced"
                    else -> "Cloud"
                }))
        }
        // Legacy keys can become unavailable after a device credential reset.
        // They must never prevent recovery from the cloud.
        val legacy=runCatching { device.list() }
        for(row in legacy.getOrDefault(emptyList())) {
            rows.put(JSONObject(row).put("status","Device only"))
        }
        return JSONObject().put("rows",rows).put("legacyError",legacy.isFailure || unreadable>0)
    }
    fun run(op:String,args:JSONObject):JSONObject {
        require(android.os.Build.VERSION.SDK_INT>=29)
        when(op) {
            "status" -> return JSONObject().put("local",local.exists())
                .put("legacy",File(context.noBackupFilesDir,"projectcloud.private.$owner").listFiles().orEmpty().any { it.extension=="vault" })
            "sync" -> return sync()
            "keys" -> return JSONObject().put("exists",server.request("keys").getString("envelope").isNotEmpty())
            "generate" -> {
                val key=crypto.random()
                return try { JSONObject().put("recovery",crypto.encode(key)) } finally { key.fill(0) }
            }
            "legacy" -> return JSONObject().put("rows",JSONArray(device.list().map { JSONObject(it).put("status","Device only") }))
            "legacyExport" -> { device.export(args.getString("id")); return JSONObject() }
            "legacyDelete" -> { device.delete(args.getString("id")); return JSONObject() }
        }
        val password=args.optString("password")
        val previous=if(op=="unlock" || op=="recover") server.request("keys").getString("envelope") else ""
        val master=when(op) {
            "create" -> crypto.random()
            "unlock","recover" -> crypto.unlock(previous,password,if(op=="recover") args.getString("recovery") else "")
            else -> device.unlock(local.readBytes())
        }
        try {
            if(op=="create" || op=="recover") {
                val recovery=crypto.decode(args.getString("recovery"))
                val envelope=try { crypto.wrap(master,password,recovery) } finally { recovery.fill(0) }
                server.request(if(op=="create") "create" else "reset",
                    data=JSONObject().put("envelope",envelope).put("previous",previous))
            }
            when(op) {
                "create","recover","unlock" -> remember(master)
                "list" -> Unit
                "add" -> {
                    val uri=Uri.parse(args.getString("uri"))
                    require(uri.scheme=="content")
                    checkNotNull(context.contentResolver.openInputStream(uri)).use { add(master,args.getString("name"),it) }
                }
                "import" -> {
                    val (name,bytes)=device.legacy(args.getString("id"))
                    try { add(master,name,bytes.inputStream()) } finally { bytes.fill(0) }
                }
                "download","export","delete" -> {
                    val id=UUID.fromString(args.getString("id"))
                    val info=metadata(master,id)
                    when(op) {
                        "delete" -> { server.request("delete",id); remove(id) }
                        "download" -> download(id,info)
                        else -> {
                            val key=crypto.decode(info.getString("key"))
                            try {
                                device.publish(info.getString("name")) { out ->
                                    blob(id).inputStream().use { crypto.decrypt(key,id,it,out) }
                                }
                            } finally { key.fill(0) }
                        }
                    }
                }
                else -> error("Unknown operation")
            }
            return list(master)
        } finally { master.fill(0) }
    }
}
