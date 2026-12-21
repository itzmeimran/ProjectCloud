# Project Cloud application audit and backlog

**21 December 2026 · Local main at `2345f13` · Supabase `eoneamhdbajbgvetxdav`**

**Release sign-off remains open.** Start with the rollout review and repair the Android transfer fixture before repeating the large-file test. In the app, prioritize the offline action and quota display. This audit changed only the handoff.

## What was tested on 21 December

| Check | Result and scope |
| --- | --- |
| `npm run type-check` | Passed. |
| `npm test` | 15/15 passed. Includes mocked session recovery, MFA, account isolation, file operations, transfer reconciliation, gallery and purge logic. |
| `node --test storage/tests/format.test.mjs` | 2/2 passed for multipart layout and key rotation. |
| `npm run lint` | Failed with 21 errors and 1 warning. The default Expo command and the wider source check have different scopes. |
| Deno 2.5.6 | 4/7 passed across [media](tests/media-service.test.mts), [namespace](storage/tests/namespace.test.mts), [rotation](storage/tests/thumbnail-rotation.test.mts) and [verifier wake-up](storage/tests/verifier-wake.test.ts). All three failures were isolated in temporary test copies below. The repository tests still fail. |
| [JVM storage round-trip](tests/android/run-storage-roundtrip.ps1) | Passed. Covered seeks, grant renewal, independent copy, thumbnail round-trip, tamper rejection and session closure. |
| [Android media smoke](tests/android/run-media-smoke.ps1) | Passed on emulator-5582. Covered images, cache isolation and eviction, MP3, sparse 10 GiB video, simulated remote reads and PDF page 250. Sparse media does not exercise a live upload. |
| Android app 0.1.0, installed build, 540 × 960 | All three intro pages, back navigation, signup, login and password recovery opened. Blank submissions showed email validation. Both social buttons led to unavailable messages. Exact installed commit unverified. |
| [Android transfer fixture](tests/android/build-transfer-fixture.ps1) | CopySmoke failed to compile at `PartWorker.kt:208`. No current transfer smoke result. This failure was in the fixture build. |
| Database and hosting | Read-only settings, migration and function inventory, and aggregate staging checks. Automatic approval review blocked the local SQL harness command over its migration and write operations. The harness targets in-memory PGlite. No SQL regression result this run. |

No authenticated device session, email delivery, live provider transfer, deletion, key operation, full release build or physical-device test was performed. Findings from signed-in screens below are code reviews unless a separate fixture is named.

## P0 · Before wider rollout

- [ ] **Confirm the intended upload policy with the owner.** Hosted `uploads_enabled` was **true** despite the December 16 handoff calling for false. Registration was invitation-only and there were zero quota admins. Confirm rollout scope, spend limits and suspension criteria before expanding access. Leave current settings unchanged pending authorization.
- [ ] **Reconcile deployment records.** The hosted project lists 19 migrations through `20261221052834_media_capture_dates`. The [private profile photo migration](supabase/migrations/20261220120200_private_profile_photos.sql) is recorded remotely as `20261220123356`. Compare SQL before the next deploy and document the mapping. Do not replay or rewrite applied history. Review the intended status of `cloud-multipart-check`, `storage-test-identity` and `storage-health-check` alongside `cloud-storage` v10. All four list as ACTIVE. Handler behavior was not tested.
- [ ] **Prove 10 GB end to end.** The [prior Android run](ANDROID_REGRESSION_TEST_REPORT.md) passed 1 GB. At 10 GB all 299 parts arrived, then verification expired before reads or download. [Staged verification](supabase/functions/cloud-storage/staged.ts) now exists. Hosted aggregates showed three complete staged uploads, zero staged parts and one active cleanup schedule. These counts do not prove 10 GB acceptance. After fixing the fixture, use an authorized disposable account and prefix. Interrupt, resume, verify one commit, compare three range reads and the full download digest, then reconcile quota and physical cleanup. Track retry traffic.
- [ ] **Verify two-account sharing and revocation.** [Registered sharing](src/library/Sharing.tsx) supports direct and inherited grants, editor actions, expiry and signed-in links. Test viewer, editor and unrelated accounts, owner quota on contributed uploads, expiry, trash, revoked access during playback, cached previews and fresh download grants. Confirm what happens when a second inherited grant remains.
- [ ] **Complete operational safeguards.** Reconcile provider versions, orphaned objects and spending against logical usage. Test simultaneous reservations, quota cuts, duplicate completions, failed purges, worker outages, alerts and suspension on stale inventory or a platform limit. Verify recovery, key custody and rotation on isolated data. Follow [owner decisions](OWNER_APPROVAL_REQUIRED.md), [worker operations](STORAGE_WORKER_OPERATIONS.md) and the [recovery runbook](ENCRYPTION_KEY_RECOVERY_RUNBOOK.md).

