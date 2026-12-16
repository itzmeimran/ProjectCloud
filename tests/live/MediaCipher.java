import app.cloudspace.storage.EncryptedPart;
import java.io.*;
import java.util.*;
import java.nio.file.*;
import java.net.*;

// Only ephemeral keys and a pinned signed URL arrive over stdin. No key or URL in arguments.
public final class MediaCipher {
  public static void main(String[] args) {
    try { run(args); } catch (Exception e) {
      System.err.println("Media verification failed: "+e.getClass().getSimpleName());
      System.exit(1);
    }
  }
  static void run(String[] args) throws Exception {
    byte[] key=System.in.readNBytes(32);
    byte[] plain=Files.readAllBytes(Path.of(args[3]));
    EncryptedPart p=new EncryptedPart(key,UUID.fromString(args[1]),UUID.fromString(args[2]),
        plain.length,5242880,65536,1);

    if(args[0].equals("encrypt")) {
      p.encrypt(new ByteArrayInputStream(plain),System.out);
    } else if(args[0].equals("verify")) {
      ByteArrayOutputStream out=new ByteArrayOutputStream();
      p.decrypt(System.in,out);
      if(!Arrays.equals(plain,out.toByteArray())) throw new IOException();
    } else if(args[0].equals("seek")) {
      URL url=URI.create(new String(System.in.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8)).toURL();
      if(!url.getProtocol().equals("https") || !url.getHost().equals("s3.eu-central-003.backblazeb2.com")
          || (!url.getPath().startsWith("/project-cloud/uploads/") && !url.getPath().equals("/project-cloud/users/"+args[1]+"/objects/"+args[2])) || url.getUserInfo()!=null || url.getPort()!=-1)
        throw new IOException();
      // Exercise the actual Android reader via its JVM MediaDataSource stub.
      try(var reader=new app.projectcloud.media.SeekableStorageSource(UUID.fromString(args[1]),
          UUID.fromString(args[2]),plain.length,5242880,65536,
          key,()->kotlin.Unit.INSTANCE,renew->url)) {
        for(int position:new int[]{0,plain.length-101,65510,plain.length/2}) {
          byte[] buffer=new byte[100];
          int n=reader.readAt(position,buffer,0,buffer.length);
          if(n!=100 || !Arrays.equals(buffer,Arrays.copyOfRange(plain,position,position+n))) throw new IOException();
        }
      }
    } else throw new IOException();
    Arrays.fill(key,(byte)0);
  }
}
