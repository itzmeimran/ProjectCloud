# CloudSpace file management

The Android Files screen reads metadata from Supabase. The existing Open Design list, grid, thumbnail-size controls, selection menus, bottom sheets and navigation render those rows. The storage module owns bytes, encryption keys, provider versions and verified cleanup.

## Account and storage caching

Screens read verified identity and quota from the shared workspace. Concurrent account checks share one request sequence. A quick return to an unlocked workspace reuses verification for up to 60 seconds. The foreground session check still runs every minute for revocation and quota changes. Sign-in, unlock, reconnect and explicit verification run fresh checks. App lock hides the workspace and closes playback. The local snapshot, owned pages and encrypted thumbnail cache remain available after verification of the same account. Sign-out and account changes discard the retained cache. Identity, quota and MFA status stay out of AsyncStorage.

File and photo view preferences load separately after verification and refresh after five minutes at the next account check. Profile photo links renew one minute before their ten-minute expiry while the app is active and online. Screens subscribe to the profile fields they display so upload byte updates can leave them unchanged.

Storage and Duplicates share the last successful inventory for 60 seconds for up to 5,000 entries. Larger inventories stay on the current screen. A detailed scan also supplies Home's category totals. Reopening a stale view starts a background refresh. File mutations invalidate the inventory, and opening a preview only refreshes lists ordered by access time.

## Browsing

Expo Network reports device reachability independently of storage requests. A disconnected device keeps its already verified workspace and current owned pages in memory. A fresh launch or a locked session waits for session checks before showing private contents. Reconnection resumes validation and page reads. The connection banner and first storage chart reveal respect reduced motion.

Files and Photos request metadata when the screen is in focus. Forward scrolling near the end loads another page, with one request in flight. A completed upload can refresh the first page. Once someone scrolls into later pages, the list keeps its place until a manual refresh. The cache holds up to 16 owned lists of at most 250 entries for 30 seconds. The current screen can retain a longer list while opening a preview. Shared results and global searches stay out of this cache. Account changes, sign-out and file mutations clear the page cache.

Home requests only the visible recent, favorite and uploaded rows. Its storage chart reads a smaller set of metadata columns separately in 500-row chunks. Uploads trigger at most one chart refresh per 30 seconds. The legend waits for a complete scan or uses the previous totals for this account.

The gallery uses small local previews or the published encrypted thumbnail. The pool reuses up to 36 idle private thumbnail files for 45 seconds. Normal expiry, sign-out, account changes and library invalidation release idle previews. Publishing new thumbnails runs on its own Android I/O queue. Opening a photo loads the full image.

## Background transfers

Android starts one data sync foreground service for active local uploads and downloads. WorkManager owns the durable jobs, network and charging constraints, part retries and checkpoints. Locking the workspace clears playback access. The worker can retain an expiring credential in memory for queued transfers. A background download must match a running job and version. Cloud copies and interactive media reads cannot use that credential. Session renewal uses the existing SDK session for the same account. Sign-out, account switch, an empty queue, service timeout or process exit discards the grant. Reopening the authenticated workspace recovers unfinished jobs.

Each read has a 10-second deadline covering both session lookup and the network request. Temporary failures trigger one automatic retry. On Android, preview work and import scanning each run on their own serial I/O queue so they cannot hold up Expo SecureStore session reads. A newly uploaded image can appear before its thumbnail is ready. The gallery requests the thumbnail again when publication completes.

`cloud_browse` joins item metadata to the owner's favorite and access state. The client requests one extra row to detect more results. The usual list size is 50, or 100 in the compact photo grid. Scope, kind, literal case-insensitive substring, modification window, minimum size and ordering run on PostgreSQL. UUID breaks sort ties. Folders appear first in folder listings. Offset pagination can shift if another device edits a collection between requests. Appends deduplicate by ID. Refresh starts a new read. Select all follows the active query up to the 500-item transaction limit and asks for a narrower selection if it exceeds that limit.

