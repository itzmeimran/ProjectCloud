# CloudSpace repository instructions

## Application workers must run independently of Windows

Never create, install, enable, or use an application worker that requires Windows or runs on a personal PC. Keep the legacy CloudSpace encrypted storage verifier scheduled task disabled. Do not use it as a fallback.

Run backend jobs such as upload verification, thumbnail generation, and cleanup on cloud infrastructure that requires no Windows host. Verify that these jobs work with the PC switched off before declaring them operational.

## Required handoff to main

Every worktree must update the local main branch whenever a session finishes or work winds down, including when the broader phase continues.

1. Review the diff and run checks appropriate to the changes. Commit the session’s work on its branch. Stage only files or hunks belonging to the session. Preserve unrelated edits, secrets and local build artifacts outside the commit.
2. Locate the worktree holding main with `git worktree list`. Integrate the completed commits into main before ending the session. Prefer a fast-forward when possible. If branches diverged, review the changes and merge without discarding other work.
3. Verify that main contains the delivered commits and run the relevant checks on the integrated result. Report the commit IDs and test results.
4. If conflicts, failing checks or another active operation prevent safe integration, preserve the work on its branch and report the exact blocker. Do not claim main is current until verified.

Updating local main does not authorize a remote push or deployment. Never force-push or discard another session’s work.

## Android backup and multipath uploads

- New automatic backups must offer all accessible device photos and videos by default. Ask for Android media access when enabling backup. Respect partial grants, revoked access, video exclusion and an optional DCIM/Camera-only scope. Preserve existing selected-folder scope until the user switches. Never ask for unrestricted storage access or silently expand access.
- Discover shared media through MediaStore across device folders, including screenshots, downloads and messaging apps. Private, hidden and unindexed files can be unavailable. Skip pending, trashed and empty items. Scan on foreground entry and every minute while the authenticated app is active and unlocked. WorkManager continues eligible queued transfers under the existing session and charging constraints.
- Page images and videos independently, interleave intake and avoid staging an entire device library. Keep stable per-account source revisions and recheck completed IDs against Drive. Compare the content digest with verified, owned cloud files before reserving backup bytes. Wait for matching transfers and preserve distinct same-name files. Keep manual upload decisions separate.
- Prevent starvation in mixed queues. Reserve independent capacity for twenty photos and up to two videos or other files, alternate admissions when both have room and release slots at verification. Check interrupted intake, permission loss, pause, restart, reconnect and cancellation.
- Wi-Fi only takes precedence and requires unmetered Wi-Fi. Using mobile data alongside Wi-Fi requires explicit opt-in with a data-cost warning. Distribute independent encrypted PUTs across validated paths, respect Android VPN routing and keep each file's parts in order. Never bind the whole process or send redundant copies for speed.
- On sudden loss of either connection, continue on the permitted survivor. With both unavailable, retain checkpoints and wait for connectivity. Reconcile uncertain PUTs with the existing version and receipts before resending. Keep provider limits, session expiry and missing sources distinct from connectivity failures.
- Deploy the updated cloud-storage Edge Function before distributing the Android build. Device acceptance covers a 10,000-item mixed queue, both paths carrying data, sudden loss of either or both paths, reconnect in both orders, Wi-Fi-only enforcement and duplicate-free recovery. Record results from a real device before claiming a speed improvement.

## Android APK releases

- Name every delivered APK `ProjectCloud_vMAJOR.MINOR.PATCH.apk`. The first release under this convention is `ProjectCloud_v1.0.0.apk`.
- Choose the next version from the highest-impact app change since the previous release. Increment PATCH for fixes and visual refinements, MINOR for new compatible features, or MAJOR for breaking changes. Reset lower numbers to zero. Rebuilding the same release needs no version bump.
- Keep `expo.version` in `app.json`, `package.json`, and the root package entries in `package-lock.json` in sync. Increase `expo.android.versionCode` for every new release. Version 1.0.0 uses code 2.
- Build the verified commit from a clean Android checkout under `D:\ProjectCloud-build` using `npm run apk`. Verify the packaged version, signature and checksum. Keep APKs and checksums outside Git. Record the commit separately from the filename.

## Screen headers

Use BrandHeader from src/BrandTitle.tsx for standard screens, including onboarding, Profile and file previews. Keep the logo and wordmark at a fixed left inset. Put Back in the right action group and place contextual actions in its slots. Use ProfilePage or ProfilePageFrame for settings. Keep full-screen media controls, selection toolbars and bottom sheets contextual.

