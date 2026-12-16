# CloudSpace file management

The Android Files screen reads metadata from Supabase. The existing Open Design list, grid, thumbnail-size controls, selection menus, bottom sheets and navigation render those rows. The storage module owns bytes, encryption keys, provider versions and verified cleanup.

## Browsing

`cloud_browse` joins item metadata to the owner's favorite and access state. The client requests 51 results, displays 50 and uses the extra result to enable the next page. Scope, kind, literal case-insensitive substring, modification window, minimum size and ordering run on PostgreSQL. UUID breaks sort ties. Folders appear first in folder listings. Offset pagination can shift if another device edits a collection between requests. Refresh starts a new read. Select all follows the active query up to the 500-item transaction limit and asks for a narrower selection if it exceeds that limit.

The client debounces typing and discards superseded responses. Submitted search terms stay in screen memory. Home fetches recent, starred and uploaded items separately. Current folder and global search use different scopes. Global search also includes items named in an active recipient grant. Shared folder browsing exposes individually granted children. Sharing policy for inherited editor access belongs to the sharing service.

A recursive breadcrumb query and a separate, on-demand folder-size query each use one client request. Listing counts immediate live children. Folder size sums live descendant file sizes. View modes persist in `cloud_preferences`. Existing on-device files remain in the legacy cache. Cloud browsing does not migrate them into a user's storage account.

## Mutations

`cloud_manage` binds the actor to the authenticated, allowed session, locks the owner's profile using the existing quota lock, and validates the entire selection and destination. The existing tree trigger and composite parent constraint enforce ownership, folder type, live ancestry and cycle prevention. A bulk RPC commits as one transaction. Move walks selected items' ancestry to avoid moving a selected descendant twice. Rename and move write item metadata only.

Live siblings share one case-insensitive name namespace across files and folders. Create, move, copy and rename reject collisions. Restore preserves the original name when available and appends a numbered “restored” suffix when needed. A restore into an unavailable original parent goes to the account root.

Folder-only trees copy transactionally. When a selection contains file content, the metadata-only operation rolls back. Android uses `cloud_prepare_copy` to validate the active account, source objects, destination, names and available quota. The database creates the folder hierarchy and returns a deduplicated list of source IDs and destination parents. The plan exposes no storage keys or object locators.

Each file uses a new upload job and quota reservation. The worker obtains an authorized source read and a fresh destination envelope, then streams each authenticated source part directly into destination encryption. The existing verifier must confirm the full plaintext digest before publishing the new file. This uses both download and upload bandwidth. The original must remain readable until the parts finish. A stopped or failed batch may leave created folders and some completed files. Retry individual failed transfers in the queue.

## Trash, quota and deletion

Trash assigns a group UUID and timestamp to each newly affected live item, children first. Restore processes the matching group parent first. An older, separately trashed child stays in trash. Trash removes issued sharing grants. Quota, object locators and encryption metadata remain intact. The migration normalizes legacy folder-only trash timestamps before enabling the new readers. Review the backfill size and lock duration in staging.

Permanent deletion records durable item IDs in `cloud_private.library_purges`. Empty trash uses the same authorization and queue in one transaction. Repeated requests coalesce. The UI displays queued deletion and the backend rejects restoration once queued. Empty folders drain only when they have no children or object mappings. File metadata and quota remain until the trusted storage worker verifies removal. The signed worker claims an explicitly queued, trashed file with a matching verified version and envelope after the upload lease has expired. It marks the mapping as deleting and commits the claim before removing only the pinned version at the verified locator. Other versions remain untouched. A failed cleanup leaves the charge and mapping in place for retry after five minutes. On confirmation, the database rechecks the locator and version, removes the object, item and envelope, updates usage and drains empty queued folders. The derivative trigger queues thumbnails for separate cleanup after outstanding leases expire. Legacy objects without a verified mapping and envelope require separate reconciliation.

`cloud_private.settings.trash_retention_days` is nullable. NULL disables age-based cleanup. A trusted scheduler can invoke `cloud_private.sweep_library_trash` per owner once policy is approved. The proposed default is 30 days. Backblaze's separate previous-version lifecycle does not control this setting.

## Storage integration

`src/services/libraryQueue.ts` calls the Android CloudStorage module's enqueue, status and command methods. Upload requests contain the source URI, destination folder, name and kind. Downloads identify the committed item UUID. Enqueue registers accepted jobs individually and reports how many the queue accepted before a later failure. The UI reads native progress. The integrated branch includes the native module, Edge Function, encrypted envelope schema and verifier. Transfers and playback share the HTTPS endpoint and in-memory identity via PlaybackSession. The JS client hands the verified session to the module in memory after account, MFA and unlock checks. Sign-out, account switches, lock and module teardown clear it. The worker retries when Android starts it before the app has supplied a valid session. Users may need to reopen the app after a process restart or token expiry.

Queue restoration enumerates the active account's native job IDs and uses WorkManager KEEP to reschedule missing active work without replacing existing chains. The UI maps upload completion to the committed version UUID. A download becomes available to the preview screen only after the worker verifies size and digest and publishes its private path. Sharing remains a separate service adapter.

## Integration checkout

### User storage namespace

Migration `20261216110001_user_storage_namespace.sql` assigns new uploads and independent copies the key `users/{auth_user_uuid}/objects/{file_uuid}`. The insert trigger reads the owner from the reserved transfer. Verification commits that transfer UUID as the file UUID. Android upload, download and playback accept the scoped path for the owner and version in the lease. Folder IDs, display names, emails and usernames play no role in the locator. Thumbnails keep their existing `users/{owner}/thumbnails/{derivative}.enc` format.

Reads, verification, resume, cancellation and purge use the persisted locator. A retry of an active reservation returns the same key. A user retry after a terminal upload creates a new file UUID and keeps the local queue job ID. Renames, moves, trash and restoration update the database tree. Trash remains charged until confirmed purge. Filename collisions during verification release the losing reservation and queue cleanup for its own key.

Release the compatible Android reader, transfer client and server cleanup worker before enabling the SQL allocator. Older Android builds reject the new path. Coordinate the cutover with the minimum supported client version. The JSON API and the encryption format retain their current contracts. Verification requires the existing authenticated session, envelope and background verifier.

### Legacy inventory and migration

Leave every existing locator, provider version and envelope in place, including unfinished uploads. Resume and finish them using their recorded keys. A read-only inventory should compare B2's paginated object versions, delete markers and incomplete multipart uploads to both the upload ledger and the committed mappings. Match exact keys and versions, and account for retained transfer receipts and pending cleanup. Investigate unmatched records individually before scheduling any data change.

No physical migration is required for compatibility. If relocation is later approved, pilot it with a disposable file. Copy to a fresh destination, verify ciphertext, version, envelope binding and decrypted digest, then atomically switch all relevant references under the owner lock. Keep the old version available for rollback and outstanding leases. Any eventual deletion requires separate authorization and a verified inventory. Reverting allocation alone leaves previously issued scoped keys in use.