The client debounces typing and discards superseded responses. Submitted search terms stay in screen memory. Home fetches recent, starred and uploaded items separately. Current folder and global search use different scopes. Global search also includes items named in an active recipient grant. Shared folder browsing exposes individually granted children. Sharing policy for inherited editor access belongs to the sharing service.

A recursive breadcrumb query and a separate, on-demand folder-size query each use one client request. Listing counts immediate live children. Folder size sums live descendant file sizes. View modes persist in `cloud_preferences`. Existing on-device files remain in the legacy cache. Cloud browsing does not migrate them into a user's storage account.

## Mutations

`cloud_manage` binds the actor to the authenticated, allowed session, locks the owner's profile using the existing quota lock, and validates the entire selection and destination. The existing tree trigger and composite parent constraint enforce ownership, folder type, live ancestry and cycle prevention. A bulk RPC commits as one transaction. Move walks selected items' ancestry to avoid moving a selected descendant twice. Rename and move commit the app tree immediately. The storage worker mirrors the resulting paths in B2.

Live siblings share one case-insensitive name namespace across files and folders. Create, move, copy and rename reject collisions. Restore preserves the original name when available and appends a numbered “restored” suffix when needed. A restore into an unavailable original parent goes to the account root.

Folder-only trees copy transactionally. When a selection contains file content, the metadata-only operation rolls back. Android uses `cloud_prepare_copy` to validate the active account, source objects, destination, names and available quota. The database creates the folder hierarchy and returns a deduplicated list of source IDs and destination parents. The plan exposes no storage keys or object locators.

Each file uses a new upload job and quota reservation. The worker obtains an authorized source read and a fresh destination envelope, then streams each authenticated source part directly into destination encryption. The existing verifier must confirm the full plaintext digest before publishing the new file. This uses both download and upload bandwidth. The original must remain readable until the parts finish. A stopped or failed batch may leave created folders and some completed files. Retry individual failed transfers in the queue.

## Trash, quota and deletion

Trash assigns a group UUID and timestamp to each newly affected live item, children first. Restore processes the matching group parent first. An older, separately trashed child stays in trash. Trash removes issued sharing grants. Trashed files stay charged and keep their encryption envelopes. The migration normalizes legacy folder-only trash timestamps before enabling the new readers. Review the backfill size and lock duration in staging.

Permanent deletion records durable item IDs in `cloud_private.library_purges`. Empty trash uses the same authorization and queue in one transaction. Repeated requests coalesce. The UI displays queued deletion and the backend rejects restoration once queued. Empty folders drain only when they have no children or object mappings. File metadata and quota remain until the trusted storage worker verifies removal. The signed worker claims an explicitly queued, trashed file with a matching verified version and envelope after the upload lease has expired. It marks the mapping as deleting and commits the claim before removing only the pinned version at the verified locator. Other versions remain untouched. A failed cleanup leaves the charge and mapping in place for retry after five minutes. On confirmation, the database rechecks the locator and version, removes the object, item and envelope, updates usage and drains empty queued folders. The derivative trigger queues thumbnails for separate cleanup after outstanding leases expire. Legacy objects without a verified mapping and envelope require separate reconciliation.

`cloud_private.settings.trash_retention_days` is nullable. NULL disables age-based cleanup. A trusted scheduler can invoke `cloud_private.sweep_library_trash` per owner once policy is approved. The proposed default is 30 days. Backblaze's separate previous-version lifecycle does not control this setting.

## Storage integration

The upload review distinguishes identical sources in the selection from name conflicts. A repeated source URI or matching local file fingerprints identifies identical content. A destination name match alone does not establish content equality. Only the displayed pair requests thumbnails. A bulk choice applies to undecided matches of the same type. Folder skips require separate decisions because they skip entire subtrees.

The summary shows selected, skipped and accepted file counts before upload. The app checks the destination again before enqueueing, including any names generated by Keep both. If the plan changes, it returns to the summary. Skipped entries never enter the transfer queue.

