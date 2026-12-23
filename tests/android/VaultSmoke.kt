package app.projectcloud.media

import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.io.OutputStream
import java.security.DigestOutputStream

fun main(args:Array<String>) {
    val owner=UUID.randomUUID()
    val id=UUID.randomUUID()
    val source=VaultCrypto(owner)
    val otherPhone=VaultCrypto(owner)
    val master=source.random()
    val recovery=source.random()
    val envelope=source.wrap(master,"synthetic test password",recovery)
    check(master.contentEquals(otherPhone.unlock(envelope,"synthetic test password","")))
    val restored=otherPhone.unlock(envelope,"",source.encode(recovery))
    check(restored.contentEquals(master))
    check(runCatching { otherPhone.unlock(envelope,"wrong","") }.isFailure)
    check(runCatching { VaultCrypto(UUID.randomUUID()).unlock(envelope,"",source.encode(recovery)) }.isFailure)
    val fileKey=source.random()
    val header=source.seal(master,"header/$id",fileKey)
    val opened=otherPhone.open(restored,"header/$id",header)
    val input=File(args.single(),"synthetic")
    val blob=File(args.single(),"ciphertext")
    input.outputStream().use { out ->
        val bytes=ByteArray(65536) { it.toByte() }
        repeat(545) { out.write(bytes) }
    }
    fun digest(file:File):ByteArray {
        val hash=MessageDigest.getInstance("SHA-256")
        file.inputStream().use { it.copyTo(DigestOutputStream(OutputStream.nullOutputStream(),hash)) }
        return hash.digest()
    }
    input.inputStream().use { source.encrypt(fileKey,id,it,blob.outputStream()) }
    val hash=MessageDigest.getInstance("SHA-256")
    otherPhone.decrypt(opened,id,blob.inputStream(),DigestOutputStream(OutputStream.nullOutputStream(),hash))
    check(hash.digest().contentEquals(digest(input)))
    check(runCatching { otherPhone.decrypt(opened,UUID.randomUUID(),blob.inputStream(),OutputStream.nullOutputStream()) }.isFailure)
    java.io.RandomAccessFile(blob,"rw").use { it.setLength(it.length()-1) }
    check(runCatching { otherPhone.decrypt(opened,id,blob.inputStream(),OutputStream.nullOutputStream()) }.isFailure)
    println("PASS password, independent recovery, account and file binding, 34 MiB stream and truncation")
}