## Bottom drawers

Use the shared `Sheet` from `src/ui.tsx` for every bottom drawer and `ConfirmationSheet` for confirmations. The backdrop stays fixed and fades while only the panel slides. For a navigation-hosted drawer, use `sheetRouteOptions` on the route and `inline` on `Sheet`. Keep the host transparent with no slide animation. Respect reduced motion through the shared component.

## Button icons

Every labeled button must include an icon. Choose the icon and its position from the label and the action's purpose. Use the shared `Action` component's `icon` and `iconPosition` props.

- Use `start` for dismissal, backward navigation, and direct actions. Examples include Cancel with `X`, Back with `ArrowLeft`, and Log out with `LogOut`.
- Use `end` for forward navigation or progression. Get started, Next, and Continue use a trailing `ArrowRight`.
- Give icon-only buttons an accessible label that describes the action.

## Eight-phase product roadmap

Work through these in order. Audit each capability before editing, reuse shared components, and record evidence and scope in [the device testing report](docs/product-roadmap-testing.md). A checked box means implemented in the repository. Device, network and deployment acceptance are separate.

### 1. Backup and recovery
- [x] Backup verification
- [x] Background media discovery
- [x] Backup completion report
- [x] One-tap device restoration
- [x] Free up verified local copies with confirmation
- [x] Backup gap detection

### 2. Smart gallery
- [x] Similar photos
- [x] Best shot suggestions
- [x] Memories
- [x] Location albums
- [x] Automatic albums
- [x] Blurred photo detection
- [x] Private albums

### 3. Media
- [x] Casting (AirPlay and Android local file handoff)
- [x] External subtitles
- [x] Audio track selection
- [x] Video queue and playlists for the current viewer session
- [x] Crop, filters and adjustments
- [x] Video trimming
- [x] Slideshow transitions
- [x] HDR and high resolution on compatible devices
- [x] Adaptive playback for supported sources

### 4. File management
- [x] Version history via manual cloud snapshots
- [x] Folder synchronization on demand, cloud to device
- [x] Offline folders
- [x] ZIP creation and extraction
- [x] Document scanner
- [x] OCR search
- [x] Tags
- [x] File requests via recipient code or a time-limited collaborative folder

### 5. Transfer engine
- [x] Adaptive concurrency
- [x] Fallback from slower Wi-Fi
- [x] Bandwidth allocation
- [x] Drag to prioritize
- [x] Restart recovery
- [x] Historical time estimates
- [x] Daily, weekly and monthly usage
- [x] Per-network contributions under details
- [x] Bottleneck diagnostics
- [ ] Benchmark 20 photos and 2 videos on device (JVM simulation passed, no ADB device attached)

### 6. Privacy and security
- [x] Larger encrypted cloud vault
- [x] Trusted device login approval for online workspace access (opt-in, seven days)
- [x] Suspicious login alerts for recent other sessions while the app is active
- [x] Security activity timeline
- [x] Emergency session revocation
- [x] Download restrictions on new shared original reads (also restricts full previews)
- [x] Sharing access limits
- [x] Cross-device preference sync for theme and file/photo modes
- [x] Account recovery

### 7. Android integration
- [x] Home screen widget
- [x] Backup Quick Settings tile
- [x] Launcher shortcuts
- [x] Android document provider for public exports only
- [x] Open files in compatible apps
- [x] Backup status notification
- [x] Optional app icons

### 8. Visual and interaction polish
- [x] Shared file preview transitions
- [x] Animated tab switches
- [x] Contextual floating action button
- [x] Screen-matched skeletons
- [x] Dynamic accents
- [x] OLED black theme
- [x] Gesture drawers
- [x] Tablet and landscape layouts
- [x] Success animations

## Eight-phase stabilization and refinement plan

Checked items indicate code audit and implementation. Device and staging checks remain open. Keep device acceptance separate from implementation. See [consolidated results](docs/stabilization-testing.md).

