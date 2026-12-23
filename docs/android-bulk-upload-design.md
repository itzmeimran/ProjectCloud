# Android bulk uploads for ProjectCloud

**Design proposal** · Scope is future Android gallery, folder and automatic backup batches. No change to the current queue, server schema, encryption format or storage provider is required to review this proposal.

## Decision

Let a user queue 2,000 photos and videos as one batch. Store the list on the device. Open only the files that can make progress now. Show a summary immediately and fetch individual rows as the user scrolls. When resources run low, slow down or pause with a clear reason.

For example, the queue could show **2,000 selected · 417 complete · 8 verifying · 3 uploading · 1,570 waiting · 2 need attention**. Tapping “Need attention” shows just those two files. A missing video never blocks the other 1,999.

The target is for the app's working memory and temporary media storage to depend on the active work and screen size. Only the metadata on disk should grow with the number of waiting files. Android can still stop a process. No design can guarantee uninterrupted background execution.

## What the code tells us

The reported closure has no associated exit reason or trace here. These are risks to measure, not a diagnosis.

| Stage | Current behavior | Consequence for 2,000 items |
| --- | --- | --- |
| Gallery | [Controls.tsx](../src/library/Controls.tsx) uses Expo ImagePicker. Its installed Android MediaHandler exports images and copies videos to app cache before returning the asset list. | Temporary disk use can approach the size of the selected media before upload starts. Folder and document selection take different paths. |
| Review | [deviceFolder.ts](../src/library/deviceFolder.ts) accumulates the tree. [uploadMatches.ts](../src/library/uploadMatches.ts) fingerprints every distinct source if even one file has unknown size. | One missing size can trigger a read of every video during review. |
| Manual enqueue | [libraryQueue.ts](../src/services/libraryQueue.ts) calls native once per file. [workspace.ts](../src/services/workspace.ts) saves the workspace including all jobs every 25 accepted files. | 2,000 native enqueues and 80 workspace saves. From an empty queue, those saves serialize 81,000 job records cumulatively, before progress changes. |
| Automatic backup | [galleryBackup.ts](../src/services/galleryBackup.ts) scans the jobs array and submits one file per call. | Up to 2,000 workspace saves for 2,000 new files. |
| Live queue | [UploadQueue.tsx](../src/library/UploadQueue.tsx) already uses FlatList. The store still holds all jobs. Polling fetches waiting IDs and the UI filters, sorts and groups the list. | Virtualized rendering helps, but polling and state changes still touch the backlog. |
| Android workers | [Transfers.kt](../modules/cloud-storage/android/src/main/java/app/cloudspace/storage/Transfers.kt) saves atomic per-job files and admits twenty photos plus up to two other uploads. Verification releases a slot. [PartTransport.kt](../modules/cloud-storage/android/src/main/java/app/cloudspace/storage/PartTransport.kt) streams encrypted parts. | Existing streaming and slot limits are valuable. Verification can accumulate while new files enter, and listing jobs requires directory reads. |

## Data flow

```text
Android gallery / folder / automatic backup
             |
     native metadata reader  ---->  pending review and conflicts
             |                              |
             v                              v
     local SQLite batch and item records <--- confirm batch
             |                       |
     bounded dispatcher              +--> summary + visible rows --> React Native
             |
     existing WorkManager and PartWorker
             |
     encrypted part upload --> server verification --> complete
                                                        |
                                           optional thumbnail work
```

### 1. Select sources without copying the library

