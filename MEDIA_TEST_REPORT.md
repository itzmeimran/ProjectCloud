# CloudSpace media test report

## Android compatibility

The Expo SDK 54 project targets Android 36 with minimum API 24. The thumbnail path for images, video and artwork uses API 28 or later. Earlier releases use file icons. The local PDF renderer requires a seekable file descriptor. API 35+ supports a password prompt. Earlier versions require an external viewer for encrypted PDFs. A custom native build is required. Expo Go cannot load the local modules.

TypeScript passed and the merged Android media library assembled against cloud-storage. The latest media library passed :cloud-media:assembleDebug. Before the latest provider changes, Gradle assembled the complete x86_64 development APK in 29 min 34 s. This emulator build requires Metro. The updated x86_64 debug build completed in 2 min 32 s on the incremental retry and installed on the disposable API 34 emulator. Interactive Expo UI verification remains pending.

## Executed checks

| Environment | Evidence |
| --- | --- |
| TypeScript / Node | Eight focused tests passed across the media and session suites, including the admin guard, account isolation and logout. They cover reservation release, retry, deduplication, concurrency, subscriber lifetime and cancelled pagination. |
| PGlite | tests/media-schema.cjs passed with an isolated owner/item fixture. It checked migration syntax, invalid ownership, duplicate prevention, authenticated-role denial and cleanup on cascade. Install @electric-sql/pglite in the test environment. |
| JVM with Tink 1.20.0 | tests/android/run-storage-roundtrip.ps1 compiled the storage team's EncryptedPart. Tests passed for encrypting and decrypting synthetic derivative bytes, preserving input, physical size, a partial seek inside a final part, tamper rejection and session closure. The transport was in memory. |
| Android 14 emulator, x86_64 | tests/android/run-media-smoke.ps1 used app_process and Android framework codecs. A 4000 × 3000 transparent PNG produced a 256 × 192 bitmap. Corrupt input failed, a small input retained its size, cache namespaces stayed separate and LRU eviction worked. The PDF check rendered page 250 of 250 at 384 × 512. |
| Local video | The emulator read metadata and extracted a frame from a sparse 10 GiB MP4 made from the repository sample and an extended free box. This exercises 64-bit file offsets with a short video payload. |
| Mock range transport | The initial Android reader passed high-offset reads, an expired grant, repeated chunk access, revoked access and rejection before copying. The merged SeekableStorageSource also passed JVM tests using actual Tink ciphertext, a MediaDataSource test stub and simulated HTTPS. It sought across two parts, renewed a 403, retried a 503, rejected invalid ranges, refused revoked reads and withheld tampered data. Its end-to-end provider playback remains unverified. |
| Deno | The Edge Function and worker passed type checks. tests/media-service.test.mts passed with simulated SQL and B2, covering authorization, budget enforcement, recovery after a lost response and versioned reads. |
| Expanded Android emulator run | JPEG orientation 6, WebP decode, animated GIF detection and still extraction, MP3 duration and interrupted cache recovery passed. Android advertised HEIC decoder support. No HEIC file was decoded. |

## Additional checks, 16 December 2026

The deployed function matched all six expected files and kept JWT verification enabled. The signed worker reported 0 of 104857600 bytes reserved or stored at activation. The database showed five signed requests in a five-minute sample. Both Deno tests passed, including project scoping, invalid overrides, explicit shutdown and simulated completion recovery.

The synthetic gallery pager test walked 100,000 records in 2,084 pages of at most 48 entries in about 264 ms in Node. This measures cursor handling and request coalescing only. It excludes network calls, image decoding, React rendering and scrolling.

## Installed app instrumentation

Run tests/android/run-playback.ps1 -Serial <emulator-serial> against the installed debug APK with Android SDK 36 and its matching debug keystore. The test uses bundled synthetic samples and muted Android MediaPlayer playback under the application UID. A video output surface drains decoded frames. The test waits for actual progress before pause and after seek and resume.

On API 34 x86_64, the 5000 ms MP4 sought to 2500 ms and the 6034 ms MP3 sought to 3017 ms. Both resumed and the player rejected a corrupt MP4. The probe checked both private providers, launched DocumentActivity with a generated two-page PDF, verified FLAG_SECURE, pressed Next and observed page 2. All four checks passed. End-of-run process PSS was 147088 KiB. The installed package also registered ExpoVideoPlaybackService and held the foreground media permission. These checks do not establish Expo UI, background notification or network playback behavior.

## Performance and memory

The Android smoke process reported 49,726 ms for all test operations combined, including creating and encoding the fixtures. Its final proportional set size was 71,163 KiB. This is a single final sample. Peak player memory and sustained throughput require separate measurement. The merged Tink reader caps individual HTTP payloads at 1 MiB and stages at most 64 KiB per player read. Tink and Android maintain additional buffers. Bitmap memory for a 2048 × 2048 ARGB page is 16 MiB before decoder overhead.

## Outstanding coverage

Physical devices, release builds, live grants and storage, cross-account switching in the app, real long-duration video, battery and network measurements, gesture interaction, background playback, notifications, headset unplug, unsupported codecs, password entry, external opening, HEIC/RAW decoding and large-gallery scrolling remain unverified. The signed worker check used the live production endpoint. Encrypted media data-path tests used local fixtures and simulated transport. No live B2 test objects were uploaded.
