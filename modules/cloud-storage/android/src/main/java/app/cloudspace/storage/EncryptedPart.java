package app.cloudspace.storage;

import com.google.crypto.tink.subtle.AesGcmHkdfStreaming;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.UUID;

/** One independent Tink stream per B2 part. Both endpoints reconstruct AAD from trusted metadata. */
public final class EncryptedPart {
    private final AesGcmHkdfStreaming cipher;
    private final byte[] aad;
    public final long offset, length, storedLength, storedOffset;
    public final int count;

    public EncryptedPart(byte[] key, UUID owner, UUID version, long total, int partSize, int segment,
                         int number) throws GeneralSecurityException {
        if (key.length != 32 || partSize < 5 * 1024 * 1024 || partSize > 256 * 1024 * 1024
                || total < 0 || total > 10000L * partSize
                || (segment != 65536 && segment != 1048576)) throw new IllegalArgumentException("Invalid layout");
        count = (int)Math.max(1, (total + partSize - 1) / partSize);
        if (number < 1 || number > count) throw new IllegalArgumentException("Invalid part");
        offset = (long)(number - 1) * partSize;
        length = Math.min(partSize, total - offset);
        cipher = new AesGcmHkdfStreaming(key, "HmacSha256", 32, segment, 0);
        storedLength = cipher.expectedCiphertextSize(length);
        storedOffset = (number - 1L) * cipher.expectedCiphertextSize(partSize);
        aad = ("cloudspace/1/" + owner + "/" + version + "/" + total + "/" + partSize
                + "/" + segment + "/" + number).getBytes(StandardCharsets.US_ASCII);
    }

    public java.nio.channels.SeekableByteChannel openPlainChannel(java.nio.channels.SeekableByteChannel part)
            throws GeneralSecurityException, IOException {
        return cipher.newSeekableDecryptingChannel(part, aad);
    }

    // Caller positions source at offset. A failed PUT must never be acknowledged by the coordinator.
    public void encrypt(InputStream source, OutputStream body) throws IOException, GeneralSecurityException {
        try (OutputStream encrypted = cipher.newEncryptingStream(body, aad)) {
            copy(source, encrypted, length);
        }
    }

    /** Authenticate the source stream and bind its bytes to a fresh destination version. */
    public void reencrypt(InputStream body, EncryptedPart destination, OutputStream target)
            throws IOException, GeneralSecurityException {
        if (offset != destination.offset || length != destination.length
                || java.util.Arrays.equals(aad, destination.aad))
            throw new IllegalArgumentException("Invalid copy layout");
        try (OutputStream encrypted = destination.cipher.newEncryptingStream(target, destination.aad)) {
            decrypt(body, encrypted);
        }
    }

    // Sink is private staging. Publish only after all parts pass and the final length is exact.
    public void decrypt(InputStream exactPartBody, OutputStream sink) throws IOException, GeneralSecurityException {
        try (InputStream plain = cipher.newDecryptingStream(exactPartBody, aad)) {
            copy(plain, sink, length);
            if (plain.read() != -1) throw new IOException("Unexpected trailing plaintext");
        } catch (ArithmeticException shortTag) {
            // SunJCE can throw on ciphertext shorter than the GCM tag.
            throw new IOException("Invalid encrypted segment", shortTag);
        }
    }

    private static void copy(InputStream in, OutputStream out, long remaining) throws IOException {
        byte[] buffer = new byte[65536];
        try {
            while (remaining > 0) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
                int n = in.read(buffer, 0, (int)Math.min(remaining, buffer.length));
                if (n <= 0) throw new EOFException();
                out.write(buffer, 0, n);
                remaining -= n;
            }
        } finally {
            java.util.Arrays.fill(buffer, (byte)0);
        }
    }
}
