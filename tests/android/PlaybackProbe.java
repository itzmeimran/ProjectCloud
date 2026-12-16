package app.cloudspace.probe;

import android.app.Instrumentation;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.os.SystemClock;
import java.io.*;
import java.util.concurrent.*;

// Runs under the debug app UID and never opens a network connection.
public final class PlaybackProbe extends Instrumentation {
  public void onCreate(Bundle args) { super.onCreate(args); start(); }
  private static void awaitProgress(MediaPlayer player, int from) {
    long deadline = SystemClock.elapsedRealtime() + 30000;
    while (player.getCurrentPosition() <= from && SystemClock.elapsedRealtime() < deadline)
      SystemClock.sleep(50);
    if (player.getCurrentPosition() <= from) throw new AssertionError("playback stalled at " + from);
  }
  public void onStart() {
    Bundle result = new Bundle();
    try {
      for (String name : new String[]{"motion-study.mp4", "studio-tone.mp3"}) {
        File file = File.createTempFile("media", ".sample", getTargetContext().getCacheDir());
        try (InputStream in = getContext().getAssets().open(name);
             OutputStream out = new FileOutputStream(file)) {
          byte[] buffer = new byte[32768];
          int n;
          while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
        }
        MediaPlayer player = new MediaPlayer();
        try {
          player.setVolume(0,0);
          player.setDataSource(file.getPath());
          player.prepare();
          int duration = player.getDuration();
          if (duration < 500) throw new AssertionError("bad duration");
          player.start();
          awaitProgress(player,0);
          player.pause();
          if (player.isPlaying() || player.getCurrentPosition() <= 0) throw new AssertionError("pause");
          CountDownLatch seek = new CountDownLatch(1);
          player.setOnSeekCompleteListener(p -> seek.countDown());
          player.seekTo(duration/2, MediaPlayer.SEEK_CLOSEST);
          if (!seek.await(30,TimeUnit.SECONDS)) throw new AssertionError("seek timeout");
          int position = player.getCurrentPosition();
          if (Math.abs(position-duration/2)>400) throw new AssertionError("seek position");
          player.start();
          awaitProgress(player,position);
          result.putString(name,"PASS duration_ms="+duration+" seek_ms="+position);
        } finally { player.release(); file.delete(); }
      }
      MediaPlayer invalid = new MediaPlayer();
      try {
        invalid.setDataSource("/dev/null");
        invalid.prepare();
        throw new AssertionError("invalid media accepted");
      } catch (IOException expected) { result.putString("invalid","PASS"); }
      finally { invalid.release(); }
      finish(-1,result);
    } catch (Throwable failure) {
      result.putString("error",failure.toString());
      finish(0,result);
    }
  }
}
