# ProjectCloud everyday enhancements

## Results and scope

All seven groups were audited. The original 36 entries cover 35 retained features and one withdrawn dashboard customization request. Implementation status is in [CLAUDE.md](../CLAUDE.md). Continue watching appears in two groups and uses one playback checkpoint and carousel.

Local checks passed for TypeScript, changed-file ESLint, 62 focused tests, Metro Android bundling and Android cloud-storage Kotlin compilation. The JVM queue smoke test covered 10,000 jobs, schedule boundaries, manual admission and account-specific pacing. No physical device or live database test was run. No APK was generated or migration applied.

Use a current Android build for native features. Use test files and a test account with a few folders, a mix of photos and videos, two identical uploads with different names, and a photo with readable GPS tags. Do not permanently delete files to check the estimates.

## 1. Gallery and media

**Audit** — Compact grid pinch, video checkpoints, fullscreen hints and selection marks existed. The changes extend pinch to Tiles and add hold previews, comparison, a gallery hint and resume discovery.

- [ ] In Photos, pinch on Compact thumbnails and Tiles between two and five columns. Waterfall keeps its masonry layout. Normal one-finger scrolling and the date handle should still work.
- [ ] Hold an owned video thumbnail. Playback should be muted and end on release. Use Select to select a video without previewing it.
- [ ] Hold a photo, tap a second photo and choose Compare. Check both previews, dates and sizes. Dismiss and confirm selection remains.
- [ ] Play a video for at least 10 seconds and leave. Resume from Home and check position. Finish it and check that it leaves Continue watching. The carousel uses up to 50 recent entries.
- [ ] Dismiss the gallery hint and reopen Photos. It should stay dismissed.

## 2. Storage

**Audit** — Existing name-and-size suggestions, Trash estimates and five largest files were retained. The new review separates content matches from possible copies, and adds paired previews, burst candidates, bar comparisons, paging and daily samples.

- [ ] With [the owner-scoped migration](../supabase/migrations/20261224000001_owned_copy_groups.sql) installed in a test database, compare identical uploads under different names. Only extra active copies count towards estimated savings. Without the migration, the fallback should be labeled as possible copies and use names and sizes.
- [ ] Compare two similarly sized images captured in the same folder within three seconds. These are possible bursts based on metadata. No visual recognition or automatic deletion runs.
- [ ] Check largest-file order and relative bars. Load another page with more than ten files.
- [ ] Visit Home or Storage on different days. The chart keeps up to 30 sampled days per local account. Same-day visits update one point. No historical figures are invented.
- [ ] Review duplicate and Trash estimates. Moving a file to Trash does not immediately release space.

## 3. Dashboard

**Audit** — The storage card, recent activity and pull-to-refresh already existed. Home now has a fixed order following the latest request.

- [ ] Confirm there is no customization button. With automatic backup off, the setup prompt appears immediately below Storage. Tap it, enable backup and return. The prompt should disappear. Turning backup off should bring it back.
- [ ] In Backup settings with backup on, check pending and failed counts, last saved time and scan status. Compare against retained transfer history.
- [ ] Open an owned file or folder twice through the library. Check Quick access. It uses the last 64 distinct visits on this device.
- [ ] Check the Continue watching carousel and pull down to refresh. Look for the ProjectCloud mark during refresh.

## 4. Files

**Audit** — Selection, confirmation, swipe actions, move and Trash already existed. The selection toolbar now floats above the list. Undo uses the shared feedback host.

- [ ] In Files list view, select a file and drag its grip onto a visible folder. The folder should highlight. Release elsewhere to cancel. Each grip moves its own file. Use Move for a batch or distant destination.
- [ ] After a move, Trash action or favorite change, tap Undo within about six seconds. Verify that the previous location or favorite state returns. Permanent deletion is excluded.
- [ ] Revisit Files and check recent folders. Open a folder’s actions and change its color and icon. Confirm the local appearance persists after reopening.
- [ ] Select multiple entries and scroll. The toolbar should remain accessible. Confirm sharing appears for a single file.

## 5. Search

**Audit** — Search history and detailed filters existed. Search now includes suggestions, direct filter chips, highlights, saved queries and an on-demand GPS lookup.

- [ ] Open Search from Home, submit a term, then type part of it. Tap a suggestion. Check case-insensitive highlighting in visible names.
- [ ] Combine Photos or Videos, 7 days and 10 MB+. Save a query, clear the text, reload it and remove it. Saved queries are local and cleared at sign-out.
- [ ] Open Photo locations and enter part of a latitude or longitude. It checks readable originals from completed own-photo transfers on Android. Coordinates remain local. Missing or redacted EXIF and cloud-only photos without a readable local source are excluded. Place names are unsupported.

## 6. Visual polish

**Audit** — The shared press haptic, animated gallery selection, skeleton component and reduced-motion navigation already existed. Changes extend loading coverage, favorite animation, layout changes and branded states.

- [ ] Tap the heart in a file list. Check the animation and device haptic. Change List to Basic grid and back.
- [ ] Check loading placeholders in Photos and Files. Select photos, open a screen and go back. Repeat with reduced motion enabled.
- [ ] Check offline browsing with an uncached list and open Offline files. Check the branded retry row on a failed library request.

## 7. Transfers

**Audit** — Queue duration, per-file estimates, speed graphs, network split and date-grouped history already existed. New work adds an estimated finish timestamp, daily and rolling seven-day totals, automatic backup windows and a shared mobile upload cap.

- [ ] Queue several uploads and check the finish estimate after throughput stabilizes. Paused or scheduled work should suppress the finish timestamp. Verification and network changes can shift completion.
- [ ] Check Wi-Fi, mobile and default contributions. A default route cannot establish which physical network carried the bytes.
- [ ] In Backup choose a window outside the current local hour. New automatic backup parts should wait, while manual uploads can run. Switch to Any time to release the queue. An in-flight part can finish. Android may delay background work and discovery still requires a foreground scan.
- [ ] Compare Uploaded and Downloaded totals for today and the last seven calendar days. They use retained completed history and exclude failed jobs and already-backed-up skips.
- [ ] If mobile data usage is acceptable, compare a sustained upload at 256 KB/s and Unlimited. The cap covers aggregate upload payload on mobile and unidentified routes. Confirmed Wi-Fi is exempt. Brief bursts, protocol overhead and unrelated network traffic can change observed device throughput.
