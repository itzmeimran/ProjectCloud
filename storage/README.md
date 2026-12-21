# CloudSpace storage integration

Use the hosted migration sequence in supabase/migrations. File management, media derivatives, encrypted storage and the additive thumbnail integration follow account security. The cloud-storage function authenticates user requests via cloud_account and checks signed worker requests separately.

## Android

The unlocked workspace installs PlaybackSession for both transfers and media. A cold worker waits for a valid account-matched session. Reopen and unlock the app after process termination or device restart to restore authorization. The transfer limit defaults to two concurrent files with one part in flight per file.

New upload reservations request `staged-v1`. The Edge Function authenticates each encrypted part during the upload and checks the source digest on the last part. The final request assembles the verified parts and commits the file before returning Complete. Older direct-upload reservations still use the Windows verifier.

Use modules/cloud-storage from the Android import flow. Enqueue one job per selected file after resolving the destination folder. Use stable seekable file URIs or ACTION_OPEN_DOCUMENT content URIs with persistable read permission. For downloads pass the committed item UUID as version. Persist the returned job ID or restore IDs with list(account). Display done and total as logical bytes, speed as bytes per second and etaSeconds as an estimate. Only open the app-private path on complete. Manual commands use pause, resume, retry and cancel. A failed or expired remote reservation needs a fresh enqueue. Pauses retain the server's existing 24 hour expiry.

WorkManager schedules bounded part requests, subject to OS stops, backoff and constraints. Wi-Fi jobs also require an unmetered network. The initial and final SHA-256 scans read the file sequentially in one worker each. A stop during a scan restarts that scan. After an interrupted PUT the worker checks provider receipts before retrying. It encrypts a missing part with a fresh Tink stream. A download retry truncates any uncommitted tail before writing. Private staging contains authenticated plaintext and needs space for the eventual download. No keys, tokens or signed URLs enter job records.

## Key custody and recovery

For the initial small deployment use randomly generated 32-byte roots held as backend secrets. CLOUD_STORAGE_ROOTS maps immutable key IDs to base64 roots. CLOUD_STORAGE_ACTIVE_KEY selects the current ID. Restrict deploy and secret access to trusted operators. This approach avoids a new fixed service fee but gives the function and verifier runtime access to wrapping material. A managed KMS offers stronger independent authorization and auditing at additional cost. Obtain approval before provisioning it.

Store two independently protected encrypted offline copies of all root revisions under separate custody. Back up the envelope, object version, layout, source digest and owner mapping together. Test recovery against a pinned known object in an isolated environment. For rotation install both roots, switch the worker and hosted active IDs together and monitor scheduled rewrapping until no old file envelopes remain. Retain old roots for the database backup retention period. Compromised file keys require new ciphertext and a new version.

## Server

The Edge Function uses SUPABASE_DB_URL by default and assumes service_role inside each transaction. B2 credentials stay in Supabase. The Windows task CloudSpace encrypted storage verifier starts the listener while its user is logged in. Configure the repeating task to ignore a new invocation while its listener is running. It uses the DPAPI root under %LOCALAPPDATA%/CloudSpace, Deno, Java 21 and Tink 1.20.0. Run storage/worker/Run-StorageWorker.ps1 -Check to verify key agreement and database reachability. The listener drains the queue on startup, on Realtime subscription or reconnection, and when staging broadcasts a wake-up after commit. It checks every minute as a fallback. Use -Once for a single pass of up to ten jobs. It streams the pinned B2 version, checks all Tink tags and computes SHA-256 before requesting finalization. CloudSpace charges logical bytes and the extra verification read consumes provider bandwidth. The same signed worker handles expired reservations, multipart cleanup, rewrapping and derivative cleanup. Monitor worker_requests.used_at and Windows task results. The shared production thumbnail budget defaults to 100 MiB. Other projects default to zero. CLOUD_THUMBNAIL_BUDGET_BYTES overrides this amount, with 0 disabling new reservations. See THUMBNAIL_ENGINE.md.

Privileged access requires a separately provisioned content reviewer, an independent approver, recent TOTP and AAL2. Use cloud_content_review for the request and approval with an item UUID, ticket and justification. Redeem that ticket once through the review action within 90 seconds of approval and five minutes of request. The audit records grant issuance and its result. Service and client roles lack direct audit mutation rights. Database owners remain trusted. Keep reviewer assignments empty until a controlled viewer and independent audit retention are available.

## Focused verification

Run node --test storage/tests/format.test.mjs. Compile the native EncryptedPart.java, storage/worker/VerifyObject.java and storage/tests/StreamCheck.java together with Tink 1.20.0. Run app.cloudspace.storage.StreamCheck with 10737418241 as its argument and a 96 MiB heap. The test pipes synthetic plaintext through encrypted parts into a separate verifier process and compares the digest. No B2 credentials are needed.

### Android queue verification, 16 December 2026

