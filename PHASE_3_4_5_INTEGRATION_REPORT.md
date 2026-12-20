# CloudSpace Phases 3–5 sign-off request

**Decision requested** — Can Phase 6 design and isolated development begin while the following acceptance work stays open? Hold recipient-facing release pending live two-account authorization, expiry, revocation during playback and cache invalidation. Full sign-off on Phases 3–5 remains open.

| Phase | Previous audit | Engineering | Verified | Main outstanding work |
|---|---:|---:|---:|---|
| 3 · Encryption and storage | 85% | 79.4% (113.5/143) | 44.1% (63/143) | Large live transfers, provider inventory, recovery and worker outage acceptance |
| 4 · File and folder management | 87% | 84.7% (128.75/152) | 52.0% (79/152) | Bulk retry and cancellation, authenticated UI, existing MIME gaps |
| 5 · Media | 79.1% | 78.8% (182.75/232) | 30.2% (70/232) | Long playback, durable derivative jobs, gallery and physical-device profiling |

Each linked checklist follows the brief in order. ✅ earns 1 point, 🟡 earns 0.75, 🔄 earns 0.5 and ❌ earns zero. Verified counts include only ✅ at the stated test boundary, including isolated and historical tests. ⏸️ excludes two repeated viewer rows and the inapplicable persistent-preview accounting row. 🔒 owner decisions and 🔗 future dependencies are listed separately. Current integration obligations remain scored. The baseline audits lack comparable row scores, so headline differences cannot establish a regression.

## Source and rollout

Local branch `codex/phase-3-4-5-integration` starts at `716f3ea`. The three checkpoints below include work from other sessions reviewed during integration. The combined source diff spans 72 files. Existing dist-apk files were left outside these commits. This session did not push. Other sessions merged the code and the worktree rule into local main. The recorded tests apply to the indicated checkpoints. Newer main changes require their own checks.

- `54b4e92` integrated native storage, legacy encrypted paths, copy ownership checks, account-specific search history and logout clearing, playback checkpoints, viewer rotation, progressive preview and Windows recovery tooling.
- `eabcde9` integrated upload progress, per-account concurrency from 1 to 4 with default 2, signature classification, derivative rewrapping and thumbnail retry from persisted completed uploads. Retry depends on continued access to the source URI.
- `314bfcf` aligned hosted migration filenames, added Windows retry and shutdown handling and signed queue counts, and extended live transfer and Android player fixtures. The PostgreSQL harness requests an available loopback port after Windows blocked a randomly selected port.

The approved migrations 20261217112026, 20261217112033 and 20261217112042 were applied. The approved cloud-storage v7 bundle has JWT verification enabled and all six files matched. The installed Windows verifier passed the signed check and a real commit. All 24 prior database mappings were under the owner prefix and lacked MIME. No existing-file backfill, production key change, physical layout change, budget change or automatic deletion policy was applied.

## Verification evidence

| Scope | Outcome |
|---|---|
| TypeScript, ESLint, Deno type checks | Passed |
| Node application and storage format | 15 + 2 passed, 0 failed, 0 skipped |
| Deno namespace, rewrap, verifier and media service | 7 passed, 0 failed, 0 skipped |
| Two PGlite harnesses, PostgreSQL 17.12 concurrency | Passed. The second concurrent 60 GB reservation was rejected under 100 GB and opposite moves preserved the tree. |
| JVM and Windows | Four native test groups passed, including tamper rejection. Two 96 MiB heaps processed 10 GiB + 1 byte in 150.05 s locally. Disposable DPAPI archive round trip and wrong-passphrase rejection passed. |
| Android | Clean ARM64 debug and release passed at eabcde9. The subsequent changes were outside the production Android app. Emulator smoke passed media, upload retry, copy and download restart. Earlier disk pressure and emulator disconnect were resolved on rerun. |
| Small live Android transfer | 32,769-byte encrypted upload, independent copy and byte-equal download passed. Charged 65,538 bytes. API file management, bulk purge and first disposable account cleanup passed. |
| Post-rollout media | The 805,671-byte clip committed with application/mp4 and video. Four authenticated reads, encrypted PNG round trip, unsigned 401 and denial of new grants after trash passed. Android MediaPlayer rendered a frame in 4,566 ms and completed the seek callback in 2,824 ms. |
| Large live transfer | 1 GB upload, recovery, verifier commit, three remote reads, full Android SHA-256 download and purge passed. 10 GB failed at verification after all 299 parts were uploaded. Remote reads and download were blocked for that size. Quota released and cleanup queue drained. |

## 19 December acceptance update

The 10 GB fixture resumed after an emulator interruption at part 286. The server recorded all 10,000,000,000 bytes, then failed the transfer after the 24-hour reservation expired without a verifier commit. The final observed verifier stream stopped near 4.43 GB. A separate diagnostic attempt retained 2.91 GB of encrypted data locally before interruption. Neither attempt verified the whole object. The scratch data was removed. Retries added provider traffic. Total billing is unknown.

Project Cloud MCP confirmed zero committed and reserved bytes, zero library items and no pending upload, path, retired-version or derivative cleanup. The disposable identity and one encryption envelope remain pending guarded offboarding.

