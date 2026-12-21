package app.cloudspace.storage

import java.net.URL
import java.util.UUID

/** Check the account and operation before opening a signed provider URL. */
object BucketUrl {
    fun requireFile(url: URL, owner: UUID, file: UUID, writing: Boolean = false) {
        val path = bucketKey(url)
        val legacyUpload = Regex("uploads/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        if (legacyUpload.matches(path) || path == "users/$owner/objects/$file" ||
            path == "users/$owner/files/$file.enc" || path == "$owner/.projectcloud/uploads/$file") return
        val names = path.split('/')
        require(!writing && names.size >= 2 && names.first() == owner.toString() && names[1] != ".projectcloud")
    }

    fun requireThumbnail(url: URL, owner: UUID, derivative: UUID) {
        val path = bucketKey(url)
        require(path == "$owner/.projectcloud/thumbnails/$derivative.enc" ||
            path == "users/$owner/thumbnails/$derivative.enc")
    }

    fun requireStagedPart(url: URL, owner: UUID, upload: UUID, part: Int) {
        require(part in 1..10000 && bucketKey(url) == "$owner/.projectcloud/parts/$upload/$part.enc")
    }

    private fun bucketKey(url: URL): String {
        require(url.protocol == "https" && url.host == "s3.eu-central-003.backblazeb2.com" &&
            url.port == -1 && url.userInfo == null && url.ref == null)
        val uri = url.toURI()
        require(!uri.rawPath.contains("%2f", ignoreCase = true))
        val path = uri.path
        require(path.startsWith("/project-cloud/"))
        val key = path.removePrefix("/project-cloud/")
        require(key.toByteArray(Charsets.UTF_8).size <= 1024)
        require(key.split('/').all { it.isNotEmpty() && it != "." && it != ".." } &&
            key.none { it == '\\' || it.code < 32 || it.code == 127 })
        return key
    }
}
