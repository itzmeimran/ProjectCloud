package app.cloudspace.storage

import java.io.*

// PCD1 uses bounded literal runs and absolute copies from the installed APK.
internal fun reconstruct(base: File, patch: File, output: File, size: Int) {
    RandomAccessFile(base, "r").use { source ->
        DataInputStream(patch.inputStream().buffered()).use { input ->
            check(input.readInt() == 0x50434431)
            val buffer = ByteArray(65536)
            var remaining = size
            output.outputStream().buffered().use { out ->
                while (remaining > 0) {
                    val n = input.readInt()
                    require(n != 0 && n in -65536..65536)
                    val count = kotlin.math.abs(n)
                    require(count <= remaining)
                    if (n > 0) {
                        source.seek(input.readInt().toLong())
                        source.readFully(buffer, 0, count)
                    } else input.readFully(buffer, 0, count)
                    out.write(buffer, 0, count)
                    remaining -= count
                }
                check(input.read() == -1)
            }
        }
    }
}
