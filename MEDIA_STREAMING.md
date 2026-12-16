# Encrypted media reads

The player opens an immutable item through StorageGrant using Transfers.session and the cloud-storage read operation. The signed URL is scoped to the existing private B2 object and version. The storage function limits its lifetime to at most 180 seconds and considers the share expiry. When the transfer service has no registered session, playback uses the existing unlocked Supabase account and its expiring access token in memory. Auth refresh updates the active binding. Lock and sign-out discard it.

SeekableStorageSource maps the absolute plaintext position to a one-based multipart index and relative offset. EncryptedPart supplies that part's actual ciphertext bounds and the same Tink AAD used for upload. Its openPlainChannel delegates authenticated segment selection to Tink. Each channel is confined to a single part. Only verified output is copied to the player's buffer. The same reader handles the default 32 MiB part and shorter tails.

The HTTPS channel restricts the B2 host and bucket prefix, disables redirects and caching, requests identity encoding and requires a matching 206 Content-Range and exact byte count. Socket and incomplete-body failures get up to three attempts. A 401 or 403 can request a renewed grant. Supabase handles metadata and authorization. Media bytes travel from B2 to Android. The reader checks session state and the Wi-Fi preference during access. Session changes invalidate the playback epoch. Previously buffered bytes can remain playable until drained.

Android MediaPlayer handles remote media through a private activity. Local originals use Expo Video with session controls. The container and hardware decoder determine seek and codec support. An end-indexed MP4 can require extra reads. If streaming fails, download through the normal queue and reopen the verified private original. The original container is preserved.

The separately tested whole-part adapter supports small authenticated parts for isolated tests. The native streaming activity uses the seekable reader. Full cloud playback, network adaptation, background playback of remote audio and provider renewal require staging verification.
