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
  private android.widget.TextView find(android.view.View view, String text) {
    if (view instanceof android.widget.TextView &&
        text.contentEquals(((android.widget.TextView)view).getText()))
      return (android.widget.TextView)view;
    if (view instanceof android.view.ViewGroup) {
      android.view.ViewGroup group = (android.view.ViewGroup)view;
      for (int i=0; i<group.getChildCount(); i++) {
        android.widget.TextView match = find(group.getChildAt(i), text);
        if (match != null) return match;
      }
    }
    return null;
  }

  private void awaitPage(android.app.Activity activity, String page) {
    long deadline = SystemClock.elapsedRealtime()+30000;
    boolean[] found = {false};
    do {
      runOnMainSync(() -> found[0] = find(activity.getWindow().getDecorView(), page) != null);
      if (found[0]) return;
      SystemClock.sleep(100);
    } while (SystemClock.elapsedRealtime() < deadline);
    throw new AssertionError("Page did not load: "+page);
  }

  private void checkDocument() throws Exception {
    android.content.Context context = getTargetContext();
    for (String suffix : new String[]{".privateMedia", ".openDocument"}) {
      android.content.pm.ProviderInfo info = context.getPackageManager()
          .resolveContentProvider(context.getPackageName()+suffix, 0);
      if (info == null || info.exported || info.grantUriPermissions != suffix.equals(".openDocument"))
        throw new AssertionError("Provider permissions: "+suffix);
    }
    File file = File.createTempFile("document", ".pdf", context.getCacheDir());
    android.graphics.pdf.PdfDocument doc = new android.graphics.pdf.PdfDocument();
    try (
         FileOutputStream out = new FileOutputStream(file)) {
      for (int i=1; i<=2; i++) {
        android.graphics.pdf.PdfDocument.Page page = doc.startPage(
            new android.graphics.pdf.PdfDocument.PageInfo.Builder(300,400,i).create());
        page.getCanvas().drawColor(i==1 ? 0xff336699 : 0xff884422);
        doc.finishPage(page);
      }
      doc.writeTo(out);
    } finally { doc.close(); }
    android.content.Intent intent = new android.content.Intent()
        .setClassName(context, "app.projectcloud.media.DocumentActivity")
        .setData(android.net.Uri.fromFile(file))
        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
    android.app.Activity activity = startActivitySync(intent);
    try {
      awaitPage(activity, "1 / 2");
      boolean[] secure = {false};
      runOnMainSync(() -> {
        secure[0] = (activity.getWindow().getAttributes().flags &
            android.view.WindowManager.LayoutParams.FLAG_SECURE) != 0;
        find(activity.getWindow().getDecorView(), "Next").performClick();
      });
      if (!secure[0]) throw new AssertionError("Unsecured PDF");
      awaitPage(activity, "2 / 2");
    } finally {
      runOnMainSync(activity::finish);
      file.delete();
    }
  }

  public void onStart() {
    Bundle result = new Bundle();
    try {
      for (String name : new String[]{"studio-tone.mp3", "motion-study.mp4"}) {
        File file = File.createTempFile("media", ".sample", getTargetContext().getCacheDir());
        try (InputStream in = getContext().getAssets().open(name);
             OutputStream out = new FileOutputStream(file)) {
          byte[] buffer = new byte[32768];
          int n;
          while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
        }
        MediaPlayer player = new MediaPlayer();
        android.media.ImageReader frames = null;
        try {
          if (name.endsWith(".mp4")) {
            frames = android.media.ImageReader.newInstance(640, 360, android.graphics.ImageFormat.PRIVATE, 3);
            frames.setOnImageAvailableListener(reader -> {
              android.media.Image image = reader.acquireLatestImage();
              if (image != null) image.close();
            }, new android.os.Handler(android.os.Looper.getMainLooper()));
            player.setSurface(frames.getSurface());
          }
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
        } finally { player.release(); if (frames != null) frames.close(); file.delete(); }
      }
      File corrupt = File.createTempFile("invalid", ".mp4", getTargetContext().getCacheDir());
      try (FileOutputStream output = new FileOutputStream(corrupt)) {
        output.write(new byte[4096]);
      }
      MediaPlayer invalid = new MediaPlayer();
      try {
        invalid.setDataSource(corrupt.getPath());
        invalid.prepare();
        throw new AssertionError("invalid media accepted");
      } catch (IOException expected) { result.putString("invalid","PASS"); }
      finally { invalid.release(); corrupt.delete(); }
      checkDocument();
      result.putString("privatePDF","PASS");
      result.putLong("endPssKiB", android.os.Debug.getPss());
      finish(-1,result);
    } catch (Throwable failure) {
      result.putString("error",failure.toString());
      finish(0,result);
    }
  }
}
