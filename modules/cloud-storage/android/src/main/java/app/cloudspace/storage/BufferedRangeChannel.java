package app.cloudspace.storage;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.ClosedChannelException;
import java.nio.channels.NonWritableChannelException;
import java.nio.channels.SeekableByteChannel;

/** One bounded ciphertext window per open part. Tink still authenticates every segment. */
public final class BufferedRangeChannel implements SeekableByteChannel {
    public interface Fetch {
        void read(long start, byte[] bytes) throws IOException;
    }

    private final long base, length;
    private final int segment;
    private final Fetch fetch;
    private long position, start = -1;
    private byte[] window = new byte[0];
    private int ahead;
    private boolean open = true;

    public BufferedRangeChannel(long base, long length, int segment, Fetch fetch) {
        this.base = base;
        this.length = length;
        this.segment = segment;
        this.fetch = fetch;
        ahead = segment;
    }

    @Override public int read(ByteBuffer dst) throws IOException {
        if (!open) throw new ClosedChannelException();
        if (!dst.hasRemaining()) return 0;
        if (position >= length) return -1;
        if (position < start || position >= start + window.length) {
            // A header read should also cover the first segment. On a seek, discard
            // speculative read-ahead so a tail index never waits for a large request.
            long aligned = position - position % segment;
            int wanted = aligned == start + window.length ? ahead : segment;
            byte[] next = new byte[(int)Math.min(length - aligned, wanted)];
            long before = System.nanoTime();
            fetch.read(base + aligned, next);
            ahead = nextWindow(segment, next.length, System.nanoTime() - before, base + aligned + next.length);
            window = next;
            start = aligned;
        }
        int offset = (int)(position - start);
        int count = Math.min(dst.remaining(), window.length - offset);
        dst.put(window, offset, count);
        position += count;
        return count;
    }

    // Aim for about one second per request, with bounded growth on fast links.
    public static int nextWindow(int segment, int bytes, long nanos, long nextOffset) {
        long rate = bytes * 1_000_000_000L / Math.max(nanos, 1L);
        // A slow first request followed by a fast one can otherwise cause a 2 MiB
        // fetch before the player has consumed even the first MiB of the file.
        long mib = 1024L * 1024;
        long limit = Math.min(4L * bytes, nextOffset <= mib ? mib : 2 * mib);
        return (int)Math.max(segment, Math.min(rate, limit) / segment * segment);
    }

    @Override public long position() { return position; }
    @Override public SeekableByteChannel position(long value) {
        if (value < 0) throw new IllegalArgumentException();
        if (value != position) ahead = segment;
        position = value;
        return this;
    }
    @Override public long size() { return length; }
    @Override public boolean isOpen() { return open; }
    @Override public void close() { open = false; window = new byte[0]; }
    @Override public int write(ByteBuffer src) { throw new NonWritableChannelException(); }
    @Override public SeekableByteChannel truncate(long size) { throw new NonWritableChannelException(); }
}
