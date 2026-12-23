package app.cloudspace.storage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File

internal object PhotoAnalysis {
    fun inspect(c: Context,id: String,owner: String): Map<String,Any> {
        val job=Transfers.read(c,id)
        require(job.getString("account")==owner && job.getString("state")=="complete" && job.getString("kind")=="image")
        val uri=if(job.getString("direction")=="upload") Uri.parse(job.getString("source"))
            else if(job.has("destination")) Uri.parse(job.getString("path"))
            else Uri.fromFile(File(Transfers.directory(c,id),"content"))
        require(uri.scheme=="file" || uri.scheme=="content")
        val opts=BitmapFactory.Options().apply { inJustDecodeBounds=true }
        fun decode()=requireNotNull(c.contentResolver.openInputStream(uri)).use { BitmapFactory.decodeStream(it,null,opts) }
        decode()
        val w=opts.outWidth
        val h=opts.outHeight
        require(w>0 && h>0)
        opts.inJustDecodeBounds=false
        while(maxOf(w,h)/opts.inSampleSize.coerceAtLeast(1)>512) opts.inSampleSize=opts.inSampleSize.coerceAtLeast(1)*2
        val image=requireNotNull(decode())
        fun gray(b:Bitmap,x:Int,y:Int):Int{
            val p=b.getPixel(x,y)
            return ((p shr 16 and 255)*30+(p shr 8 and 255)*59+(p and 255)*11)/100
        }
        try {
            val b=Bitmap.createScaledBitmap(image,9,8,true)
            val hash=buildString { for(y in 0..7)for(x in 0..7)append(if(gray(b,x,y)>gray(b,x+1,y)) '1' else '0') }
            if(b!==image)b.recycle()
            val pixels=IntArray(image.width*image.height)
            for(y in 0 until image.height)for(x in 0 until image.width)pixels[y*image.width+x]=gray(image,x,y)
            val stride=image.width
            var sum=0.0
            var count=0
            for(y in 1 until image.height-1)for(x in 1 until stride-1){
                val i=y*stride+x
                val d=4*pixels[i]-pixels[i+1]-pixels[i-1]-pixels[i-stride]-pixels[i+stride]
                sum+=d*d
                count++
            }
            return mapOf("hash" to hash,"aspect" to w.toDouble()/h,"sharpness" to sum/count.coerceAtLeast(1))
        } finally { image.recycle() }
    }
}