A disposable API 34 x86_64 emulator ran a debug app built from this module's queue, WorkManager worker, transport and Tink sources. A test Application supplied synthetic HTTPS responses in-process and held individual parts until released. Android provided real filesystem persistence, process launches, connectivity changes and WorkManager scheduling. The test bypassed the Expo UI, production account adapter and hosted services.

- A five-part Wi-Fi-only download paused after 5,242,880 bytes. Force-stop and cold launch preserved the pause through Wi-Fi restoration. Explicit resume retried part two.
- WorkManager stopped pending work when connectivity disappeared. It retried after Wi-Fi returned. Switching from Wi-Fi to mobile data stopped part three. A second force-stop and cold launch on mobile retained 10,485,760 bytes. Restoring Wi-Fi automatically restarted part three.
- Manual pause during part four held 15,728,640 bytes even after the fixture released the remaining parts. Resume completed the file. The final 20,971,643 bytes matched the independently computed SHA-256 of the synthetic zero-filled source, 85fc58548ad9e03d3c39a077fcae093058b4648459085554c57c5692a6119a6e.

The test explicitly relaunched the app after each force-stop. Device reboot and physical-device behavior remain unverified.

### Multipart upload recovery on Android 14, 16 December 2026

The isolated debug app used the worktree worker and native transport with a synthetic HTTPS handler. Android supplied WorkManager, file I/O, Wi-Fi and mobile connectivity, and process lifecycle. The handler simulated authorization, expiry, multipart receipts and completion, decrypted each part and rejected duplicate acceptance.

- Paused after the reservation was saved remotely but before the reply. Resume reactivated the same session and repeated the idempotent reserve.
- An expired first part URL returned HTTP 403. WorkManager retried with a new URL and the fixture accepted the first part once.
- Pausing during part two retained 5,242,880 committed bytes across a switch to mobile. Explicit resume continued the same upload.
- Force-stopped the app after the fixture accepted part three and before the PUT response. The relaunched worker restored the 10 MiB checkpoint, reconciled parts 1–3 and advanced directly to part four.
- A switch from Wi-Fi to mobile stopped part four. After loss of connectivity and Wi-Fi restoration, the worker automatically retried the missing part, sent the final 123 bytes, and reached complete after verification.
- The four 5 MiB parts plus the tail totaled 20,971,643 bytes. SHA-256 of the source and the ordered decrypted receipts matched the independent reference 32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e.

These checks cover Android recovery with injected provider responses. A separate live diagnostic tested signed direct PUTs of 5,244,216 and 179 encrypted bytes to the private project-cloud bucket. The pinned version decrypted to 5,243,003 bytes and matched the source digest. Cleanup confirmed no remaining versions or unfinished uploads at the test locator. The diagnostic was retired with HTTP 410. This scoped check excluded user authentication and quota commitment.

### Authenticated production check, 2026-12-16

A temporary account signed in and reserved 5,243,003 logical bytes. A local HTTP harness used the Android Java encryptor for two direct B2 parts, paused and resumed the transfer, and reconciled receipts. Reads were blocked before verification. The Windows worker verified the pinned version and the account was charged exactly the reserved bytes. The downloaded plaintext matched the source SHA-256. This exercised the live API independently of the Android UI.

Trash blocked new reads. The worker processed the permanent deletion request, checked that the exact B2 version was absent and released the quota. The envelope survived trash and was erased on confirmed purge. The test account was removed and the temporary provisioning endpoint retired with HTTP 410.

Check the timestamp and contents of %LOCALAPPDATA%/CloudSpace/worker.status alongside the scheduled task result and the latest worker_requests.used_at. A listening worker reports running. Its periodic claims should keep worker_requests.used_at current. The worker limits each control request to 45 seconds. The separate object stream can take longer.

### Android app against production, 2026-12-16

On an API 34 x86-64 emulator, the release app signed in with a temporary account and selected a 65 MiB synthetic file through the Android picker. Both runs used live Supabase and B2. The source SHA-256 was `f97de9c7c12a0c1d41a5b44d022de651d61c6d9aff3085dd242847934a0d34dd`.

- The first build delayed one PUT by 195 seconds against a 180-second signature. Android reported a socket exception before an HTTP status was available. The app obtained a fresh signature and B2 accepted part one.
- Pausing during part two preserved 33,554,432 bytes (49%). Resume waited on mobile data with Wi-Fi only enabled. After a full disconnect and Wi-Fi restoration, the app resumed part two.
- A force-stop interrupted that PUT. The app required a session retry after an offline launch. With connectivity restored it reconciled the first receipt and continued from part two.
- The second release build removed the delay and diagnostics. The queue displayed the Wi-Fi and offline waiting messages and continued automatically when Wi-Fi returned. Both uploads reached Complete with three receipts each. The verifier committed 68,157,440 bytes per run. Purge returned usage to zero after each run, and the temporary account and its sessions were removed.