1. [x] Functionality and bug audit — runtime errors, warnings, regressions and existing coverage.
2. [x] Performance — renders, thumbnail cache and preloading, gallery memory and scrolling, tab requests, startup, playback cleanup and background battery usage.
3. [x] Consistency — typography, spacing, buttons, icons, corners, headers, navigation, feedback states, keyboard-aware drawers, keyboard transitions, haptics and edge-to-edge Android.
4. [x] Media — anchored pinch, automatic previews, photo rotation, playback quality, frame capture, touch lock, sleep timer and system picture-in-picture.
5. [x] Files and search — inline rename, folder sort, album covers, pins, breadcrumbs, bulk rename, copy path and sharing details, document search, smart collections, extensions, date search, Trash search, individual history removal and sticky search.
6. [x] Transfers — new folder backup, mobile estimates, daily cap, battery threshold, notification speed, completion summary, history cleanup and network diagnostics.
7. [x] Dashboard — animated numbers, dismissible progress, recent photo carousel, contextual greeting, entrance motion and storage warnings. Preserve fixed section order and conditional backup prompt.
8. [x] Security — folder authentication, private vault, recent-app privacy, idle lock, screenshot protection, password-protected links and expiry countdowns.

## ProjectCloud enhancement plan

Checked items are implemented. Device acceptance is tracked separately. Work through each area in order.

1. Video player
   - [x] Hold for double speed, seek previews and a draggable in-app picture-in-picture player.
   - [x] Speed drawer, orientation controls and first-use hints.
2. Fullscreen photos
   - [x] Swipe-up details, anchored double-tap zoom and immersive controls.
   - [x] Pinch to close and slideshows with interval and transition settings. Touching the photo pauses playback.
3. Gallery
   - [x] Draggable timeline with floating dates.
   - [x] Drag selection, relative date groups and previous-year memories from loaded photos.
4. Dashboard
   - [x] Animated storage chart and personalized greeting.
   - [x] Activity timeline, live network rates and loading placeholders.
5. Transfers
   - [x] Individual speed and remaining time.
   - [x] Speed graphs, network contribution, queued upload priority and countdown for scheduled retries.
6. App-wide polish
   - [x] Thumbnail transitions and animated bottom navigation.
   - [x] Swipe actions on list cards, shared feedback and smoother search and filter transitions.

### Enhancement acceptance

- Test on a device with reduced motion both off and on. Verify gestures in a mixed photo and video gallery, including when controls are hidden.
- In-app picture-in-picture must keep the same player while browsing and expanding, and stop on close, sign-out or app lock. It does not enable system-wide background video.
- Gallery navigation, memories and slideshows use available rows. Test paging, drag selection, reverse selection and pinch zoom.
- Verify network breakdown and priority on an Android build. Queued promotion must respect independent photo and other-file limits. Scheduled transient retries may be delayed by Android constraints. Terminal failures still require recovery.
- Local checks passed for TypeScript, changed-file lint, 50 focused tests, Android bundling, Kotlin compilation and the upload queue smoke test.
- Device acceptance is pending. Follow the [consolidated test report](docs/enhancements-test-report.md) for the six walkthroughs.

## Everyday experience enhancement plan

Implementation checklist after code audit. Checked items include reused features and the requested fixed dashboard revision. Device acceptance is separate. See [audit and test report](docs/everyday-testing.md).

### Gallery and media
- [x] Pinch between two and five columns
- [x] Muted hold previews
- [x] Side-by-side photo comparison
- [x] Resume unfinished videos
- [x] First-use gesture hints

### Storage
- [x] Duplicate review with paired previews. Content matching requires the included migration.
- [x] Possible burst detection by time, size and folder
- [x] Large file size comparison
- [x] Storage growth chart
- [x] Estimated cleanup savings

### Dashboard
- [x] Frequent files and folders
- [x] Backup setup below Storage only while disabled. Health details in Backup settings.
- [x] Continue watching carousel
- [x] Keep the dashboard organized in a fixed order. Customization removed by request.
- [x] Branded refresh

### File management
- [x] Drag files into folders
- [x] Undo move, trash and favorite changes
- [x] Recently visited folders
- [x] Floating selection toolbar
- [x] Folder colors and icons

### Search
- [x] Recent terms and suggestions
- [x] Type, date and size chips
- [x] Matching text highlights
- [x] Saved searches
- [x] Local GPS coordinate search for readable completed photo transfers

### Visual polish
- [x] Animated favorite with haptics
- [x] List and grid transitions
- [x] Skeleton loading
- [x] Animated selection marks (existing)
- [x] Branded error and offline states
- [x] Screen transitions (existing)

### Transfers
- [x] Queue completion estimate
- [x] Live network visualization (existing)
- [x] Backup time windows
- [x] Daily and weekly history
- [x] Mobile bandwidth control

