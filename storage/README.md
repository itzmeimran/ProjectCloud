# CloudSpace storage integration

The isolated branch targets the quota and verified_storage migrations and the account session's cloud_account RPC. Review storage/schema/envelopes.sql together with those changes before assigning a migration number. Keep uploads disabled until the service, verifier, scheduled cleanup and account integration are provisioned together.

## Android

Register Transfers.session in Application startup, including cold WorkManager starts. Supply the trusted HTTPS cloud-storage function URL and a fresh access token only when the requested UUID matches the active account. On sign-out pause that account's jobs and clear the adapter. The adapter must never log tokens, file keys or signed URLs. Set Transfers.maxConcurrent between 1 and 4. Each job transfers one part at a time. Different files can run concurrently.

Use modules/cloud-storage from the Android import flow. Enqueue one job per selected file after resolving the destination folder. Use stable seekable file URIs or ACTION_OPEN_DOCUMENT content URIs with persistable read permission. For downloads pass the committed item UUID as version. Persist the returned job ID or restore IDs with list(account). Display done and total as logical bytes, speed as bytes per second and etaSeconds as an estimate. Only open the app-private path on complete. Manual commands use pause, resume, retry and cancel. A failed or expired remote reservation needs a fresh enqueue. Pauses retain the server's existing 24 hour expiry.

WorkManager schedules bounded part requests, subject to OS stops, backoff and constraints. Wi-Fi jobs also require an unmetered network. The initial and final SHA-256 scans read the file sequentially in one worker each. A stop during a scan restarts that scan. After an interrupted PUT the worker checks provider receipts before retrying. It encrypts a missing part with a fresh Tink stream. A download retry truncates any uncommitted tail before writing. Private staging contains authenticated plaintext and needs space for the eventual download. No keys, tokens or signed URLs enter job records.

## Key custody and recovery

For the initial small deployment use randomly generated 32-byte roots held as backend secrets. CLOUD_STORAGE_ROOTS maps immutable key IDs to base64 roots. CLOUD_STORAGE_ACTIVE_KEY selects the current ID. Restrict deploy and secret access to trusted operators. This approach avoids a new fixed service fee but gives the function and verifier runtime access to wrapping material. A managed KMS offers stronger independent authorization and auditing at additional cost. Obtain approval before provisioning it.

Store two independently protected encrypted offline copies of all root revisions under separate custody. Back up the envelope, object version, layout, source digest and owner mapping together. Test recovery against a pinned known object in an isolated environment. For rotation install both roots, change the active ID and repeat the rotate worker until no old envelopes remain. Retain old roots for the database backup retention period. Compromised file keys require new ciphertext and a new version.

## Server

Provide a private TLS database connection in CLOUD_STORAGE_DATABASE_URL with the ability to assume service_role, project Auth settings and the existing B2_KEY_ID and B2_APPLICATION_KEY secrets. Use a dedicated worker host with Java 21, Tink 1.20.0 and compiled EncryptedPart and VerifyObject on CLOUD_VERIFIER_CLASSPATH. Run storage/worker/run.ts from a trusted scheduler in verify, expire and cleanup modes. Each invocation selects one job. Monitor repeated failures and pending queue age. The worker independently authenticates each stream and compares the full SHA-256 before finish. Budget for the extra B2 read. The Edge handler carries metadata and scoped leases only.

Privileged access remains gated pending a separate content-review role, fresh AAL2, independently approved case and reason, exact version scope, one-use expiry and an external append-only audit sink. Require a durable authorization event before backend unwrap and a result event after viewing. Permit plaintext only in a controlled review session. Quota administration grants no content access. The current read action requires ownership or an active named share.

## Focused verification

Run node --test storage/tests/format.test.mjs. Compile the native EncryptedPart.java, storage/worker/VerifyObject.java and storage/tests/StreamCheck.java together with Tink 1.20.0. Run app.cloudspace.storage.StreamCheck with 10737418241 as its argument and a 96 MiB heap. The test pipes synthetic plaintext through encrypted parts into a separate verifier process and compares the digest. No B2 credentials are needed.

### Android queue verification, 16 December 2026

A disposable API 34 x86_64 emulator ran a debug app built from this module's queue, WorkManager worker, transport and Tink sources. A test Application supplied synthetic HTTPS responses in-process and held individual parts until released. Android provided real filesystem persistence, process launches, connectivity changes and WorkManager scheduling. The test bypassed the Expo UI, production account adapter and hosted services.

- A five-part Wi-Fi-only download paused after 5,242,880 bytes. Force-stop and cold launch preserved the pause through Wi-Fi restoration. Explicit resume retried part two.
- WorkManager stopped pending work when connectivity disappeared. It retried after Wi-Fi returned. Switching from Wi-Fi to mobile data stopped part three. A second force-stop and cold launch on mobile retained 10,485,760 bytes. Restoring Wi-Fi automatically restarted part three.
- Manual pause during part four held 15,728,640 bytes even after the fixture released the remaining parts. Resume completed the file. The final 20,971,643 bytes matched the independently computed SHA-256 of the synthetic zero-filled source, 85fc58548ad9e03d3c39a077fcae093058b4648459085554c57c5692a6119a6e.

The test explicitly relaunched the app after each force-stop. Live B2 transport, device reboot and physical-device behavior remain unverified.

### Multipart upload recovery on Android 14, 16 December 2026

The isolated debug app used the worktree worker and native transport with a synthetic HTTPS handler. Android supplied WorkManager, file I/O, Wi-Fi and mobile connectivity, and process lifecycle. The handler simulated authorization, expiry, multipart receipts and completion, decrypted each part and rejected duplicate acceptance.

- Paused after the reservation was saved remotely but before the reply. Resume reactivated the same session and repeated the idempotent reserve.
- An expired first part URL returned HTTP 403. WorkManager retried with a new URL and the fixture accepted the first part once.
- Pausing during part two retained 5,242,880 committed bytes across a switch to mobile. Explicit resume continued the same upload.
- Force-stopped the app after the fixture accepted part three and before the PUT response. The relaunched worker restored the 10 MiB checkpoint, reconciled parts 1–3 and advanced directly to part four.
- A switch from Wi-Fi to mobile stopped part four. After loss of connectivity and Wi-Fi restoration, the worker automatically retried the missing part, sent the final 123 bytes, and reached complete after verification.
- The four 5 MiB parts plus the tail totaled 20,971,643 bytes. SHA-256 of the source and the ordered decrypted receipts matched the independent reference 32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e.

These checks cover Android recovery with injected provider responses. Real B2 URL signing, multipart API behavior, hosted verification and quota transactions still require staging.
