package app.cloudspace.storage;

import java.io.*;
import java.security.*;
import java.util.*;

public class StreamCheck {
    static final UUID owner = UUID.randomUUID(), version = UUID.randomUUID();
    static final byte[] key = new byte[32];
    static final int size = 32 << 20;

    static EncryptedPart frame(long total, int number) throws Exception {
        return new EncryptedPart(key, owner, version, total, size, 1048576, number);
    }

    static void reject(EncryptedPart frame, byte[] data) throws Exception {
        try {
            frame.decrypt(new ByteArrayInputStream(data), OutputStream.nullOutputStream());
            throw new AssertionError("Accepted corrupted stream");
        } catch (IOException expected) { }
    }

    public static void main(String[] args) throws Exception {
        String[][] signatures = {
            {"89504e470d0a1a0a","image/png"}, {"ffd8ff","image/jpeg"}, {"474946383961","image/gif"},
            {"255044462d","application/pdf"}, {"664c6143","audio/flac"}, {"524946460000000057454250","image/webp"},
            {"524946460000000057415645","audio/wav"}, {"00000018667479706865696300000000","image/heic"},
            {"00000018667479706176696600000000","image/avif"},
            {"00000018667479704d34412000000000","audio/mp4"},
            {"00000018667479704d34562000000000","video/mp4"},
            {"000000186674797069736f6d00000000","application/mp4"},
            {"000000046674797069736f6d00000000","application/octet-stream"},
            {"","application/octet-stream"}
        };
        for (String[] example : signatures) {
            VerifyObject.Header header = new VerifyObject.Header();
            for (byte value : HexFormat.of().parseHex(example[0])) header.write(value);
            if (!example[1].equals(header.mime())) throw new AssertionError("Invalid MIME classification");
        }
        new SecureRandom().nextBytes(key);
        for (int n : new int[]{0,1,1048520,1048521}) {
            var part = frame(n, 1);
            var output = new ByteArrayOutputStream();
            part.encrypt(new ByteArrayInputStream(new byte[n]), output);
            var bytes = output.toByteArray();
            if (bytes.length != n+40+16*((n+40+1048559)/1048560)) throw new AssertionError();
            part.decrypt(new ByteArrayInputStream(bytes), OutputStream.nullOutputStream());
            reject(part, Arrays.copyOf(bytes, bytes.length-1));
            reject(new EncryptedPart(key, owner, UUID.randomUUID(), n, size, 1048576, 1), bytes);
            bytes[bytes.length-1] ^= 1;
            reject(part, bytes);
        }
        long total = Long.parseLong(args[0]);
        var hash = MessageDigest.getInstance("SHA-256");
        InputStream zeros = new InputStream() {
            public int read() { return 0; }
            public int read(byte[] b,int off,int len) {
                Arrays.fill(b,off,off+len,(byte)0);
                return len;
            }
        };
        var source = new DigestInputStream(zeros, hash);
        var child = new ProcessBuilder("java","-Xmx96m","-cp",System.getProperty("java.class.path"),
            "app.cloudspace.storage.VerifyObject",owner.toString(),version.toString(),args[0],
            Integer.toString(size),"1048576").redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try (var pipe = new BufferedOutputStream(child.getOutputStream())) {
            pipe.write(key);
            for (int i=1; i<=frame(total,1).count; i++) {
                frame(total,i).encrypt(source,new FilterOutputStream(pipe) {
                    public void write(byte[] b,int off,int len) throws IOException { out.write(b,off,len); }
                    public void close() throws IOException { flush(); }
                });
            }
        }
        String result = new String(child.getInputStream().readAllBytes()).trim();
        if (child.waitFor()!=0 || !result.equals(HexFormat.of().formatHex(hash.digest()))) throw new AssertionError();
        System.out.println("Verified "+total+" bytes and rejected tampering, truncation and version substitution");
    }
}
