package app.projectcloud.media

import android.app.Activity
import android.app.AlertDialog
import android.graphics.pdf.LoadParams
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.Bundle
import android.text.InputType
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
  private var aspect = 1f
  private lateinit var image: ImageView
  private lateinit var label: TextView
  private lateinit var vertical: ScrollView
  private lateinit var horizontal: HorizontalScrollView
  private lateinit var detector: ScaleGestureDetector

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    image = ImageView(this)
    val canvas = FrameLayout(this).apply {
      addView(image, FrameLayout.LayoutParams(1, 1, Gravity.CENTER))
    }
    horizontal = HorizontalScrollView(this).apply {
      isFillViewport = true
      addView(canvas, ViewGroup.LayoutParams(-2, -1))
    }
    vertical = ScrollView(this).apply {
      isFillViewport = true
      addView(horizontal, ViewGroup.LayoutParams(-1, -2))
    }
    column.addView(vertical, LinearLayout.LayoutParams(-1, 0, 1f))
    val bar = LinearLayout(this).apply { gravity=Gravity.CENTER }
    label = TextView(this).apply { gravity=Gravity.CENTER;setOnClickListener { display(page) } }
    bar.addView(pageButton("Previous", android.R.drawable.ic_media_previous, leading = true) {
      if (page > 0) display(page - 1)
    })
    bar.addView(label,LinearLayout.LayoutParams(0,-2,1f))
    bar.addView(pageButton("Next", android.R.drawable.ic_media_next, leading = false) {
      if (page + 1 < count) display(page + 1)
    })
    column.addView(bar)
    setContentView(column)
    detector = ScaleGestureDetector(this, object: ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScale(d: ScaleGestureDetector): Boolean {
        resize((zoom*d.scaleFactor).coerceIn(1f,4f))
        return true
      }
    })
    vertical.post { display(state?.getInt("page") ?: 0) }
  }

  private fun pageButton(title: String, icon: Int, leading: Boolean, click: () -> Unit) =
    Button(this).apply {
      text = title
      isAllCaps = false
      setButtonIcon(icon, leading)
      setOnClickListener { click() }
    }

  private fun Button.setButtonIcon(icon: Int, leading: Boolean = true) {
      val glyph = requireNotNull(context.getDrawable(icon)).mutate()
      val size = (18 * resources.displayMetrics.density).toInt()
      glyph.setBounds(0, 0, size, size)
      glyph.setTintList(textColors)
      compoundDrawablePadding = (6 * resources.displayMetrics.density).toInt()
      setCompoundDrawablesRelative(if (leading) glyph else null, null, if (leading) null else glyph, null)
  }

  override fun dispatchTouchEvent(event:MotionEvent):Boolean {
    detector.onTouchEvent(event)
    return detector.isInProgress || super.dispatchTouchEvent(event)
  }
  private fun resize(factor:Float) {
    zoom=factor
    val fitWidth = minOf(vertical.width, (vertical.height / aspect).toInt()).coerceAtLeast(1)
    val width = (fitWidth * zoom).toInt()
    image.layoutParams=image.layoutParams.apply {
      this.width=width
      height=(width*aspect).toInt().coerceAtLeast(1)
    }
  }
  private fun open(password:String?):PdfRenderer {
    val fd=requireNotNull(contentResolver.openFileDescriptor(requireNotNull(intent.data),"r"))
    try {
      if(Build.VERSION.SDK_INT>=35 && password!=null)
        return PdfRenderer(fd,LoadParams.Builder().setPassword(password).build())
      return PdfRenderer(fd)
    } catch(e:Exception) {fd.close();throw e}
  }
  private fun passwordPrompt(){
    val field=EditText(this).apply {
      inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
      isSaveEnabled=false
    }
    val dialog=AlertDialog.Builder(this).setTitle("PDF password").setView(field)
      .setPositiveButton("Open"){_,_->display(page,field.text.toString());field.text.clear()}
      .setNegativeButton("Cancel",null).create()
    dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    dialog.show()
    dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setButtonIcon(android.R.drawable.ic_menu_close_clear_cancel)
    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setButtonIcon(android.R.drawable.ic_menu_view)
  }
  private fun display(index:Int,password:String?=null) {
    if(isDestroyed || isFinishing)return
    page=index
    val request=++generation
    label.text="Loading…"
    val edge=(resources.displayMetrics.widthPixels*2).coerceIn(512,2048)
    worker.execute {
      if(request!=generation)return@execute
      try {
        val pdf=renderer ?: open(password).also {renderer=it}
        val total=pdf.pageCount
        val bitmap=pageBitmap(pdf,index,edge)
        runOnUiThread {
          if(request!=generation || isFinishing || isDestroyed) bitmap.recycle()
          else {
            image.setImageBitmap(bitmap)
            aspect=bitmap.height.toFloat()/bitmap.width
            resize(1f)
            vertical.scrollTo(0,0)
            horizontal.scrollTo(0,0)
            count=total
            label.text="${index+1} / $total"
          }
        }
      } catch(e:Exception) {
        runOnUiThread {
          if(request==generation && !isFinishing && !isDestroyed){
            label.text="Unable to open page. Tap to retry."
            if(e is SecurityException && Build.VERSION.SDK_INT>=35)passwordPrompt()
          }
        }
      }
    }
  }
  override fun onSaveInstanceState(state:Bundle){state.putInt("page",page);super.onSaveInstanceState(state)}
  override fun onStop(){super.onStop();if(!isChangingConfigurations)finish()}
  override fun onDestroy(){generation++;worker.execute {renderer?.close()};worker.shutdown();super.onDestroy()}
}