## P1 · Reproduced product issues

- [ ] **Offline files.** [File actions](src/library/Controls.tsx) call [workspace.tag](src/services/workspace.ts) with `offline`. A signed-in mocked session reproduced the rejection because only `accessed` is accepted. Hide unsupported actions until encrypted pins, device space checks and unpin work. Verify airplane-mode reopen after a restart, account switching and removal after revocation.
- [ ] **Reserved space after a quota cut.** [Home](src/library/Home.tsx) infers reserved bytes from remaining capacity. [SQL](supabase/migrations/20261216031643_quota.sql) floors free space at zero. The chart calculation showed 10 GB reserved for a 90 GB quota, 80 GB committed and 20 GB reserved. It showed zero for 70/80/10. Return actual reservations and over-limit state from `cloud_account`, refresh after queue changes and preserve downloads and deletion when over quota.
- [ ] **Welcome screen.** On the emulator, Continue with Google and Continue with Apple only set an error below the visible area. [Access](src/access/Access.tsx) has no provider flow. Hide unavailable providers or complete each sign-in flow. Make failures visible without scrolling and announce them to assistive technology.

## P1 · Gaps found in code review

- [ ] **File actions.** [Controls](src/library/Controls.tsx) offers Download for owned folders. The [queue](src/services/libraryQueue.ts) rejects folders and can enqueue earlier files in a mixed selection. Validate the whole selection first or implement recursive downloads. Cloud rows lack a local URI, so Open with another app falls through to a demo error. Offer a temporary authorized export for supported files and clean it up afterwards.
- [ ] **Error recovery.** [Recent and Recent uploads](src/profile/Utility.tsx) render an empty label on `library.error`. Folder information ignores size lookup errors and can stay on “Calculating size…”. Force a timeout on each and verify a useful message, Retry and a distinct empty state.
- [ ] **Duplicate review.** [Storage review](src/profile/Utility.tsx) compares name and byte count and omits the first match. Different content can be flagged and renamed duplicates missed. Label candidates as possible matches, show both paths, and confirm content before recommending removal. Test equal-size different files and renamed copies.
- [ ] **Notifications.** [Preferences](src/profile/ProfilePreferences.tsx) exposes sharing and storage toggles. The [inbox](src/services/workspace.ts) uses local transfer notices. Connect `cloud_notifications`, honor opt-outs, deduplicate events and persist read state. Check share changes, quota alerts at 75%, 90% and 100%, cooldowns and account isolation.
- [ ] **Misleading profile screens.** [Connected devices and Login activity](src/profile/Utility.tsx) both show a static current session. Provide verified device/session details and actual activity or relabel the screens. Verify sign-out of other sessions. Apply the saved regional English choice to dates and numbers or remove the inactive choice.
- [ ] **Customer-facing copy.** Replace demo-only help, privacy and terms text with accurate cloud storage, sharing and retention information. Fix broken punctuation in Notifications and Storage plans. [Plan selection](src/profile/Billing.tsx) only directs users to the owner. Remove illustrative prices and purchase wording until approved. Align Project Cloud and CloudSpace labels while preserving existing deep links.

## P1 · Repair the test suite and release checks

- [ ] Include `MediaCaptureTime.kt` and AndroidX ExifInterface 1.4.1 in [build-transfer-fixture.ps1](tests/android/build-transfer-fixture.ps1), matching [the native module](modules/cloud-storage/android/build.gradle). Rebuild CopySmoke and the live fixture before any large run. Recheck capture timestamps, nested folders, duplicate handling and the original two-upload failure in [bugs.md](bugs.md).
- [ ] Replace the synthetic `object_key: "test"` in [media-service.test.mts](tests/media-service.test.mts) with a valid owner-scoped thumbnail key. A temporary copy passed both tests with that change. Cover both supported layouts and retain a separate invalid-mapping rejection test.
- [ ] Await Realtime shutdown in [verifier-wake.test.ts](storage/tests/verifier-wake.test.ts). Deno traced outstanding timers to the SDK's 100 ms disconnect fallback after `removeChannel`. Both cases passed with a 160 ms settling period in a temporary test copy. Prefer a deterministic teardown and keep leak detection enabled.
- [ ] Fix the Expo lint errors in render purity, state updates in effects, ref access and player mutation. Remove the unused UploadQueue binding. Check [App.tsx](App.tsx) explicitly too. Re-run lint, type checks and the app tests.
- [ ] Add repeatable CI commands for the separate storage, Deno, database and Android fixtures. [The SQL runner](supabase/tests/run.cjs) stops at registered sharing. Cover staged verification, private profile photos and capture dates in an isolated environment with the necessary extensions. Refresh [public client types](supabase/types/live.ts) for the current RPCs and update the demo-era [README](README.md).

