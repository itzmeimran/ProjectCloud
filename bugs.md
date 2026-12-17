# Bug tracker

Reported 16 December 2026. The changes below are ready for the next Android test.

| Issue | Status | Next iteration check |
| --- | --- | --- |
| An upload reported that CloudStorage.status was rejected and the queue appeared stuck. | Fixed polling during native session startup and credential refresh. A simulated deferred read recovered and the sibling upload continued. The original device failure still needs a retest. | With two uploads queued, background the app, unlock it and reopen the queue. Check that the other job continues and that both statuses reconcile after connectivity returns. |
| Failed uploads offered only Retry. | Implemented in both transfer screens. | Cancel a failed file. Check that it reaches Cancelled, a second upload can finish, and the cancellation survives reopening the app. |
| Upload speed said “Measuring…”. | Implemented. | Start an upload and check for 0 B/s before the first speed sample, followed by transfer speed and remaining time as data moves. |
| Opening a picture showed File preview, a back arrow, Rotate and View original. | Implemented. | Open a local photo and a cloud photo. Each should open the original full screen with controls hidden. |
| Photo controls occupied space around the picture. | Implemented. | Tap once to show the dark overlay. Tap again to hide it. Double-tap to zoom and check that the controls stay in their previous state. |
| The thumbnail strip shook when changing photos. | Implemented. Device verification pending. | Show the strip and swipe quickly across portrait and landscape originals. Check that the strip stays in place, the selection follows the photo and the image fades in smoothly. Repeat with reduced motion enabled. |
| The outgoing screen disappeared during navigation, leaving a dark or empty area on the left. | Implemented paired native slide animations. Visual confirmation pending. | Open a folder and then a photo, and go back twice. Watch the outgoing screen during each transition. Repeat with reduced motion enabled. |
| Zoomed photos could not be dragged like a gallery image. | Implemented two-axis panning with image-edge limits. Focused gesture checks passed. | Double-tap a photo and drag it. Pinch to zoom, lift one finger and continue dragging. Zoom back out and swipe to the next photo. |
