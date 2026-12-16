# CloudSpace media test report

## Android compatibility

The Expo SDK 54 project targets Android 36 with minimum API 24. The thumbnail path for images, video and artwork uses API 28 or later. Earlier releases use file icons. The local PDF renderer requires a seekable file descriptor. Password-protected or malformed documents show an error. A custom native build is required. Expo Go cannot load the local modules.

TypeScript passed and the merged Android media library assembled against cloud-storage. Gradle assembled the complete x86_64 development APK in 29 min 34 s. This emulator build requires Metro. Installation and interactive UI verification of this APK remain pending.

## Executed checks

| Environment | Evidence |
| --- | --- |
| TypeScript / Node | Five focused tests passed across tests/media.test.ts and tests/media-pool.test.ts. They cover reservation release, retry, deduplication, concurrency, subscriber lifetime and cancelled pagination. |
| PGlite | tests/media-schema.cjs passed with an isolated owner/item fixture. It checked migration syntax, invalid ownership, duplicate prevention, authenticated-role denial and cleanup on cascade. Install @electric-sql/pglite in the test environment. |
| JVM with Tink 1.20.0 | tests/android/run-storage-roundtrip.ps1 compiled the storage team's EncryptedPart. Tests passed for encrypting and decrypting synthetic derivative bytes, preserving input, physical size, a partial seek inside a final part, tamper rejection and session closure. The transport was in memory. |
| Android 14 emulator, x86_64 | tests/android/run-media-smoke.ps1 used app_process and Android framework codecs. A 4000 × 3000 transparent PNG produced a 256 × 192 bitmap. Corrupt input failed, a small input retained its size, cache namespaces stayed separate and LRU eviction worked. The PDF check rendered page 250 of 250 at 384 × 512. |
| Local video | The emulator read metadata and extracted a frame from a sparse 10 GiB MP4 made from the repository sample and an extended free box. This exercises 64-bit file offsets with a short video payload. |
| Mock range transport | The initial Android reader passed high-offset reads, an expired grant, repeated chunk access, revoked access and rejection before copying. The merged SeekableStorageSource also passed JVM tests using actual Tink ciphertext, a MediaDataSource test stub and simulated HTTPS. It sought across two parts, renewed a 403, retried a 503, rejected invalid ranges, refused revoked reads and withheld tampered data. Its end-to-end provider playback remains unverified. |

## Performance and memory

The Android smoke process reported 12,862 ms for all test operations combined, including creating and encoding the fixtures. Its final proportional set size was 63,384 KiB. This is a single final sample. Peak player memory and sustained throughput require separate measurement. The merged Tink reader caps individual HTTP payloads at 1 MiB and stages at most 64 KiB per player read. Tink and Android maintain additional buffers. Bitmap memory for a 2048 × 2048 ARGB page is 16 MiB before decoder overhead.

## Outstanding coverage

Physical devices, release builds, live grants and storage, cross-account switching in the app, real long-duration video, battery and network measurements, gesture interaction, background playback, notifications, headset unplug, codec variants, EXIF, animated GIF, HEIC/RAW and large-gallery scrolling remain unverified. All provider tests used local fixtures or mock responses. No production data or bucket writes were needed.