## P1 · Account and device acceptance

- [ ] Confirm hosted SMTP, sender limits and [code templates](supabase/templates). Test an invited signup outside the team, OTP delivery, resend, expiry, password reset and login. Review redirect settings, rate limits, leaked-password protection and unverified-session handling. No mail was sent during this audit.
- [ ] On a dedicated Android device, test Keystore persistence, process restart, refresh, QR enrollment, MFA login, lost-authenticator recovery, biometric cancellation, PIN fallback and immediate, one-minute and five-minute locks. Follow [authentication procedures](AUTHENTICATION_ARCHITECTURE.md).
- [ ] Verify profile photo upload and refresh, name, email and password changes, logout and revocation. Inspect native caches and temporary files after switching users. Preserve unfinished transfers and ensure another account cannot see them.
- [ ] Complete the owner workflow behind [deletion requests](src/profile/RequestAccountDeletion.tsx). Test duplicate requests, session revocation, provider cleanup, failed cleanup retries and final confirmation on disposable data.
- [ ] Check pause, resume, cancel, retry, network changes, charging restrictions, reboot and source permission loss. Repeat [photo gestures and navigation checks](bugs.md), large-gallery profiling, media seeking and thumbnail recovery on physical ARM64 hardware. Verify release signing, installation and upgrade.

## P2 · Enhancements and decisions

- [ ] **Backup.** [Gallery scanning](src/services/galleryBackup.ts) runs while active. Add last successful scan, per-folder errors, retry and conflict handling for identical filenames across folders. Decide whether to support background discovery. Check that cancelled or failed jobs cannot silently prevent future backup.
- [ ] **Large libraries.** [Storage inventory](src/services/library.ts) loads every 500-row batch into memory. Measure Home, Storage and Duplicates with 100,000 items, then move totals and candidate grouping server-side if needed. Check paging, filters and sorting by capture date with missing metadata.
- [ ] **Administration.** Have the owner nominate the first quota admin. Preserve the existing MFA and audit checks. Add account search, usage filters, limits, future defaults, reasons and history. Complete the scoped media review interface, independent audit retention and revocation acceptance.
- [ ] **Sharing usability.** Add a timezone-aware expiry picker and clear inherited-access explanations. Decide separately whether anonymous links or user-facing version history are wanted. Existing links require sign-in.
- [ ] **Accessibility and consistency.** Test TalkBack, large text, keyboard overlap, dark mode, reduced motion and narrow screens against the [visual review](docs/design-review/audit.md). Group transfer settings together and make the shared Wi-Fi switch's effect on manual uploads and backups explicit.

## Existing implementation and earlier evidence

- [x] Account provisioning, quota routines, reservations, encrypted multipart transfers, file management, verified purge, media previews, registered sharing, private profile photos and capture dates have implementation in this repository. See [integration results](PHASE_3_4_5_INTEGRATION_REPORT.md) for prior live and isolated checks. Open acceptance work is listed above.
- [x] Prior tests covered a small live encrypted upload, independent copy, byte-equal download, rename, favorite, search, trash, restore and cleanup. These were earlier runs on disposable records.

### Prior authentication evidence from 16 December

- [x] Registration creates exactly one profile.
- [x] The default allocation is 100 GB (100,000,000,000 bytes).
- [x] Registration creates default preferences in the same transaction.
- [x] New accounts receive standard access, even when signup metadata claims administrator privileges.
- [x] Direct quota and role changes are denied.
- [x] Privileged quota changes require administrator membership and recent TOTP at AAL2. Tests rejected missing and stale MFA and confirmed audit logging.
- [x] Isolated Supabase Auth verified TOTP enrollment, invalid-code rejection, login challenge and factor removal.
- [x] Password reset and subsequent login passed with a local mail catcher.
- [x] The signup API rejected an uninvited request and consumed a valid invitation. Hosted registration was still invitation-only on 21 December.

Preserve existing history, private server types, the 100 GB free allocation, the 100 MiB platform thumbnail budget and the approved 30-day Trash policy. Obtain review before live migrations, changes to storage limits or lifecycle, production key operations or existing-data backfills. Billing, automated moderation and visual redesign remain outside this phase.
