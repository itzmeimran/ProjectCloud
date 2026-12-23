# ProjectCloud enhancement test report

All six groups are implemented. Physical-device testing remains open. No device was connected for this pass.

## Local results

TypeScript and ESLint on changed TypeScript files passed. All 50 focused tests passed, including mini-player placement and playback handoff, media paging, zoom, seek previews, speed holds, gallery dates and transfer calculations. Metro returned HTTP 200 for the Android bundle. The Android cloud-storage Kotlin module compiled and the JVM upload queue smoke test passed.

## Test setup

Use an Android build made from these changes for the native upload tests. Expo Go can exercise the development **Photos → Swipe preview** samples, but cannot verify the updated native transfer module. Use a mixed gallery with several photos, a long video and photos from previous years. Repeat the motion checks with reduced motion enabled.

## Device walkthrough

### 1. Video player

- [ ] Play a video, seek to a recognizable scene and tap the picture-in-picture icon. Browse folders, drag the player to each corner and rotate the phone. The window should stay reachable and audio should play once.
- [ ] Pause, expand and resume. The same scene and playback state should carry over. Minimize again and close. Check that lock and sign-out also stop playback.
- [ ] Select a speed, hold for 2× and release. The chosen speed should return. Scrub for frame previews, double-tap each side for 10-second skips and check orientation settings.
- [ ] Swipe vertically on the left for brightness and right for volume. Use the center for details or dismissal. Horizontal swipes should still switch files.

The mini-player works inside ProjectCloud. It does not float over other apps.

### 2. Fullscreen photos

- [ ] Open a thumbnail and swipe between photos. The header should stay fixed and the highlighted thumbnail should follow the swipe. Tap to fade controls. Double-tap near an edge to zoom there and again to reset.
- [ ] Pinch down from a zoomed view to return to normal size. Pinch inward from normal size to dismiss. Swipe up for details and down to close.
- [ ] Start a slideshow with 3, 5 or 10 seconds per photo. Compare Instant, Quick and Gentle. Videos should be skipped, the loaded set should loop and touching a photo should pause advancement.

### 3. Gallery

- [ ] Scroll and drag the timeline. Compare the floating date to the visible group. Check Today, Yesterday and older dates across month boundaries.
- [ ] Long-press a tile and drag across rows, reverse direction and release. Check selected counts and ordinary scrolling afterward.
- [ ] Look for memories in unfiltered All photos when matching photos from the same month in past years are loaded. Memories and slideshows use loaded entries.

### 4. Dashboard

- [ ] Open the dashboard during loading. Check placeholder replacement, greeting and storage totals. Upload and open files, then check the latest activity and live rates.

### 5. Transfers

- [ ] Queue more than 20 images and two videos plus another video. Use **Upload next** on a queued item. It should move ahead within its own lane when capacity opens. The limits are 20 photos and two videos or other files combined. Actual concurrency depends on the device and network.
- [ ] Compare per-file progress, ETA and speed graphs. If mobile data usage is acceptable, enable both paths and compare Wi-Fi, mobile and default traffic. Both named paths need measured traffic to show use of both networks. Default traffic cannot be attributed to either. Retries can add traffic.
- [ ] Interrupt connectivity during a test transfer and restore it. Look for a countdown when a transient retry is scheduled. Android can delay retries. Permanent failures should remain actionable.

### 6. App-wide polish

- [ ] In a supported file list, swipe left for actions and right to select. Check that edge navigation and vertical scrolling still work. Opening actions alone should leave the file unchanged.
- [ ] Expand and clear search, apply filters and switch tabs. Check shared success feedback and error drawers. Toggle a favorite from fullscreen and confirm the icon updates without closing the preview.
