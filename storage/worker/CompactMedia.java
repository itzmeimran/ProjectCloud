package app.cloudspace.storage;

import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.nio.channels.SeekableByteChannel;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Duration;
import java.util.*;

/** One signed worker lane. Keys and decoded media stay in memory. The codec
 * process only receives verified image bytes or bounded authenticated ranges.
 */
public final class CompactMedia {
    static final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    static byte[] fetch(URI url, long stored, long offset, int size) throws IOException {
        boolean partial = offset != 0 || size != stored;
        var req = HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(50)).GET();
        long last = offset + size - 1;
        if (partial) req.header("Range", "bytes=" + offset + "-" + last);
        try {
            var r = http.send(req.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (r.statusCode() != (partial ? 206 : 200) || r.body().length != size ||
                (partial && !r.headers().firstValue("content-range").orElse("").equals("bytes "+offset+"-"+last+"/"+stored)))
                throw new IOException("provider");
            return r.body();
        } catch (InterruptedException e) { throw new IOException("cancelled"); }
    }

    static final class Movie implements AutoCloseable {
        final byte[] key;
        final UUID owner, id;
        final long total, stored;
        final int partSize, segment;
        final URI url;
        EncryptedPart part;
        SeekableByteChannel channel;
        long traffic;
        Movie(byte[] key, UUID owner, UUID id, long total, int partSize, int segment, URI url, long stored) {
            this.key=key; this.owner=owner; this.id=id; this.total=total; this.partSize=partSize;
            this.segment=segment; this.url=url; this.stored=stored;
        }
        void read(long pos, int count, DataOutputStream out) throws Exception {
            if (pos<0 || count>262144 || pos>total-count) throw new IOException("bad range");
            var buf=ByteBuffer.allocate(count);
            while (buf.hasRemaining()) {
                if (part==null || pos<part.offset || pos>=part.offset+part.length) {
                    close();
                    part=new EncryptedPart(key,owner,id,total,partSize,segment,(int)(pos/partSize)+1);
                    channel=part.openPlainChannel(new BufferedRangeChannel(part.storedOffset,part.storedLength,segment,(offset,bytes)->{
                        traffic+=bytes.length;
                        if (traffic>64L*1024*1024) throw new IOException("video budget");
                        System.arraycopy(fetch(url,stored,offset,bytes.length),0,bytes,0,bytes.length);
                    }));
                }
                channel.position(pos-part.offset);
                int n=channel.read(buf);
                if (n<=0) throw new EOFException();
                pos+=n;
            }
            out.write(buf.array());
            out.flush();
        }
        public void close() throws IOException { if (channel!=null) channel.close(); }
    }

    static void process(String[] a, DataInputStream in, DataOutputStream out) throws Exception {
        UUID owner=UUID.fromString(a[0]), id=UUID.fromString(a[1]), target=UUID.fromString(a[2]);
        long total=Long.parseLong(a[3]);
        int partSize=Integer.parseInt(a[4]), segment=Integer.parseInt(a[5]);
        URI url=URI.create(a[6]);
        if (!"https".equals(url.getScheme()) || !"s3.eu-central-003.backblazeb2.com".equals(url.getHost()) ||
                url.getPort()!=-1 || url.getUserInfo()!=null || total<1) throw new IOException("invalid source");
        byte[] key=Base64.getDecoder().decode(a[7]), dest=Base64.getDecoder().decode(a[8]);
        boolean video=a[9].equals("video");
        try {
            var end=new EncryptedPart(key,owner,id,total,partSize,segment,(int)((total-1)/partSize)+1);
            long stored=end.storedOffset+end.storedLength;
            out.writeBoolean(video);
            out.writeLong(total);
            if (!video) {
                if (total>67108864) throw new IOException("large image");
                var bytes=new ByteArrayOutputStream((int)total);
                var md=MessageDigest.getInstance("SHA-256");
                for (int i=1; i<=end.count; i++) {
                    var p=new EncryptedPart(key,owner,id,total,partSize,segment,i);
                    byte[] encrypted=fetch(url,stored,p.storedOffset,(int)p.storedLength);
                    p.decrypt(new ByteArrayInputStream(encrypted),new DigestOutputStream(bytes,md));
                }
                if (bytes.size()!=total || (!a[9].equals("png") &&
                    !MessageDigest.isEqual(HexFormat.of().parseHex(a[9]),md.digest()))) throw new IOException("digest");
                bytes.writeTo(out);
            }
            out.flush();
            try (var movie=new Movie(key,owner,id,total,partSize,segment,url,stored)) {
                int n;
                while ((n=in.readInt())>0) {
                    if (!video) throw new IOException("unexpected seek");
                    movie.read(in.readLong(),n,out);
                }
                int w=in.readInt(),h=in.readInt();
                if (n>=0 || n < -32768 || w<1 || h<1 || w>512 || h>512) throw new IOException("bad output");
                byte[] webp=new byte[-n];
                in.readFully(webp);
                var encrypted=new ByteArrayOutputStream();
                new EncryptedPart(dest,owner,target,-n,5242880,65536,1).encrypt(new ByteArrayInputStream(webp),encrypted);
                Arrays.fill(webp,(byte)0);
                System.out.println(w+" "+h+" "+(video ? movie.traffic : stored)+" "+Base64.getEncoder().encodeToString(encrypted.toByteArray()));
            }
        } finally { Arrays.fill(key,(byte)0); Arrays.fill(dest,(byte)0); }
    }

    public static void main(String[] args) throws Exception {
        var codec=new ProcessBuilder("python","-I","-B",args[0]).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try (var input=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
             var in=new DataInputStream(codec.getInputStream()); var out=new DataOutputStream(codec.getOutputStream())) {
            for (String line; (line=input.readLine())!=null;) process(line.split(" "),in,out);
        } catch (Exception error) {
            System.err.println("Thumbnail reader: "+error.getClass().getSimpleName());

        } finally { codec.destroyForcibly(); }
    }
}
