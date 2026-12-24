# ProjectCloud testing notes

See the [24 December Android and backend audit](android-backend-audit-2026-12-24.md) for regression results, deployed migrations and outstanding phone checks.

## Navigation
Open Account settings, Appearance, Notifications and Transfers from Profile. Go back using the top control, system Back and an edge swipe where supported. Look for a stationary wordmark and no duplicate header. Check the notification settings shortcut, photo selection toolbar and full-screen previews. Expo web at 340 px kept the same wordmark mounted at the same coordinates for Account settings and Appearance in both directions. Native gesture animation still needs a device check.

## Backup and recovery
Existing transfer verification and foreground gallery scans now feed a backup review. Use a new Android build with a test account and disposable photos.

1. Back up photos and a video. Compare completed, failed and missing items against the source. Change an original and check the new revision is detected.
2. Enable device media reminders with notification permission. Add a photo with the app closed. Allow at least 30 minutes plus Android scheduling delays. Open the reminder to run the backup. Discovery does not transfer files in the background.
3. On another device review recovery and confirm downloads. Check Downloads, repeat and check for duplicates. Original album paths are not recreated. A matching name and size can exclude an item.
4. On Android 11 or later, test offline and changed originals before trying cleanup. Neither should be removed. Confirm only verified disposable originals, first cancelling the Android trash prompt. Check the cloud copy afterwards.

## Smart gallery
Memories and automatic source albums already existed. Test with prior-year and camera, download, messaging and screenshot photos. For similar photos and blur review use locally readable Android originals from the loaded gallery with both sharp and blurred copies. Suggestions are heuristic. Check Places with and without GPS metadata and deny location access. Lock an album, background the app, then confirm the gallery hides its contents and asks for unlock. This is a device-local gallery control, not encryption or account-wide access control.

## Phases 3–8 · Consolidated test plan

### Before testing

Use disposable accounts A and B, two signed-in devices for A and a new native Android build generated from app.json. Expo Go cannot load the storage module, ML Kit, launcher aliases or widget. Run Expo prebuild in a clean build checkout so the icon plugin runs. Use a compatible iOS build for AirPlay.

For staging, apply `supabase/migrations/20261224043351_workspace_controls.sql`, then deploy the matching `cloud-storage` function before enabling the new UI. Never rely on the download switch with an older function. Verify the previous vault migration is present. No hosted deployment was performed. The session policy affects existing clients. Test authentication, MFA and recovery in staging before release. Keep an approved session available.

### 3. Media

- Open an owned video with two audio tracks and subtitles. In Playback settings switch languages, load a local SRT and WebVTT under 1 MB, seek backward and turn captions off. Try an invalid file. External captions use plain text, with one active cue at a time.
- From a gallery with photos and videos, queue two videos in reverse order. Finish playback and check that photos are skipped and captions clear. The playlist belongs to the current viewer session. Up to 30 choices are individually listed, and Queue all uses all eligible loaded videos.
- Try AirPlay on iOS. For Android, download an owned video and choose a casting-capable app from playback settings. Android hands off the local file with read access. There is no built-in Chromecast receiver integration.
- Try the optional Android HDR surface on a compatible screen and HDR source. Check orientation, picture-in-picture, seeking and swipe transitions. Return to the default surface if the device renders incorrectly. The existing Auto quality option needs an adaptive source with multiple tracks. Cloud originals are not transcoded. Test Instant, Quick and Gentle in the existing photo slideshow.
- On Android 10+ with a completed local transfer, use file actions to export an edited JPEG or MP4 clip. Compare center-square and full frame, Mono and Vivid, and brightness. JPEG output is limited to 3072 pixels. Choose a clip containing a keyframe and check audio sync. Start time rounds forward to the next keyframe. Check Downloads/ProjectCloud and confirm the original remains unchanged. These are public exports.

### 4. File management

- Choose Version history on an owned file, save a snapshot, wait for the copy and download it. Each manual snapshot consumes quota and inherits parent access. Moving or renaming the snapshot breaks its name-based association. Automatic revisions and in-place rollback are outside this implementation.
- Download a folder, add a file in the cloud, then sync missing files. Recheck offline. Sync is manual and cloud-to-device only. It checks local transfer receipts, skips active jobs and available copies, and never propagates deletions. Clearing history can cause repeat downloads.
- Save a ZIP using the existing multi-selection action. Extract a locally available ZIP with nested paths. Check that traversal entries and archives over 250 entries or 512 MB uncompressed are refused.
- Scan and crop a document with the camera. Download the image and search for a printed Latin word via Inside files. Image OCR runs locally on eligible downloads up to 12 MB. The scan is a cropped image. Add comma-separated device tags, search for one, then remove it.
- In Shared, test requesting files with a recipient code. On a dedicated empty folder, choose the 24-hour upload preset, select B, save and share the link. Check upload access and expiry. This is registered-user collaboration. Recipients can see folder contents and uploads use the owner's quota.