## Private Space implementation plan

Build Private Space in this repository, starting at **Shared → Private Space** on Android. It supports one-to-one conversations, temporary rooms and invite-only groups. Keep the regular Drive and Shared workflows available. This is a backlog. Unchecked items have no end-to-end sign-off.

### How to pick up the work

- Start with PS1, then take the first unchecked item whose dependencies are complete. Finish one usable flow through the app, authenticated backend, storage where applicable, and verification. Keep unfinished features behind a disabled-by-default flag. Never fall back to plaintext or simulated success.
- Inspect [navigation](src/routes.ts), [shared UI](src/ui.tsx), [sessions](src/services/supabase.ts), [sharing](src/services/sharing.ts), [media caching](MEDIA_CACHE_SECURITY.md) and [current rollout constraints](todo.md). Reuse existing identity, UI and session boundaries. Keep private content out of ordinary library records, shares, previews, caches and recovery paths.
- Use focused checks during development. At the end of each item run its acceptance scenario with disposable accounts on a configured test backend. Record the commit, environment, device/build, checks run, results and remaining gaps in a Private Space handoff under `docs/`. Tick the box only when the scenario passes. A mock, isolated UI or migration alone cannot establish end-to-end completion.
- This repository owns the client, backend contracts, migrations, policies and cleanup jobs. Document any required admin integration here. Leave the separate admin repository and live rollout settings unchanged during this work.

### Rules shared by all phases

**Privacy boundary.** Use a maintained, independently reviewed end-to-end encryption implementation for messages, attachments and group membership changes. Document the supported devices, key lifecycle, visible metadata, retention and failure modes before choosing a library. Only participating devices may decrypt ordinary content. Keep private keys protected by the device keystore. Password resets, admin access and Drive key recovery must never recover chat history. Explain device loss and key changes before users rely on the feature.

**Authorization.** Use Supabase Auth and enforce membership, device status, blocks, account restrictions and expiry on every read, write, subscription, invitation and media grant. Use deny-by-default database and storage policies. Realtime and push notifications must carry no plaintext content or reusable file credentials. Minimize routing metadata. Keep secrets, text, filenames, thumbnails and invitation tokens out of logs, analytics and crash reports.

**Expiry.** Keep these limits independent. The earliest applicable deadline or exhausted view allowance wins. Show the rule before sending and the remaining time while viewing.

| Limit | Required behavior |
| --- | --- |
| Room | Server time sets the absolute deadline. Closing the room invalidates even unread messages, live viewers, invitations and pending sends. |
| Message | Support expiry after send or first display. For first display, track each recipient separately and enforce a finite unopened deadline set at send time. Fetches and notifications never count as reads. |
| Media | Enforce per-recipient openings across devices and a maximum viewing duration where configured. Neither reopening nor a retry can extend the parent deadline. |

Apply timer changes only to future messages, announce changes in the conversation and prevent extensions of existing deadlines. Use server time for admission and a monotonic countdown for active displays. Require online authorization to open protected media. Fail closed when authorization expires or cannot be revalidated. Explain that a disconnected device cannot receive an immediate remote close. Define and test the maximum offline exposure window.

**Deletion.** Deny access at expiry even if cleanup is delayed. Close active viewers, discard local keys and buffers, and invalidate pending work. Recheck before rendering on resume, reconnect, logout, account switch or process restart. Retry server cleanup safely until ciphertext, attachments, derivatives, invitations and obsolete grants are gone. Exclude content and recoverable keys from backups, Trash and admin restore. Verify actual provider retention and document deletion delays. Never promise that recipients cannot photograph a screen or retain content outside the app.

### Build order and acceptance scenarios

Use Alice and Bob on separate Android devices or emulators, a second Bob session for races and Carol as a non-member. Use synthetic content only.

- [ ] **PS1 · Establish a private one-to-one conversation.** Build the entry point, locked inbox, contact request, accept/decline, conversation and send/reply flow. Support usernames without exposing email or phone, unsolicited request controls, device verification codes, key-change warnings and device revocation. Implement encrypted message persistence, authenticated live delivery, reconnect catch-up, ordering, duplicate suppression and retry states. Add biometric or separate PIN unlock, automatic background locking, generic notifications and blocking. Keep reporting unavailable until the consent and evidence flow in PS6 is ready.
  - **Pass when** Alice invites Bob, Bob accepts, both verify identities and exchange messages. Drop the connection during a send and reopen the app. Each message appears once. Carol cannot read, subscribe or send by ID. A revoked device loses access. Inspect stored rows, notifications and logs for the test plaintext. Switching accounts reveals no previous conversation.

