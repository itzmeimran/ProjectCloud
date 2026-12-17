package app.cloudspace.storage;

import java.io.*;
import java.security.*;
import java.util.*;

/** Binary stdin: 32 byte ephemeral DEK followed by exactly one pinned ciphertext object. */
public final class VerifyObject {
    private static class Body extends FilterInputStream {
        long remaining;
        Body(InputStream input, long size) { super(input); remaining=size; }
        public int read(byte[] b,int off,int len) throws IOException {
            if (remaining==0) return -1;
            int n=super.read(b,off,(int)Math.min(len,remaining));
            if (n<0) throw new EOFException();
            remaining-=n;
            return n;
        }
        public int read() throws IOException {
            if (remaining==0) return -1;
            int n=super.read();
            if(n<0) throw new EOFException();
            remaining--;
            return n;
        }
        public void close() { /* Parent owns the concatenated object. */ }
    }

    // Only the leading signature is needed. Never emit source bytes in worker output.
    static final class Header extends OutputStream {
        final byte[] prefix = new byte[16];
        int size;
        public void write(int value) {
            if (size < prefix.length) prefix[size++] = (byte) value;
        }
        public void write(byte[] bytes, int offset, int length) {
            int count = Math.min(length, prefix.length - size);
            System.arraycopy(bytes, offset, prefix, size, count);
            size += count;
        }
        String mime() {
            String hex = HexFormat.of().formatHex(prefix, 0, size);
            if (hex.startsWith("89504e470d0a1a0a")) return "image/png";
            if (hex.startsWith("ffd8ff")) return "image/jpeg";
            if (hex.startsWith("474946383761") || hex.startsWith("474946383961")) return "image/gif";
            if (hex.startsWith("255044462d")) return "application/pdf";
            if (hex.startsWith("664c6143")) return "audio/flac";
            if (hex.startsWith("52494646") && hex.startsWith("57454250", 16)) return "image/webp";
            if (hex.startsWith("52494646") && hex.startsWith("57415645", 16)) return "audio/wav";
            if (size == prefix.length && hex.startsWith("66747970", 8)) {
                long boxSize = Integer.toUnsignedLong(java.nio.ByteBuffer.wrap(prefix).getInt());
                if (boxSize >= 16) {
                    String brand = new String(prefix, 8, 4, java.nio.charset.StandardCharsets.US_ASCII);
                    switch (brand) {
                        case "heic": case "heix": return "image/heic";
                        case "avif": return "image/avif";
                        case "M4A ": return "audio/mp4";
                        case "M4V ": return "video/mp4";
                        case "isom": case "iso2": case "mp41": case "mp42":
                            // These container brands can represent audio-only or video content.
                            return "application/mp4";
                        default: break;
                    }
                }
            }
            return "application/octet-stream";
        }
    }

    public static void main(String[] args) throws Exception {
        UUID owner=UUID.fromString(args[0]), version=UUID.fromString(args[1]);
        long total=Long.parseLong(args[2]);
        int partSize=Integer.parseInt(args[3]), segment=Integer.parseInt(args[4]);
        InputStream input=new BufferedInputStream(System.in);
        byte[] key=input.readNBytes(32);
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        Header header = new Header();
        try (DigestOutputStream sink=new DigestOutputStream(header,sha)) {
            for (int n=1;;n++) {
                EncryptedPart part=new EncryptedPart(key,owner,version,total,partSize,segment,n);
                Body body=new Body(input,part.storedLength);
                part.decrypt(body,sink);
                if(body.remaining!=0) throw new IOException("Incomplete part");
                if(n==part.count) break;
            }
            if(input.read()!=-1) throw new IOException("Extra bytes");
            String digest = HexFormat.of().formatHex(sha.digest());
            System.out.println(args.length == 6 && "--mime".equals(args[5]) ? digest + " " + header.mime() : digest);
        } finally { Arrays.fill(key,(byte)0); Arrays.fill(header.prefix,(byte)0); }
    }
}