Prioritize resumable verification of a pinned version and renewal of the worker claim while it is making progress. Test network loss and recovery before another large live run. The installed verifier still starts a fresh stream on retry. Keep the original quota, lease and authorization protections in place.

## Remaining decisions

1. Resolve large-transfer acceptance and confirm provider inventory, including unreferenced versions. Continue testing reboot, revoked access, cleanup and network changes on a physical device.
2. Complete durable thumbnail retries when the original URI becomes unavailable, bulk partial-failure handling and authenticated gallery and document acceptance. Profile repeated range traffic and long playback.
3. Review historical SQL drift and remaining hosted advisories. Keep production recovery, any backfill, independent alerting infrastructure and lifecycle changes under the owner gates. Keep administrative access and future sharing tests separate.

## Supporting documents

[Phase 3 checklist](PHASE_3_COMPLETION_REPORT.md) · [Phase 4 checklist](PHASE_4_COMPLETION_REPORT.md) · [Phase 5 checklist](PHASE_5_COMPLETION_REPORT.md) · [Security](SECURITY_VERIFICATION_REPORT.md) · [Android regression](ANDROID_REGRESSION_TEST_REPORT.md) · [Media performance](MEDIA_PERFORMANCE_REPORT.md) · [Storage decision](STORAGE_ARCHITECTURE_DECISION.md) · [Root recovery](ENCRYPTION_KEY_RECOVERY_RUNBOOK.md) · [Worker operations](STORAGE_WORKER_OPERATIONS.md) · [Database deployment](DATABASE_DEPLOYMENT_PLAN.md) · [Edge deployment](EDGE_FUNCTION_DEPLOYMENT_PLAN.md) · [Owner approvals](OWNER_APPROVAL_REQUIRED.md) · [Dependencies](REMAINING_DEPENDENCIES.md).

## Changed source paths


```text
App.tsx
FILE_MANAGEMENT_ARCHITECTURE.md
bugs.md
eslint.config.js
modules/cloud-media/android/src/storage/java/app/projectcloud/media/RemoteMedia.kt
modules/cloud-media/android/src/storage/java/app/projectcloud/media/SeekableStorageSource.kt
modules/cloud-storage/android/src/main/java/app/cloudspace/storage/BucketUrl.kt
modules/cloud-storage/android/src/main/java/app/cloudspace/storage/CloudStorageModule.kt
modules/cloud-storage/android/src/main/java/app/cloudspace/storage/PartTransport.kt
modules/cloud-storage/android/src/main/java/app/cloudspace/storage/PartWorker.kt
modules/cloud-storage/android/src/main/java/app/cloudspace/storage/Transfers.kt
src/library/Controls.tsx
src/library/Import.tsx
src/library/Lightbox.tsx
src/library/Preview.tsx
src/library/UploadQueue.tsx
src/library/Workspace.tsx
src/library/model.ts
src/media/GalleryThumbnail.tsx
src/media/ImageStage.tsx
src/media/LocalPlayer.tsx
src/media/importThumbnail.ts
src/media/playbackPosition.ts
src/media/recentPhotoSources.ts
src/media/session.ts
src/media/useRemoteOriginal.ts
src/profile/Account.tsx
src/profile/Utility.tsx
src/routes.ts
src/services/library.ts
src/services/libraryQueue.ts
src/services/workspace.ts
src/ui.tsx
storage/README.md
storage/tests/StreamCheck.java
storage/tests/namespace.test.mts
storage/tests/recovery.ps1
storage/tests/thumbnail-rotation.test.mts
storage/tests/verifier-wake.test.ts
storage/worker/Protect-StorageRoots.ps1
storage/worker/Run-StorageWorker.ps1
storage/worker/VerifyObject.java
storage/worker/run.ts
storage/worker/watch.ts
supabase/functions/cloud-storage/b2.ts
supabase/functions/cloud-storage/index.ts
supabase/functions/cloud-storage/jobs.ts
supabase/functions/cloud-storage/workerAuth.ts
supabase/migrations/20261216143944_library_copy_purge.sql
supabase/migrations/20261216143945_user_storage_namespace.sql
supabase/migrations/20261216143947_mirror_bucket_paths.sql
supabase/migrations/20261217112026_verified_mime.sql
supabase/migrations/20261217112033_thumbnail_rewrap.sql
supabase/migrations/20261217112042_verified_media_category.sql
supabase/tests/bucket_paths.sql
supabase/tests/concurrency.cjs
supabase/tests/run.cjs
supabase/tests/storage-access.cjs
tests/StorageRoundTrip.kt
tests/android/CopySmoke.kt
tests/android/build-transfer-fixture.ps1
tests/android/run-copy-smoke.ps1
tests/android/run-storage-roundtrip.ps1
tests/file-management-client.test.ts
tests/live/LiveTransfers.kt
tests/live/MediaCipher.java
tests/live/Playback.kt
tests/live/README.md
tests/live/media.mjs
tests/live/prepare-media.ps1
tests/media-pool.test.ts
tests/session.test.ts
```
