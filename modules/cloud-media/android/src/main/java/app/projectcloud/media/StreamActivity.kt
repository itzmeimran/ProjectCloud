package app.projectcloud.media

import android.app.Activity
import android.media.MediaPlayer
import android.os.Bundle
import android.view.*
import android.widget.*
import java.util.concurrent.Executors

/** Installed only by the authenticated transfer service. Reauthorize the subject and item on open. */
object PrivatePlayback {
  @Volatile var epoch=0L
}

class StreamActivity : Activity(), SurfaceHolder.Callback, MediaController.MediaPlayerControl {
  private var player: MediaPlayer? = null
  private var source: android.media.MediaDataSource? = null
  private val worker = Executors.newSingleThreadExecutor()
  @Volatile private var epoch = 0
  private val timeout = Runnable { failed() }
  private var ready = false
  private var position = 0
  private lateinit var surface: SurfaceView
  private lateinit var status: TextView
  private lateinit var controls: MediaController

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    position = state?.getInt("position") ?: 0
    val frame = FrameLayout(this)
    surface = SurfaceView(this)
    frame.addView(surface)
    status = TextView(this)
    frame.addView(status)
    setContentView(frame)
    controls = MediaController(this)
    controls.setMediaPlayer(this)
    controls.setAnchorView(surface)
    surface.setOnClickListener { if (ready) controls.show() }
    status.setOnClickListener { if (!ready) prepare() }
    surface.holder.addCallback(this)
  }
  private fun prepare() {
    release()
    val ticket = epoch
    status.text = "Buffering…"
    status.postDelayed(timeout, 30000)
    val id = intent.getStringExtra("item") ?: return finish()
    worker.execute {
      val result = runCatching {
        val account=requireNotNull(intent.getStringExtra("account"))
        val sessionEpoch=intent.getLongExtra("epoch",-1)
        val wifiOnly=intent.getBooleanExtra("wifi",true)
        val network=requireNotNull(getSystemService(android.net.ConnectivityManager::class.java))
        StorageGrant.open(this@StreamActivity,account,id) {
          check(ticket==epoch && PrivatePlayback.epoch==sessionEpoch)
          if(wifiOnly) check(network.getNetworkCapabilities(network.activeNetwork)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)==true)
        }
      }
      runOnUiThread {
        if (ticket != epoch || isFinishing) { result.getOrNull()?.close(); return@runOnUiThread }
        try {
          val data = result.getOrThrow()
          source = data
          val media = MediaPlayer()
          player = media
          media.setDataSource(data)
          media.setDisplay(surface.holder)
          media.setOnPreparedListener {
            if (ticket != epoch) return@setOnPreparedListener
            status.removeCallbacks(timeout)
            ready = true
            status.text = ""
            if (position > 0) it.seekTo(position)
            it.start()
            controls.show()
          }
          media.setOnInfoListener { _,what,_ ->
            if (ticket == epoch && ready) when (what) {
              MediaPlayer.MEDIA_INFO_BUFFERING_START -> {
                status.text = "Buffering…"
                status.removeCallbacks(timeout)
                status.postDelayed(timeout, 30000)
              }
              MediaPlayer.MEDIA_INFO_BUFFERING_END -> {
                status.text = ""
                status.removeCallbacks(timeout)
              }
            }
            false
          }
          media.setOnErrorListener { _,_,_ -> if (ticket == epoch) failed(); true }
          media.prepareAsync()
        } catch (e: Exception) { failed() }
      }
    }
  }
  private fun failed() { release(); status.text = "Playback unavailable. Tap to retry or download the original." }
  private fun release() {
    epoch++
    status.removeCallbacks(timeout)
    if (ready) position = runCatching { player?.currentPosition ?: position }.getOrDefault(position)
    ready = false
    controls.hide()
    val oldPlayer = player
    val oldSource = source
    player = null
    source = null
    // A stalled range may still own the source lock. Keep teardown off the UI thread.
    if (oldPlayer != null || oldSource != null) worker.execute {
      try { oldPlayer?.release() } finally { oldSource?.close() }
    }
  }
  override fun surfaceCreated(holder: SurfaceHolder) = prepare()
  override fun surfaceChanged(holder: SurfaceHolder,format:Int,width:Int,height:Int) {}
  override fun surfaceDestroyed(holder: SurfaceHolder) = release()
  override fun onStop() { super.onStop(); if (!isChangingConfigurations) finish() }
  override fun onSaveInstanceState(state: Bundle) { state.putInt("position",getCurrentPosition()); super.onSaveInstanceState(state) }
  override fun onDestroy() { release(); worker.shutdown(); super.onDestroy() }
  override fun start() { if (ready) player?.start() }
  override fun pause() { if (ready) player?.pause() }
  override fun isPlaying() = ready && player?.isPlaying == true
  override fun getCurrentPosition() = if (ready) player?.currentPosition ?: position else position
  override fun getDuration() = if (ready) player?.duration ?: 0 else 0
  override fun seekTo(ms:Int) { if (ready) player?.seekTo(ms) }
  override fun canPause() = true
  override fun canSeekForward() = true
  override fun canSeekBackward() = true
  override fun getBufferPercentage() = 0
  override fun getAudioSessionId() = player?.audioSessionId ?: 0
}
