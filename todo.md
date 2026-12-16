# CloudSpace next-session handoff

**16 December 2026 · ProjectCloud · Supabase project `eoneamhdbajbgvetxdav`**

**Authentication review: 9 of 14 requirements tested, 2 awaiting native Android tests and 3 partially implemented.** Production sign-off remains open. Continue with **section 2** while keeping the existing design and production uploads off.

## Verified baseline

- [x] All four [migrations](supabase/migrations) are recorded live. Do not replay `20261215150704_project_cloud_workspace`, `20261216031643_quota`, `20261216031703_verified_storage` or `20261216035959_account_security`.
- [x] One existing Auth user has a profile with 100,000,000,000 bytes assigned and available. The signup trigger is enabled. New registrations default to 100 GB decimal. No quota admin is assigned. Changing the future default leaves existing assignments alone.
- [x] The database has quota reports, audited administrative changes, threshold notifications, reservations, upload checkpoints, verification and purge routines. The SQL relies on a trusted worker for physical object evidence. It does not contact B2.
- [x] The small B2 diagnostic passed seven checks, including cleanup of versions and markers. The only deployed Edge Function is the disabled `storage-health-check` v12 HTTP 410 stub. Leave it disabled.
- [x] Offline authorization and type checks passed. In two local PostgreSQL 17.12 sessions, one of two competing 60 GB reservations succeeded against 100 GB. Hosted signup, real device transfers and large files still need testing.

Read [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) for the architecture and test commands. The audit snapshot and [catalog](docs/database-catalog.md) describe the **pre-migration** state. Refresh [live.ts](supabase/types/live.ts) for the new account RPCs before relying on generated types. Keep private SQL types on the server. Check the working tree before editing and preserve existing changes.

## 1. Authentication and account security

See [AUTHENTICATION_ARCHITECTURE.md](AUTHENTICATION_ARCHITECTURE.md) for configuration, invitation SQL, recovery procedures and test results.

### Implemented and tested (9)

- [x] Registration creates exactly one profile.
- [x] The default allocation is 100 GB (100,000,000,000 bytes).
- [x] Registration creates default preferences in the same transaction.
- [x] New accounts receive standard access, even when signup metadata claims administrator privileges.
- [x] Direct quota and role changes are denied.
- [x] Privileged quota changes require administrator membership and recent TOTP at AAL2. Tests rejected missing and stale MFA and confirmed audit logging.
- [x] Isolated Supabase Auth verified TOTP enrollment, invalid-code rejection, login challenge and factor removal.
- [x] Password reset and subsequent login passed with a local mail catcher.
- [x] The signup API rejected an uninvited request and consumed a valid invitation. Hosted registration remains invitation-only.

Hosted checks confirmed email confirmation, TOTP and seven restrictive policies. TypeScript, focused lint and SDK session tests passed after the authentication fixes. The previous Android release build predates the latest edits.

### Implemented but untested on Android (2)

Rebuild the latest app on a dedicated test device. The SDK tests used simulated storage and prompts.

- [ ] Verify Keystore-backed token persistence, process restart, refresh, logout and token removal.
- [ ] Verify fingerprint unlock, cancellation, device PIN fallback, cold start and immediate, one-minute and five-minute lock settings.

### Partially implemented (3)

- [ ] **Lost authenticator recovery.** The login and reset screens provide guidance. Run the owner-assisted identity check, session revocation, factor removal and re-enrollment procedure end to end.
- [ ] **Cross-user authorization.** Database isolation tests passed for profiles, preferences, files and transfers. Confirm two-user B2 signing, reads and revocation using the parallel storage team's results.
- [ ] **Logout cleanup.** SDK tests confirmed session removal, in-memory reset, cleanup of legacy identity fields, notices and completed transfer history, and account isolation. Inspect native caches after logout and revocation. Confirm temporary file cleanup with the storage team. Preserve local library data and unfinished transfers.

### Deferred until an email provider is configured

- [ ] Configure custom SMTP and verify sender and delivery limits.
- [ ] Publish both [email code templates](supabase/templates). Hosted emails currently contain links. Verify signup and recovery OTP delivery, resend and expiry in the Android code-entry flow.
- [ ] Confirm the owner's address and test family email invitations outside the Supabase team. The invitation SQL authorizes signup only.

### Other release checks

- [ ] Review redirect allowlists, secure email and password changes, rate limits and leaked-password protection (flagged as disabled).
- [ ] Verify hosted signup, recovery, QR enrollment, MFA login, quota display, account switching and logout with isolated accounts. Check denial for unverified and revoked sessions.
- [ ] Verify profile edits, email and password changes, sign-out of other sessions and deletion requests on Android. Account offboarding is tracked in section 3.
- [ ] Complete the storage breakdown for reserved bytes, trash and utilization, plus empty, error and over-quota states. Keep simulated transfers and sharing isolated from live storage.

## 2. Trusted services and quota administration

- [x] Bound quota changes to the verified caller through `cloud_set_quota`. Enforced administrator membership, AAL2, recent TOTP, self-assignment denial and audit history.
- [ ] Extend the authenticated backend to the remaining trusted operations using parameterized SQL and least privilege.

- [ ] Have the owner identify the first quota administrator before provisioning. Never promote the existing user automatically. Implement user search, usage filters, individual presets/custom limits, future default changes, required reasons and history. Check self-assignment denial and cooldowns at 75%, 90% and 100%.
- [ ] Connect account preferences, notifications, folders, metadata, favorites and recents. Respect ownership, nested trash, cycle prevention and restore conflicts. Add a safe empty-folder removal path. Keep downloads and deletion available to over-quota users.

## 3. File storage and recovery

- [ ] Choose KMS and a reviewed streaming authenticated encryption format before storing real content. Design per-version wrapped keys, authenticated manifests, rotation, recovery and separately authorized, audited administrative decryption. Never persist plaintext keys. SSE-B2 alone does not fulfill this requirement.
- [ ] Implement reservation before signing, server-generated keys, short-lived part URLs, direct device-to-B2 encrypted transfers and authorized downloads. Keep B2 and service credentials server-side. Never proxy large payloads through Edge Functions.
- [ ] Replace simulated progress with durable multipart checkpoints and reconciliation. Handle pause, restart, offline recovery, retry, cancellation, expiry, folder groups and duplicate requests without reserving twice.
- [ ] Build the verifier for key, version, measured size, logical size and integrity before calling finish. Implement abort, orphan quarantine, failed-upload cleanup, verified permanent deletion and account offboarding. Trash stays charged until physical purge is confirmed.
- [ ] Implement named sharing, folder inheritance, revocation, expiring token-digest links and permission checks for metadata, previews, download URLs and decryption. Decide whether user-facing version history is required.

## 4. Release gates

- [ ] Reconcile actual provider inventory and spending separately from user quotas. Add a concurrency-safe platform budget, alerts and automatic suspension when inventory is stale or limits are reached.
- [ ] Test on staging with synthetic data and a dedicated prefix. Cover multipart files over 10 GB, interrupted transfers, tampering, late responses, quota reductions during upload, duplicate completions, failed deletion, expired sharing and recovery. Check existing screens against the [visual review](docs/design-review/audit.md).
- [ ] Keep `cloud_private.settings.uploads_enabled = false` in production until the signer, verifier, encryption, cleanup, budget controls and staging checks are ready and rollout is authorized.

The latest rollout approval covered the invitation-only account security migration. Submit any new live migrations for review. Billing, subscriptions, automated moderation and visual redesign are outside this phase.
