# File management implementation and verification

## Delivered and tested

| Area | Local evidence |
| --- | --- |
| Folder and file operations | Synthetic PostgreSQL tests created nested folders, copied folder metadata, rejected duplicate names and cycles, renamed and moved a 10,000,000,000-byte file and compared its complete object mapping before and after. No provider or file payload was present in the harness. |
| Bulk consistency and quota | Unauthorized mixed selections rolled back. A folder copy encountering a file rolled back. Two PostgreSQL 17.12 connections exercised competing opposite moves and competing 60 GB reservations against a 100 GB quota. |
| Browse and access | Tests queried 1,500 synthetic documents, bounded page size and deep offsets, ascending and descending names, literal wildcard characters, file type, case-insensitive search, favorites, recent access, breadcrumbs and aggregate size. A named recipient grant exposed the authorized item until expiry. A revoked session lost access. |
| Trash | Tests covered nested and independently trashed items, restoration conflicts, fallback to root, repeated permanent deletion, queued-state visibility, preserved file size and mapping, and denied restore after a purge request. |
| Android client boundary | Twelve Node test cases passed on main. One uses a native queue double to check account and destination mapping, download UUID, progress and partial acceptance when a later enqueue fails. The existing local model and session tests also passed. |
| Compilation | TypeScript compiled the integrated app with `--noEmit`. Both Android storage and media modules compiled on main with `-PnewArchEnabled=false` and the shared native session. |

## Reproduction

From this worktree, run the following commands with the existing app dependencies installed. The PostgreSQL harnesses require the isolated dependencies described in the project's database architecture notes. The native race harness uses the Windows embedded PostgreSQL distribution. All database fixtures are synthetic.

```powershell
node node_modules/typescript/bin/tsc --noEmit
node node_modules/tsx/dist/cli.mjs --test tests/*.test.ts
$env:NODE_PATH = Join-Path $env:TEMP 'cloudspace-audit-pg/node_modules'
node supabase/tests/run.cjs
node supabase/tests/concurrency.cjs
```

## Android and storage checks on main

The Kotlin storage round-trip harness passed encrypted part reads, cross-part seeking, renewal, retry, revocation, tamper rejection, thumbnail accounting and preservation of the original. Both database harnesses also passed with the storage release worktree’s proposed file, media, encrypted storage and media integration migrations substituted locally. No hosted database was modified.

## Secure-storage integration run

The emulator results below refer to the isolated integration checkout before main adopted the shared playback and transfer session. The local integration checkout includes the Android module, storage function, worker and private envelope migration. Both PostgreSQL harnesses applied the envelope schema. On main they read supabase/migrations/20261216061733_encrypted_storage.sql directly. The file test reserves and finalizes a synthetic encrypted upload, renames, moves, trashes and restores it, and checks the same locator, version and envelope key ID. Client tests covered restoration from native jobs and filtering a foreign account. Both storage format tests passed.

The default Windows new-architecture build failed in Ninja because the generated Safe Area Context C++ object path exceeded 260 characters. Shortening the CMake object path setting did not fix this. The x86_64 debug APK compiled and installed with the one-build override `-PnewArchEnabled=false`. The checked-in app retains its existing architecture settings.

A disposable API 34 x86_64 emulator ran a separate Android fixture compiled from the integration checkout's worker, transport and encryption sources. Its in-process HTTPS handler captured five encrypted parts and served them back to the download worker. Both files measured 20,971,643 bytes and produced SHA-256 `32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e`. An initial duplicate launch interfered with the fixture's sequential read counter. A clean single-download run completed and matched the source. No B2 requests or hosted verification occurred.

The app APK was tested separately with a disposable JS entry substituting a synthetic account and routing RPCs to loopback PGlite. Android launched React Native, fetched cloud_account and made three home-page cloud_browse calls. The emulator disconnected during interaction. The normal Expo entry is restored.

## Independent copy and permanent deletion

- Disposable SQL tests covered overlapping folder and file selections, conflicts, cycles, foreign ownership, quota rejection, independent reservations and preservation of the copy after removing the original. A wrong receipt preserved quota. A successful retry released exactly 1,024 logical bytes, removed the envelope, queued thumbnail cleanup and drained the empty parent.
- A signed worker test with an injected storage provider rejected an invalid signature, withheld the database receipt after provider failure and submitted it on retry.
- The Kotlin/JVM Tink harness decrypted an independently re-encrypted part, rejected the old key and identical context, and rejected damaged input.
- Run `tests/android/run-copy-smoke.ps1 -Serial emulator-5586` against a disposable emulator with ANDROID_HOME set and the Gradle dependencies cached. It clears only the test package and uses an in-process HTTPS fixture.

### Android interrupted transfers, 2026-12-16

An API 34 x86_64 emulator ran the native WorkManager queue with synthetic HTTPS requests. The compiled transfer, worker, transport, layout and encryption sources matched the checkout byte for byte. The fixture used one stable content key per version and served the requested encrypted byte range on each read. The APK was built offline in a cached Gradle project and the PowerShell test driver ran against that APK.

The earlier disconnect left a zero-byte source-ID file in the synthetic provider. Restoring the provider's source ID from its saved version allowed the existing copy job to complete without a new enqueue. The following independent run started with cleared fixture data and required no manual repairs.

