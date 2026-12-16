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

    public static void main(String[] args) throws Exception {
        UUID owner=UUID.fromString(args[0]), version=UUID.fromString(args[1]);
        long total=Long.parseLong(args[2]);
        int partSize=Integer.parseInt(args[3]), segment=Integer.parseInt(args[4]);
        InputStream input=new BufferedInputStream(System.in);
        byte[] key=input.readNBytes(32);
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        try (DigestOutputStream sink=new DigestOutputStream(OutputStream.nullOutputStream(),sha)) {
            for (int n=1;;n++) {
                EncryptedPart part=new EncryptedPart(key,owner,version,total,partSize,segment,n);
                Body body=new Body(input,part.storedLength);
                part.decrypt(body,sink);
                if(body.remaining!=0) throw new IOException("Incomplete part");
                if(n==part.count) break;
            }
            if(input.read()!=-1) throw new IOException("Extra bytes");
            System.out.println(HexFormat.of().formatHex(sha.digest()));
        } finally { Arrays.fill(key,(byte)0); }
    }
}
