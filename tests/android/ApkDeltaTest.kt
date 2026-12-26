package app.cloudspace.storage

import java.io.File

fun main(args:Array<String>) {
    val dir = File(args.single())
    val base = File(dir,"base.bin")
    val patch = File(dir,"patch.bin")
    val target = File(dir,"target.bin").readBytes()
    val output = File(dir,"rebuilt.bin")
    reconstruct(base,patch,output,target.size)
    check(output.readBytes().contentEquals(target))
    val data = patch.readBytes()
    for (invalid in listOf(data.copyOf(data.size-1),data+1.toByte(),ByteArray(8))) {
        val bad = File(dir,"bad.bin")
        bad.writeBytes(invalid)
        check(runCatching { reconstruct(base,bad,output,target.size) }.isFailure)
    }
    println("Publisher to Android delta round trip and malformed patch rejection passed")
}