| Stage | Verified result |
| --- | --- |
| Upload | Five parts totaling 20,971,643 bytes reached verified completion. |
| Copy | Android force-stopped the fixture after the third PUT was accepted, with the local checkpoint at 10,485,760 bytes and the response pending. After relaunch, the worker reconciled receipts 1–3 and continued at part 4. The copy had a new version, key and ciphertext. |
| Download | The fixture was force-stopped with two parts committed and an uncommitted tail on disk. The observed GET sequence was 1, 2, 3, restart, 3, 4, 5. Only the final content and job record remained. |
| Integrity | Independent device-side SHA-256 checks of the source and completed download both returned `32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e`. |

The controlled tests exercised process death and relaunch with a restored synthetic session. They did not exercise hosted authentication, provider credentials, a full-device reboot during a part, or app UI navigation. No production services were used for these tests.

## Remaining integration and verification

- Hosted Auth, PostgREST, B2 multipart signing, cold-start token renewal, production verifier and live provider copies were outside this Android fixture. Separate hosted checks are documented in storage/README.md. The memory-only session requires the app to re-establish a valid account before a cold worker can resume. Legacy cache migration and the sharing adapter remain open.
- File purge requests retain quota and locators until worker confirmation. Provider cleanup and thumbnail removal still need a staging run. Retention scheduling and the proposed 30-day setting await approval.
- Paging was tested for correctness. Production query plans, deep-offset latency, substring index use, backfill lock time and throughput still need measurements with representative staging data. The optional trigram index is created when PostgreSQL supplies the extension.
- Existing diagnostic, account and storage branches retain their own release gates. Production access in this session was limited to a read-only policy catalog query.

## User storage namespace integration, 2026-12-16

Local main included media verification commit `d5120bb` after the requested starting commit `758eedc`. This change adds a forward migration, updates the provider cleanup and Android URL checks, and handles failed reservations and explicit retries. Existing file management RPCs, authorization, encrypted copy, media derivatives and quota accounting remain the integration points. No public endpoint or request field was added.

| Result | Test | Environment and evidence |
| --- | --- | --- |
| PASS | Namespace and legacy upgrade | Disposable PGlite applied the migration over an active legacy reservation. Its retry and verified completion used the original locator. New reservations for two users and an independent copy used the exact expected owner and file UUIDs. |
| PASS | File management and quota | Database assertions covered nested and empty folders, metadata, rename, move, copy, selection, bulk rollback, duplicate names, browse, sort, filter, trash, restore and provider-confirmed purge. A competing filename and a purged destination each failed verification and queued cleanup. The fixture checked the reservation balance. |
| PASS | Concurrent reservations and moves | Two connections to disposable PostgreSQL 17.12 competed for 60 GB each. The second waited and was rejected, leaving 60 GB reserved and 40 GB available. Opposite folder moves preserved the tree. Custom quota, cancellation and expiry tests also passed. |
| PASS | Storage Edge handler and access control | The real handler used migrated PGlite with simulated Auth and B2. Private cross-user reads, previews, part requests, cancellation and reservation reuse were denied. Owner and active recipient reads reached the signer. Expired shares and trashed items were denied. A synthetic MFA review required a second reviewer, logged redemption and success, and rejected replay. |
| PASS | Hosted RLS catalog | Read-only catalog inspection confirmed RLS and no authenticated table-level insert, update or delete grants on items, objects, transfers, uploads, envelopes and media derivatives. |
| PASS | Provider adapter and media service | Three Deno tests with simulated providers covered exact keys, version-specific purge, neighbor preservation, thumbnail isolation, derivative authorization and budget. A separate media schema regression passed. |
| PASS | Client regression and compilation | All 15 Node client and encryption-format tests passed. TypeScript and the integrated Android storage and media Kotlin modules compiled. |
| PASS | Native media reads | The JVM Tink suite passed scoped range reads, seeks, renewal, retry, tamper rejection, thumbnail accounting and independent copy checks. |
| PASS | Android transfer recovery | A disposable fixture on emulator-5596 used real WorkManager, native encryption and in-process HTTPS. A failed upload retried under a fresh file UUID. Copy and download recovered from separate force-stops at a 10,485,760-byte checkpoint. The final 20,971,643-byte file had SHA-256 `32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e`. |
| BLOCKED | Live B2 inventory and scoped round trip | No independent bucket listing credential or isolated hosted target was available for this run. The existing hosted health probe writes temporary data. It was not invoked. |
| NOT TESTED | Production rollout, full app UI, full-device reboot and eight consecutive Android network failures | Android testing used the native transfer fixture and forced process stops. Production received only read-only database queries. |

At 10:09:55 UTC the hosted database contained zero committed file mappings and two upload ledger rows outside the new namespace. Counts changed during parallel work. These counts cannot establish which versions, incomplete uploads or untracked objects exist in B2. Keep legacy mappings intact and use the read-only reconciliation procedure in FILE_MANAGEMENT_ARCHITECTURE.md.

The first local Node invocation also selected a Deno-only test file. That invocation failed. Separate Node and Deno runs passed. The first updated emulator APK packaging attempt exhausted space on C:. Rebuilding in disposable storage on D: completed the full fixture. Local SQL and JVM harnesses that needed cached libraries or a loopback database ran with host access.

**Readiness.** Ready for isolated staging integration. Before production, verify the new prefix with two hosted test accounts, a real multipart upload, preview, copy, cancellation and provider-confirmed purge. Confirm the deployed verifier, cleanup worker and supported Android versions accept both locator generations before enabling the allocator. Retention scheduling continues to depend on a policy decision. Older cached data, session restoration and production-scale query latency retain the limits documented above.