Overall progress counts completed files against all accepted files in the upload batch. Files added while the queue is active join that batch. Verification, failures, pauses and cancellations have separate counts. Retries keep their original place in the total. The percentage measures bytes transferred and can reach 100% before verification finishes. Android stores the batch identifier in each new upload record for recovery.

While the transfer screen is open, each meter retains the greatest reported byte position per upload job and generation. Repeated ranges, late polls and quiet intervals do not undo displayed progress. Native checkpoints still determine resume positions. Upload speed measures newly covered file bytes across the displayed jobs over a shared rolling ten-second window, with a three-second warm-up. The estimate excludes retransmitted ranges, protocol overhead and unrelated network traffic. The same rate drives the time estimate.

Android rebuilds an account's upload queues from saved jobs on first use. Each successful job save updates the in-memory queue. Photos have four upload slots and other files have up to two. Verification releases the slot. One low-priority notification per account shows active, queued and verifying counts, with progress updates at most every three seconds and a final update when the queue drains.

The transfer screen distinguishes automatic retries after storage HTTP 409, 429 and 5xx responses from files waiting for a free slot. Idle polls preserve unchanged job references. Byte and speed updates use memory while Android maintains the durable transfer checkpoints. The workspace cache records state transitions.

Staged upload verification reads encrypted parts from Backblaze B2. A daily download cap can interrupt this step even when the phone has sent every byte. The storage function returns a sanitized 503 with `storage_limit` for explicit cap errors. A generic 403 alone never identifies a cap. Android defers a confirmed limit for 15 minutes, retains the reservation and rechecks an acknowledged part before sending more bytes. Existing reservation expiry still applies. A manual pause and resume can wake an individual job early.

The Transfer screen renders a window of rows. During import, Android persists every job before acknowledging it. The app updates its secondary cache in groups of 25 and flushes accepted jobs after a partial failure. Polling skips files that Android confirms are still waiting for a slot. Server totals only include uploads that have reached reservation, so they can differ from the number of files queued on the phone.

`src/services/libraryQueue.ts` calls the Android CloudStorage module's enqueue, status and command methods. Upload requests contain the source URI, destination folder, name and kind. Downloads identify the committed item UUID. Enqueue registers accepted jobs individually and reports how many the queue accepted before a later failure. The UI reads native progress. The integrated branch includes the native module, Edge Function, encrypted envelope schema and verifier. Transfers and playback share the HTTPS endpoint and in-memory identity via PlaybackSession. The JS client hands the verified session to the module in memory after account, MFA and unlock checks. Sign-out, account switches, lock and module teardown clear it. The worker retries when Android starts it before the app has supplied a valid session. Users may need to reopen the app after a process restart or token expiry.

Queue restoration enumerates the active account's native job IDs and uses WorkManager KEEP to reschedule missing active work without replacing existing chains. The UI maps upload completion to the committed version UUID. A download becomes available to the preview screen only after the worker verifies size and digest and publishes its private path. Sharing remains a separate service adapter.

## Bucket folder layout

Verified files use `<auth-uid>/<app-folder-path>/<filename>` in the project-cloud bucket. The path comes from the stored owner and parent chain. A signed worker compares the committed object mappings with the current tree on each claim. A folder rename or move changes the desired path for every descendant. Empty folders use B2's `.bzEmpty` marker.

Each account's `.projectcloud/` prefix holds multipart uploads, encrypted thumbnails and trashed files. The allocator reserves this root name and the folder-marker filename. Interrupted uploads retain their original staging keys. Root files live directly below the UID.

The worker persists a destination intent before copying the pinned B2 version. It checks the destination's job metadata, stored length and provider version, then switches the object mapping, upload receipt, envelope candidate and thumbnail source references together. Outstanding read URLs have five minutes to expire before the worker removes the old version. Large files advance one server-side multipart copy range per worker claim.

The `cloud_private.path_changes` view shows differences between B2 mappings and the app tree. The `path_jobs` table tracks in-progress copies and `retired_versions` tracks old versions awaiting removal. Permanent deletion continues to target the exact stored version. Android builds that support the UID layout also accept existing legacy locations during migration.
