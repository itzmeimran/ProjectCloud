package app.projectcloud.media

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.DataInputStream
import java.io.DataOutputStream
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Private, device-only copies. No plaintext temporary files or cloud records.
internal class PrivateCopies(private val context:Context, owner:String) {
    private val alias="projectcloud.private."+UUID.fromString(owner)
    private val root=File(context.noBackupFilesDir,alias).apply { mkdirs() }
    private val key:SecretKey by lazy { keyFor(alias) }
    private fun keyFor(label:String, create:Boolean=false):SecretKey {
        val store=KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey(label,null) as? SecretKey ?: run {
            check(create) { "Device key unavailable" }
            val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
            @Suppress("DEPRECATION")
            val spec=KeyGenParameterSpec.Builder(label,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(30).build()
            generator.init(spec)
            generator.generateKey()
        }
    }
    private fun file(id:String)=File(root,UUID.fromString(id).toString()+".vault")
    private fun seal(data:ByteArray,label:String,wrappingKey:SecretKey):ByteArray {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,wrappingKey)
        cipher.updateAAD(label.toByteArray())
        check(cipher.iv.size==12)
        return cipher.iv+cipher.doFinal(data)
    }
    private fun open(data:ByteArray,label:String,wrappingKey:SecretKey=key):ByteArray {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,wrappingKey,GCMParameterSpec(128,data,0,12))
        cipher.updateAAD(label.toByteArray())
        return cipher.doFinal(data,12,data.size-12)
    }
    private fun read(id:String,content:Boolean=false):Pair<String,ByteArray> =
        DataInputStream(file(id).inputStream()).use { input ->
            val header=ByteArray(input.readUnsignedShort())
            input.readFully(header)
            val name=String(open(header,id+":name"),Charsets.UTF_8)
            name to if(content)open(input.readBytes(),id+":content") else byteArrayOf()
        }
    fun list()=root.listFiles().orEmpty().filter{it.extension=="vault"}.map{
        val id=it.nameWithoutExtension
        mapOf("id" to id,"name" to read(id).first)
    }
    fun legacy(id:String) = read(id,true)
    fun protect(master:ByteArray):ByteArray {
        val id=UUID.randomUUID().toString()
        val label="$alias.vault-v1.$id"
        return id.toByteArray()+seal(master,label,keyFor(label,true))
    }
    fun unlock(box:ByteArray):ByteArray {
        val id=UUID.fromString(String(box,0,36,Charsets.US_ASCII))
        val label="$alias.vault-v1.$id"
        return open(box.copyOfRange(36,box.size),label,keyFor(label))
    }
    fun delete(id:String){ read(id);check(file(id).delete()) }
    fun export(id:String){
        val (name,bytes)=read(id,true)
        try { publish(name) { it.write(bytes) } } finally { bytes.fill(0) }
    }
    fun publish(name:String, write:(java.io.OutputStream)->Unit){
        require(android.os.Build.VERSION.SDK_INT>=29)
        val values=android.content.ContentValues().apply {
            put("_display_name",name)
            put("mime_type","application/octet-stream")
            put("is_pending",1)
        }
        val resolver=context.contentResolver
        val uri=checkNotNull(resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,values))
        try {
            checkNotNull(resolver.openOutputStream(uri)).use(write)
            values.clear();values.put("is_pending",0)
            check(resolver.update(uri,values,null,null)==1)
        } catch(e:Exception){resolver.delete(uri,null,null);throw e}
    }
}
