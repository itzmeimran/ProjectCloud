# ProjectCloud testing guide

All eight phases have been audited and implemented in code. Checkboxes below track acceptance on a device. Use a fresh Android development build with the Expo video plugin applied. Expo Go and previously installed builds cannot verify the new native features. Use two test accounts, disposable files and a staging database.

## Local checks

TypeScript, focused tests (77 passed with test concurrency 2), Android Metro bundle, Android debug Kotlin compilation for cloud-media and a JVM queue smoke check with 10,000 mixed uploads passed. The first concurrent test run flagged a pagination retry that passed on repeat. No device performance measurements, release build or live database tests were performed.

## Device checklist

1. **Functionality**
   - [ ] Cold start, sign in, switch tabs, go offline, reconnect and reopen the app. Verify the right account, no render errors, retry states and no duplicate requests or transfers.
   - [ ] Open Photos and verify the Swipe Preview test entry is gone. Favorite from the viewer menu and check the icon changes immediately without closing the viewer.
2. **Performance**
   - [ ] With a large gallery, scroll quickly and swipe through mixed media. Watch for blank frames, background playback and memory growth after repeated closes. Adjacent videos use thumbnails instead of extra players.
   - [ ] Revisit tabs within 15 seconds, then refresh. Check that new items appear. Background the app and resume. Screen polling should pause while native transfers continue. Compare startup time and battery usage against the previous build on the same device.
3. **Consistency**
   - [ ] Try light, dark and system themes, large text, reduced motion and gesture navigation. Check headers, icon positions, skeletons, feedback and destructive confirmations.
   - [ ] Open Edit Profile and rename with the keyboard up. Check that actions remain reachable, backdrop fades independently and the bottom inset clears the navigation bar.
4. **Media**
   - [ ] Pinch the grid around a known photo. It should stay near your fingers. Pause over local videos for about 2.4 seconds and check only one previews. Cloud files retain manual previews.
   - [ ] Rotate a photo in the viewer, double tap, pan, swipe between files and dismiss. Rotation affects viewing only. Test seek, speed hold, brightness, volume and swipe up for details.
   - [ ] Lock and unlock controls, try the sleep timer and leave the player. The timer belongs to the current item. Try in-app floating playback and Android automatic picture-in-picture separately.
   - [ ] Test quality choices on a multi-resolution source. A single-track file has no alternate quality. Capture an owned frame on Android 10+ and check Pictures/ProjectCloud.
5. **Files and search**
   - [ ] Apply 20261224000002_rename_batch.sql in staging. Rename inline and in bulk. Check extensions, dotfiles, duplicate names and atomic rollback on a rejected rename.
   - [ ] Pin a folder, change sort in two folders, pick an album cover, reopen and check breadcrumbs, copied path and sharing details. Pins and smart collections use loaded entries. Camera, Downloads and WhatsApp are inferred from names or known paths.
   - [ ] Test sticky search, .pdf, a modified month such as 2024-02, removing a single history entry and filtering Trash. Content search covers verified Android text downloads up to 2 MB. PDF and Office contents are outside its scope.
6. **Transfers**
   - [ ] Add a backup folder using the system picker. Check selected-folder scope, add a file and wait for the scanner. Test revoked access and restore it.
   - [ ] Queue 20 pictures and two videos. Check mobile estimates for large uploads, route diagnostics, notification speed, pause, resume and cancel. Wi-Fi and mobile eligibility alone does not demonstrate simultaneous use.
   - [ ] Test daily limits on mobile, confirmed Wi-Fi and unknown routes. Retries and unclassified traffic count. Confirmed Wi-Fi is exempt. Check local midnight reset. Battery and data limits default to off. Test low battery, reconnect power and check recovery at part boundaries.
   - [ ] Compare the last completion summary with elapsed time including queue time. Hide completed history older than 30 days and verify offline copies remain.
7. **Dashboard**
   - [ ] Check greeting, animated totals, recent photos, dismissible progress and storage warnings at 80%, 90% and 95%. Check reduced motion. Keep the fixed order with no customization control. The backup prompt belongs directly below storage and disappears when automatic backup is on.
8. **Security**
   - [ ] Set app lock, wait without touching the screen, then try background and resume. Check long playback and open drawers. Foreground timeout is at least one minute. Check screenshots and Recents with protection on and off.
   - [ ] Protect a folder, cancel authentication, unlock and return after backgrounding. This protects folder entry on that device. Search and other views can still expose files. It provides no folder encryption.
   - [ ] On Android 10+, add a disposable file up to 8 MiB to the vault. Verify the original remains, the list closes after 30 seconds or backgrounding, and export creates a readable public copy. Delete the private copy and check account isolation. Device-local encrypted copies have no cloud recovery.
   - [ ] Apply 20261224000003_protected_invitations.sql in staging. Invite a new registered recipient, open the link signed in as a different user, then as the intended recipient. Check wrong passwords, five failures, single use, countdown, expiry, cancellation and revocation. Verify a direct grant followed by revocation invalidates any earlier invitation.

Record device model, Android version, app build, reproduction steps and expected versus actual behavior for failures. Keep credentials, invitation links and private files out of recordings.
