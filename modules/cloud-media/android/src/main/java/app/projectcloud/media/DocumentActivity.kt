package app.projectcloud.media

import android.app.Activity
import android.os.Bundle
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.view.*
import android.widget.*
import java.util.concurrent.Executors

class DocumentActivity : Activity() {
  private val worker = Executors.newSingleThreadExecutor()
  private var renderer: PdfRenderer? = null
  private var page = 0
  private var count = 0
  @Volatile private var generation = 0
  private var zoom = 1f
  private var baseHeight = 1
  private lateinit var image: ImageView
  private lateinit var label: TextView
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    image = ImageView(this)
    val scroll = ScrollView(this)
    scroll.addView(image)
    column.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
    val bar = LinearLayout(this)
    label = TextView(this)
    fun button(name: String, click: () -> Unit) {
      bar.addView(Button(this).apply { text = name; setOnClickListener { click() } })
    }
    button("Previous") { if (page > 0) display(page - 1) }
    bar.addView(label)
    button("Next") { if (page + 1 < count) display(page + 1) }
    column.addView(bar)
    setContentView(column)
    val detector = ScaleGestureDetector(this, object: ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScale(d: ScaleGestureDetector): Boolean {
        image.layoutParams = image.layoutParams.apply {
          zoom = (zoom * d.scaleFactor).coerceIn(1f,4f)
          height = (baseHeight * zoom).toInt()
        }
        image.scaleType = ImageView.ScaleType.CENTER_CROP
        return true
      }
    })
    image.setOnTouchListener { _, event -> detector.onTouchEvent(event); event.pointerCount > 1 }
    image.adjustViewBounds = true
    display(state?.getInt("page") ?: 0)
  }
  private fun display(index: Int) {
    page = index
    val request = ++generation
    label.text = "Loading…"
    val edge = resources.displayMetrics.widthPixels.coerceIn(512,2048)
    worker.execute {
      if (request != generation) return@execute
      try {
        val pdf = renderer ?: PdfRenderer(requireNotNull(contentResolver.openFileDescriptor(requireNotNull(intent.data), "r"))).also { renderer = it }
        val total = pdf.pageCount
        val bitmap = pageBitmap(pdf, index, edge)
        runOnUiThread {
          if (request != generation || isFinishing || isDestroyed) bitmap.recycle()
          else {
            image.setImageBitmap(bitmap)
            zoom = 1f
            baseHeight = ((image.parent as ScrollView).width.coerceAtLeast(1).toLong() * bitmap.height / bitmap.width).toInt().coerceAtLeast(1)
            image.layoutParams = image.layoutParams.apply { height = baseHeight }
            image.scaleType = ImageView.ScaleType.FIT_CENTER
            (image.parent as ScrollView).scrollTo(0,0)
            count = total
            label.text = "${index + 1} / $total"
          }
        }
      } catch (e: Exception) {
        runOnUiThread { if (request == generation) label.text = "Unable to render PDF. It may be locked or damaged." }
      }
    }
  }
  override fun onSaveInstanceState(state: Bundle) { state.putInt("page",page); super.onSaveInstanceState(state) }
  override fun onStop() { super.onStop(); if (!isChangingConfigurations) finish() }
  override fun onDestroy() { generation++; worker.execute { renderer?.close() }; worker.shutdown(); super.onDestroy() }
}