- Replace the bulk gallery export path with a native picker returning content URIs. Keep the picker result in Android, stream metadata into local storage off the main thread and return a batch ID to React Native. Show “Preparing 350 of 2,000” as pages commit. Never put media bytes, full-resolution previews or a list of thousands of assets into navigation state.
- Respect the [Android picker maximum and grant lifetime](https://developer.android.com/training/data-storage/shared/photo-picker/standard). Offer **Add more** to append another selection to the same draft, plus **Choose folder** for large collections. Use one directory grant where supported. Traverse folders with a cursor and persist parent references incrementally.
- Track source access separately from the name and size. Retain supported read grants, check available grants before acquiring more, and release only app-owned grants with no remaining consumers, including backup folders. If access cannot persist, offer a supported source or a bounded private copy with an explicit space check. Never mark an inaccessible item ready.
- Resolve unknown lengths from the provider first. Group candidates by stable source identity and size. Fingerprint only ambiguous candidates, one stream at a time. If identity cannot be proved, surface uncertainty for review. Never skip based on name or size alone.
- Preserve current destination checks, keep/skip decisions, generated names, folder hierarchy and recheck before submission. Page conflict rows. Commit the approved draft revision once. Only approved records can dispatch. A source changed since review requires a fresh decision.

### 2. Give Android one authoritative queue

Use app-private SQLite, excluded from device backups, behind the existing CloudStorage module. Keep the control database local. The server remains authoritative for completed uploads, quota and permissions.

| Record | Essential fields |
| --- | --- |
| Batch | account, batch ID, destination, draft revision, state, counts by state, known bytes, unknown-size count, change sequence |
| Item | account, batch ID, stable item ID, ordinal, source reference and revision, destination, kind, size, state, generation, attempt, next eligible time, job/version ID, part checkpoint, confirmed bytes, error category |
| Source | account, source ID, URI or tree reference, access type, reference count, optional bounded staging file |

Index by account and eligibility for dispatch, by account/batch/state/ordinal for display, and by account/source/revision for backup lookup. Enforce unique item identity within a batch. Deduplicate retried submissions using the same draft ID and revision while allowing an intentional second copy.

Write 100 metadata rows per transaction initially. Update counts and item transitions together. Never hold a transaction during network, media reads or scheduling. A repeated callback must pass a conditional update on account, generation and expected state before changing counters. Track folder creation as a dependency with a stable mapping to the server folder ID. Reconcile an uncertain creation before retrying.

**Item lifecycle** · Draft → Ready → Uploading → Verifying → Complete. Branches include Waiting, Paused, Needs attention, Failed, Skipped and Cancelled. A successful last part means “sent”. Only server confirmation means “complete”. Retry transient errors with capped backoff and jitter, respecting existing service delays. A source permission error goes directly to Needs attention.

### 3. Apply one resource budget across all batches

These are starting values for measurement, not device guarantees. Enforce the stricter of user settings and device limits.

| Resource | Initial budget | Under pressure |
| --- | --- | --- |
| Active uploads | 3 total, at most 1 video or other heavy file | 1 total. Stop admitting work if pressure persists. |
| Fingerprinting and thumbnail generation | 1 shared background media task, with visible work first | Defer optional thumbnails and stop speculative reads. |
| Sent files awaiting verification | Pause new admissions at 32 outstanding, resume at 16 | Continue bounded verification checks. Show “Waiting for cloud verification”. |
| Temporary source copies | Direct streaming by default. At most one fallback copy, capped at 256 MiB with 512 MiB free space reserved. | Decline staging above the limit. Offer folder access or another readable source. |
| Queue UI | 50 rows per page, 3 pages retained, at most 4 progress updates per second for the whole screen | Drop offscreen pages and suspend updates while hidden. |

Use one dispatcher for manual uploads and backup. Reserve turns for waiting videos and older batches. Do not let continuous photo imports starve them. Respect Wi-Fi, charging and account restrictions before taking a slot. Avoid filling WorkManager with thousands of waiting requests.

Claim eligible rows transactionally, schedule unique work by job ID and generation, and release slots on pause, waiting, verification or terminal transitions. Reconcile claimed rows with scheduled work if scheduling fails. Preserve [PartWorker](../modules/cloud-storage/android/src/main/java/app/cloudspace/storage/PartWorker.kt) part receipts and uncertain-PUT checks. Never create a new version just because a response was lost.

Use the existing foreground service and summary notification for user-started transfers. On memory pressure, low free space, thermal pressure or repeated allocation failures, reduce admissions immediately. Increase one slot at a time after sustained healthy readings. Keep the control UI responsive even when admissions stop. Respect [Android foreground service timeouts](https://developer.android.com/develop/background-work/services/fgs/timeout) and end the service promptly when requested.

### 4. Keep React Native independent of queue length

- Expose native operations for starting a draft, adding sources, reviewing a page, committing a revision, reading a summary, reading a cursor page and controlling a batch or item. Derive the account from the authenticated session and reject stale commands.
- Replace global waiting-ID polling with a coalesced summary event, changed visible rows and a monotonic sequence. On a gap or screen focus, fetch the summary and visible page. Use stable item IDs and keyset pagination. Keep progress samples in memory and persist confirmed part boundaries and state transitions.
- Remove upload arrays from workspace AsyncStorage once all consumers use the native store. Migrate duplicate checks, gallery backup, notices, queue badges, thumbnail publication and session grouping together. Keep downloads and unrelated preferences working.
- Show **Pause all**, **Cancel remaining** and **Retry failed** per batch. Pause stops admission immediately. Cancel invalidates outstanding worker generations, reconciles in-flight server results, and cleans up only temporary data owned by that batch. Never delete original media or completed cloud files.

## Rollout and verification

1. **Measure first.** For future sessions record the last stage, item counts, active slots, free disk, memory high-water marks, cache growth and main-thread stalls. Correlate the stage with [Android ApplicationExitInfo](https://developer.android.com/reference/android/app/ApplicationExitInfo) where supported. Distinguish crash, unresponsive app, system kill and unknown exit. Keep diagnostics local and omit filenames, URIs, media, tokens and keys.
2. **Reduce immediate pressure.** Add the URI-based gallery path, bound media work, fix unknown-size fingerprinting and enforce the shared upload limit. Test selection independently from transfers.
3. **Move new batches behind a feature flag.** Add SQLite and the paged UI. Keep old jobs on their original engine and count them against the shared limits. Each job has one writer. A rollback stops new admissions to the new path and preserves its existing records. Never submit the same job to both engines.
4. **Validate on a low-memory Android phone before enabling broadly.** Use disposable test media and a test account. Compare 200 and 2,000 files with the same active workload, including large videos. Run gallery, folder and auto-backup separately. Exercise low disk, slow verification, missing access, offline transitions, backgrounding, cancellation and an account switch.

**Proposed release gates** · No crash or unresponsive-app event in the test runs. No full-batch cache copy. No whole-queue workspace writes for new uploads. At most three transfers and one heavy upload across all batches. At steady state, target no more than 20 MiB additional process memory for 2,000 versus 200 items on the same phone. Target under 250 ms for visible pause feedback. Measure selection peaks separately. Every selected item must have an accounted outcome, with no duplicate cloud versions from retries. These targets have not been tested.