### 5. Transfers

- **Physical-device benchmark pending.** Queue 20 distinct photos plus two long videos with both networks enabled. Open See details. Record peak active counts, elapsed time, retries, both network byte counts and final totals. Repeat on Wi-Fi only. A nonzero shared-second indicator shows simultaneous traffic. A slot is not a guarantee of throughput. Low-memory devices admit fewer photos. Data Saver, VPN, carrier and Android routing can prevent dual-network use.
- Repeat with slow Wi-Fi, disconnect it and reconnect. New parts should favor the faster eligible path after samples arrive. Existing parts are not split. Verify the existing mobile rate and daily limits. Confirm Wi-Fi-only never selects cellular.
- Add additional files and drag the queued item's handle upward or tap Upload next. Pause and resume, restart the app and compare dashboard, transfer and notification progress. Check retry and verification messages, progress without a speed chart, and the existing live meter.
- Compare Today, 7-day and 30-day totals with retained completed transfers. These are payload sizes, not network billing data. The extra estimate uses median per-file throughput including queue time after three eligible uploads in the last 30 days.

### 6. Privacy and security

- Check the existing encrypted cloud vault with a large test file, sync and reopen. The existing vault uses account storage limits. No quota was raised. Test the existing login timeline, sign out other sessions, password reset and MFA.
- On A's first device, enable trusted approval under Connected devices. **Do not sign out of the last approved session during this test.** Other sessions need approval for seven days. A sign-in on A's second device should display a code. Refresh Connected devices on the first device, compare codes and approve. Retry on the second device. Verify expired requests fail after ten minutes and turning protection off stops future prompts. Losing the trusted session may require waiting for protection to expire. This guards online workspace access and cannot erase existing downloads.
- Check Sign-in alerts in notification preferences. A newly observed other session from the past day triggers an in-app advisory during foreground checks. This is not background push or risk scoring.
- Give B access to a single test file and enable thumbnail-only sharing. Confirm B can see metadata and available thumbnails but cannot obtain a fresh full preview, original download or original copy. Wait for previously signed URLs to expire and clear previously downloaded copies for this test. Verify restoring access, expiration and revocation.
- Switch theme and file/photo modes on A and check the other device after an online account refresh. Local folders, device colors, lock policies and permissions remain device-specific.

### 7. Android integration

- Add the widget, long-press the launcher and open Files, Transfers and Backup. Try the Quick Settings tile while locked. It should open Backup through normal account checks without changing permissions or starting transfers.
- In Appearance, switch between Classic and Cloud. Check launcher refresh and cold launch. Try opening an exported file through Android's system picker under ProjectCloud exports. Only public app exports under Downloads/ProjectCloud should appear. Verify read-only access and the existing Open with action.
- Check automatic backup notifications, ongoing queue progress, pause and cancel, and notification opt-out. Existing backup discovery reminders require permission.

### 8. Interaction and appearance

- Check Light, Dark, System and OLED. On Android 12+ enable Device colors and check contrast. Test larger text, tablet width, landscape and reduced motion.
- Verify the Photos add button opens media selection and Files still offers all upload choices. Check existing animated tab indicators, file/grid skeletons, thumbnail-to-viewer transitions and success messages.
- Drag a drawer from its header, first a short distance then past the threshold. Verify snap-back, dismissal, static backdrop, scrolling inside the drawer and blocked dismissal during protected operations.

### Automated verification

TypeScript, focused ESLint, 34 focused Node tests, Kotlin compilation for cloud-storage, Android library resources and manifest processing, and Expo launcher alias introspection passed. The JVM simulation exercised 20 photos alongside two videos, weighted routing, failures and a 10,000-upload queue. It did not measure device speed. An isolated PostgreSQL-compatible PGlite fixture tested request expiry, self-approval denial, ownership, MFA and approval. It uses stub auth tables. To repeat, install @electric-sql/pglite 0.3.14 in an isolated directory, set NODE_PATH to its node_modules and run `node tests/workspace-controls.cjs`. Full release packaging, real devices, casting, live account flows and rollout remain unverified.