- [ ] **PS2 · Add disappearing text and restricted media after PS1.** Offer send/read timers, view once, view twice, custom view counts, timed viewing (5, 10, 15, 30 or 60 seconds), a custom deadline and, for rooms introduced in PS3, room lifetime. Encrypt photos and videos before upload. Use a dedicated private viewer with no save, copy, forward, gallery sync, external open, share sheet or persistent plaintext preview. Apply Android capture protection and hide recent-app previews. Close the viewer on backgrounding.
  - Define an opening as an authorized viewing session initiated by an explicit tap. Atomically consume one allowance when issuing a short-lived, device-bound session. Make retries for that request idempotent. Prefetch and failed authorization consume nothing. Closing or backgrounding ends that session. Explain the effect of an interrupted open before the user taps.
  - **Pass when** two Bob sessions race for one view and only one succeeds. View twice permits two sessions total and rejects a third. Verify replay, interruption, unopened expiry, clock changes, restart, offline access, screen capture and local cache cleanup.

- [ ] **PS3 · Add temporary rooms after PS2.** Start with two participants. Offer 5, 15 or 30 minutes, 1, 6 or 24 hours, 7 days or a custom deadline. Allow earlier closure on inactivity, when everyone explicitly leaves or when either participant ends the room. Distinguish disconnects from leaving. Define activity as an accepted participant message, excluding background traffic. Show a live room countdown and remaining views. Support expiring single-use links and QR codes, account restrictions, optional room password, join approval and invitation revocation.
  - **Pass when** only the approved recipient can redeem an invite once. Race two redemptions, revoke an unused invite and test room expiry during playback, offline delivery and an upload. A 30-second message and a 10-second photo must both close if the room has only five seconds left. Pause cleanup, verify immediate denial, then resume and prove cleanup completes without duplicate quota changes.

- [ ] **PS4 · Add invite-only groups after PS3.** Support owners, moderators, participant caps, approval, removal, leave and room closure. Use the reviewed group encryption implementation to change keys on membership changes. New participants cannot read prior history. Removed participants cannot receive new content. Count openings and read timers independently per recipient.
  - **Pass when** Carol joins after a message, sees only subsequent messages and uses her own allowance without consuming Bob's. Remove Carol while connected and verify she cannot receive or fetch later content, including after reconnect.

- [ ] **PS5 · Add temporary cloud sharing after PS4.** Support protected PDFs, temporary albums, room uploads, limited-play voice notes and direct camera capture without gallery writes. Create a separately encrypted room copy on the sender's device. Explain that any existing Drive original remains subject to Drive permissions and retention. Support sender revocation of future access and clean up incomplete uploads.
  - **Pass when** Bob can view the protected copy only within its limits. Revocation blocks further access. Expiry removes the room copy while the original, its existing shares and unrelated quota remain correct. No room item appears in Drive, search, backups, Trash or exports.

- [ ] **PS6 · Finish privacy controls and operations after PS5.** Add independent controls for typing, presence and read receipts, optional recipient watermarks and hidden sender details. Explain any read timing needed for expiry even when receipts are off. Enforce rate limits, blocking and suspension. Let reporters preview and explicitly submit selected evidence. Keep that evidence separate, access-controlled, audited and subject to a disclosed retention period.
  - **Pass when** a blocked sender cannot reach the recipient via a new invitation. Authorized operators can see aggregate usage, active room counts, cleanup failures and explicitly submitted evidence only. Test that ordinary admin listing, preview, download, export and restore paths cannot retrieve private content or keys, even after a report.

### Release and product decisions

- Before public release, repeat the combined flow on physical Android devices with an isolated backend and real encrypted object storage. Verify capture behavior, account isolation, denied access after expiry, deletion after worker failure and unchanged ordinary sharing. Record any unsupported device behavior. Require an independent security review and resolve release-blocking findings before enabling the feature publicly.
- Keep encryption, locking, expiry and capture protections available to every tier. Proposed Free/Premium limits for review are 3 active rooms versus a higher cap, 5 versus 50 participants and 100 MB versus 5 GB per attachment. Consider premium custom timer rules, albums and watermarks. Do not enforce unapproved limits or change subscriptions as part of the initial build.
