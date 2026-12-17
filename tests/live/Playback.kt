package app.cloudspace.playtest

import android.app.Activity
import android.app.Application
import android.media.MediaPlayer
import android.net.TrafficStats
import android.os.*
import android.util.Base64
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.WindowManager
import app.projectcloud.media.SeekableStorageSource
import java.io.File
import java.net.URL
import java.util.UUID
import org.json.JSONObject

class Fixture : Application()

// Emulator only. Consume one private, short-lived read grant for the bundled MP4.
class Playback : Activity(), SurfaceHolder.Callback {
    private val player = MediaPlayer()
    private var source: SeekableStorageSource? = null
    private var finished = false
    private var buffering = 0
    private var seeking = false
    private var start = 0L
    private var seek = 0L
    private var rx = 0L
    private val metrics = JSONObject()
    private val handler = Handler(Looper.getMainLooper())
    private fun received() = TrafficStats.getUidRxBytes(android.os.Process.myUid())
    private fun now() = SystemClock.elapsedRealtime()
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(SurfaceView(this).apply { holder.addCallback(this@Playback) })
    }
    override fun surfaceCreated(holder: SurfaceHolder) {
        if (finished || source != null) return
        try {
            val grant = File(filesDir,"grant")
            val data = try { JSONObject(grant.readText()) } finally { grant.delete() }
            val key = Base64.decode(data.getString("dek"),Base64.DEFAULT)
            val url = URL(data.getString("url"))
            source = try {
                SeekableStorageSource(UUID.fromString(data.getString("owner")),UUID.fromString(data.getString("version")),
                    data.getLong("total"),data.getInt("partSize"),data.getInt("segment"),key,{}) { url }
            } finally { key.fill(0) }
            player.setDisplay(holder)
            player.setVolume(0f,0f)
            player.setOnErrorListener { _,_,_ -> end("ERROR"); true }
            player.setOnPreparedListener { it.start() }
            player.setOnInfoListener { p,info,_ ->
                if (info == MediaPlayer.MEDIA_INFO_BUFFERING_START) buffering++
                if (info == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START && !seeking) {
                    metrics.put("firstFrameMs",now()-start).put("startupRx",received()-rx)
                    seeking = true
                    seek = now()
                    p.seekTo(p.duration.toLong()*2/3,MediaPlayer.SEEK_CLOSEST)
                }
                true
            }
            player.setOnSeekCompleteListener { p ->
                metrics.put("seekCallbackMs",now()-seek).put("positionMs",p.currentPosition).put("durationMs",p.duration)
            }
            player.setOnCompletionListener { end(if(metrics.has("seekCallbackMs")) "PASS" else "NO_SEEK") }
            rx = received()
            check(rx >= 0)
            start = now()
            handler.postDelayed({ end("TIMEOUT") },90000)
            player.setDataSource(requireNotNull(source))
            player.prepareAsync()
        } catch (_: Exception) { end("SETUP_FAILED") }
    }
    private fun end(status: String) {
        if (finished) return
        finished = true
        handler.removeCallbacksAndMessages(null)
        metrics.put("status",status).put("elapsedMs",now()-start).put("bufferEvents",buffering)
            .put("rx",received()-rx).put("samplePssKiB",Debug.getPss())
        player.release()
        source?.close()
        File(filesDir,"result").writeText(metrics.toString())
        finish()
    }
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}
    override fun surfaceDestroyed(holder: SurfaceHolder) { end("SURFACE_LOST") }
}
