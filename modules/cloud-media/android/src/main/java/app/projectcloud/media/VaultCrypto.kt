package app.projectcloud.media

import com.google.crypto.tink.subtle.AesGcmHkdfStreaming
import java.io.InputStream
import java.io.OutputStream
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** Format 1. All labels include the account. File content uses an independent
 * random key inside the authenticated metadata envelope. */
internal class VaultCrypto(owner: UUID) {
    private val prefix = "projectcloud/vault/1/$owner/"
    private val rng = SecureRandom()
    fun random() = ByteArray(32).also { rng.nextBytes(it) }
    fun encode(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    fun decode(value: String): ByteArray = Base64.getUrlDecoder().decode(value)
    private fun derive(password: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, 600000, 256)
        return try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded }
        finally { spec.clearPassword() }
    }
    fun seal(key: ByteArray, purpose: String, value: ByteArray): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"))
        cipher.updateAAD((prefix + purpose).toByteArray())
        check(cipher.iv.size == 12)
        return encode(cipher.iv + cipher.doFinal(value))
    }
    fun open(key: ByteArray, purpose: String, box: String): ByteArray {
        val bytes = decode(box)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, bytes, 0, 12))
        cipher.updateAAD((prefix + purpose).toByteArray())
        return cipher.doFinal(bytes, 12, bytes.size - 12)
    }
    fun wrap(master: ByteArray, password: String, recovery: ByteArray): String {
        require(password.length in 12..1024 && recovery.size == 32 && master.size == 32)
        val salt = random()
        val key = derive(password, salt)
        return try { listOf("v1", encode(salt), seal(key,"password",master), seal(recovery,"recovery",master)).joinToString(".") }
        finally { key.fill(0) }
    }
    fun unlock(envelope: String, password: String, recovery: String): ByteArray {
        val fields = envelope.split('.')
        require(fields.size == 4 && fields[0] == "v1")
        val reset = recovery.isNotBlank()
        val key = if (reset) decode(recovery.trim()) else derive(password, decode(fields[1]))
        return try {
            require(key.size == 32)
            if (reset) open(key,"recovery",fields[3]) else open(key,"password",fields[2])
        } finally { key.fill(0) }
    }
    private fun stream(key: ByteArray) = AesGcmHkdfStreaming(key,"HmacSha256",32,1048576,0)
    fun encrypt(key: ByteArray, id: UUID, input: InputStream, target: OutputStream) {
        stream(key).newEncryptingStream(target, (prefix + id).toByteArray()).use { input.copyTo(it,65536) }
    }
    fun decrypt(key: ByteArray, id: UUID, input: InputStream, target: OutputStream) {
        stream(key).newDecryptingStream(input, (prefix + id).toByteArray()).use { it.copyTo(target,65536) }
    }
}
