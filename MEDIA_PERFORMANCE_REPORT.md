# Media performance measurements

| Fixture | Result | Measurement boundary |
|---|---|---|
| Android media smoke | 6,916 ms total, process PSS 66,732 KiB at sampling | Synthetic decode, cache and range fixtures and rendering page 250 at 384 × 512. PSS is a sample, not a peak. |
| 10 GiB + 1 byte streaming integrity | 150.05 s, about 68.2 MiB/s combined | Two JVM processes with 96 MiB heap limits, connected by a pipe. Includes encryption and verification. No network or staged 10 GiB disk file. |
| Local wakeup | 1 ms signal-to-claim | Deno loopback fixture, no hosted queue traffic. |

The synthetic catalog test creates one page at a time from 100,000 items. The sparse video fixture exercises large offsets. Neither measures scrolling across unique remote photos or streaming a long cloud video. Remote startup bytes, seek latency, buffering frequency, physical-device battery usage, temp-disk peak and sustained gallery frame times remain unmeasured. Record cold and warm starts against the same authorized corpus, including failures and network type.

## Live Android playback

On 17 December, tests/live/Playback.kt used Android MediaPlayer and the production SeekableStorageSource against the 805,671-byte encrypted MP4 on B2. One emulator run on API 34 with a separate upload active produced these results.

| Measurement | Value |
|---|---:|
| Data source setup to first rendered frame | 4,566 ms |
| UID bytes received by first frame | 630,101 |
| Request to seek-complete callback | 2,824 ms |
| Position after seek / duration | 3,336 / 5,000 ms |
| Buffering-start notifications | 0 |
| Total UID bytes received | 1,482,265 |
| Elapsed through completion | 8,984 ms |
| End sample PSS | 49,409 KiB |

Startup excludes initial grant issuance. TrafficStats includes transport overhead. The source started before the whole file arrived. Total inbound traffic was about 1.84 times plaintext size, indicating a need to profile repeated ranges. The seek callback does not measure frame presentation. No peak or disk measurement was taken. A five-second clip cannot establish sustained playback or a percentile.
