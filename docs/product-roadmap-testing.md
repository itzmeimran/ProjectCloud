# ProjectCloud testing notes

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

## Checks and remaining scope
TypeScript, targeted lint, eight focused tests and Android module Kotlin compilation passed. Native device tests and live service tests remain outstanding. Phases 3 through 8 remain open in CLAUDE.md.
