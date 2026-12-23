package app.projectcloud.media

import android.content.Context
import android.net.Uri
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
    private val key:SecretKey by lazy {
        val store=KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        store.getKey(alias,null) as? SecretKey ?: run {
            check(root.listFiles().orEmpty().none { it.extension=="vault" }) { "Device key unavailable" }
            val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
            @Suppress("DEPRECATION")
            val spec=KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(30).build()
            generator.init(spec)
            generator.generateKey()
        }
    }
    private fun file(id:String)=File(root,UUID.fromString(id).toString()+".vault")
    private fun seal(data:ByteArray,label:String):ByteArray {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        cipher.updateAAD(label.toByteArray())
        check(cipher.iv.size==12)
        return cipher.iv+cipher.doFinal(data)
    }
    private fun open(data:ByteArray,label:String):ByteArray {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,data,0,12))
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
    fun add(source:String,name:String) {
        val uri=Uri.parse(source)
        require(uri.scheme=="content" && name.isNotBlank() && name.length<=255 && !name.contains('/') && !name.contains('\\'))
        val bytes=checkNotNull(context.contentResolver.openInputStream(uri)).use { input ->
            val out=java.io.ByteArrayOutputStream()
            val buffer=ByteArray(65536)
            while(true){
                val count=input.read(buffer)
                if(count<0)break
                require(out.size()+count<=8*1024*1024){"Choose a file up to 8 MiB."}
                out.write(buffer,0,count)
            }
            out.toByteArray()
        }
        val id=UUID.randomUUID().toString()
        val header=seal(name.toByteArray(),id+":name")
        val content=seal(bytes,id+":content")
        val temp=File(root,id+".tmp")
        try {
            DataOutputStream(temp.outputStream()).use { it.writeShort(header.size);it.write(header);it.write(content) }
            check(temp.renameTo(file(id)))
        } finally { temp.delete() }
    }
    fun delete(id:String){ read(id);check(file(id).delete()) }
    fun export(id:String){
        require(android.os.Build.VERSION.SDK_INT>=29)
        val (name,bytes)=read(id,true)
        val values=android.content.ContentValues().apply {
            put("_display_name",name)
            put("mime_type","application/octet-stream")
            put("is_pending",1)
        }
        val resolver=context.contentResolver
        val uri=checkNotNull(resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,values))
        try {
            checkNotNull(resolver.openOutputStream(uri)).use { it.write(bytes) }
            values.clear();values.put("is_pending",0)
            check(resolver.update(uri,values,null,null)==1)
        } catch(e:Exception){resolver.delete(uri,null,null);throw e}
    }
}
