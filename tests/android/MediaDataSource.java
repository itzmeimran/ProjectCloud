package android.media;

// JVM-only stand-in for the Android framework callback surface.
public abstract class MediaDataSource implements java.io.Closeable {
    public abstract long getSize();
    public abstract int readAt(long position, byte[] buffer, int offset, int size) throws java.io.IOException;
}
