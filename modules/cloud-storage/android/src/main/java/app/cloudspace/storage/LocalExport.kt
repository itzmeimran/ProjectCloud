package app.cloudspace.storage

import android.content.Context
import android.graphics.*
import android.media.*
import android.net.Uri
import java.io.File
import java.nio.ByteBuffer
import java.util.zip.ZipInputStream

internal object LocalExport {
    fun run(c: Context, owner: String, id: String, mode: String, a: Double, b: Double, current: () -> Boolean) {
        val job = Transfers.read(c,id)
        require(job.getString("account")==owner && job.getString("state")=="complete")
        val uri = if(job.getString("direction")=="upload") Uri.parse(job.getString("source"))
            else if(job.has("destination")) Uri.parse(job.getString("path"))
            else Uri.fromFile(File(Transfers.directory(c,id),"content"))
        require(uri.scheme=="file" || uri.scheme=="content")
        val prefix = "ProjectCloud/Export-"+System.currentTimeMillis()
        when(mode) {
            "extract" -> extract(c,uri,prefix,current)
            "trim" -> {
                require(job.getString("kind")=="video" && a>=0 && b>a && b<86400)
                val temp=File.createTempFile("clip",".mp4",c.cacheDir)
                try {
                    trim(c,uri,temp,(a*1e6).toLong(),(b*1e6).toLong(),current)
                    PublicDownloads.publish(c,"$prefix.mp4",current){PublicDownloads.copy(temp,it,current)}
                } finally { temp.delete() }
            }
            else -> {
                require(job.getString("kind")=="image" && a in 0.5..1.5 && b in 0.0..2.0)
                val source=ImageDecoder.createSource(c.contentResolver,uri)
                val image=ImageDecoder.decodeBitmap(source){ decoder,info,_ ->
                    decoder.allocator=ImageDecoder.ALLOCATOR_SOFTWARE
                    decoder.setTargetSampleSize((maxOf(info.size.width,info.size.height)+3071)/3072)
                }
                val w=image.width
                val h=image.height
                val side=minOf(w,h)
                val out=if(mode=="square") Bitmap.createBitmap(side,side,Bitmap.Config.ARGB_8888)
                        else Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
                try {
                    val matrix=ColorMatrix().apply {
                        setSaturation(b.toFloat())
                        postConcat(ColorMatrix().apply { setScale(a.toFloat(),a.toFloat(),a.toFloat(),1f) })
                    }
                    val paint=Paint().apply { colorFilter=ColorMatrixColorFilter(matrix) }
                    Canvas(out).drawBitmap(image,(out.width-w)/2f,(out.height-h)/2f,paint)
                    PublicDownloads.publish(c,"$prefix.jpg",current){check(out.compress(Bitmap.CompressFormat.JPEG,94,it))}
                } finally { image.recycle(); out.recycle() }
            }
        }
    }

    private fun trim(c:Context,uri:Uri,file:File,start:Long,end:Long,current:()->Boolean) {
        val input=MediaExtractor()
        try {
            input.setDataSource(c,uri,null)
            val mux=MediaMuxer(file.path,MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                val tracks=mutableMapOf<Int,Int>()
                var video=-1
                for(i in 0 until input.trackCount) {
                    val format=input.getTrackFormat(i)
                    val mime=format.getString(MediaFormat.KEY_MIME) ?: continue
                    if(mime.startsWith("video/") && video<0) {
                        video=i
                        if(format.containsKey(MediaFormat.KEY_ROTATION)) mux.setOrientationHint(format.getInteger(MediaFormat.KEY_ROTATION))
                    } else if(!mime.startsWith("audio/")) continue
                    tracks[i]=mux.addTrack(format)
                }
                require(video>=0)
                input.selectTrack(video)
                input.seekTo(start,MediaExtractor.SEEK_TO_NEXT_SYNC)
                val base=input.sampleTime
                require(base in start until end){"No video keyframe in this range"}
                tracks.keys.filter{it!=video}.forEach{input.selectTrack(it)}
                mux.start()
                val data=ByteBuffer.allocateDirect(8*1024*1024)
                val info=MediaCodec.BufferInfo()
                var count=0
                while(input.sampleTime>=0 && input.sampleTime<end) {
                    if(count++%60==0) check(current())
                    if(input.sampleTime>=base) {
                        require(input.sampleSize in 1..data.capacity().toLong())
                        data.clear()
                        val size=input.readSampleData(data,0)
                        info.set(0,size,input.sampleTime-base,input.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC)
                        mux.writeSampleData(tracks.getValue(input.sampleTrackIndex),data,info)
                    }
                    if(!input.advance()) break
                }
                mux.stop()
            } finally { mux.release() }
        } finally { input.release() }
    }

    private fun extract(c:Context,uri:Uri,prefix:String,current:()->Boolean) {
        val published=mutableListOf<Uri>()
        try {
            ZipInputStream(requireNotNull(c.contentResolver.openInputStream(uri)).buffered()).use { zip ->
                var remaining=512L*1024*1024
                val buffer=ByteArray(65536)
                val names=mutableSetOf<String>()
                while(true) {
                    val entry=zip.nextEntry ?: break
                    val name=PublicDownloads.safe(entry.name.removeSuffix("/"))
                    require(names.add(name.lowercase()) && names.size<=250 && name.length<=200 && name.count{it=='/'}<=12)
                    if(entry.isDirectory) { require(zip.read()==-1); continue }
                    check(current())
                    val result=PublicDownloads.publish(c,"$prefix/$name",current){out->
                        while(true){
                            val n=zip.read(buffer)
                            if(n<0) break
                            remaining-=n
                            require(remaining>=0){"Archive exceeds 512 MB"}
                            out.write(buffer,0,n)
                        }
                    }
                    published.add(Uri.parse(result))
                }
                require(published.isNotEmpty()){"Empty or unsupported archive"}
            }
        } catch(e:Exception){
            published.forEach{runCatching{c.contentResolver.delete(it,null,null)}}
            throw e
        }
    }
}
