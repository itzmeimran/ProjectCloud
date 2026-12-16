# CloudSpace database architecture and review

**16 December 2026 · ProjectCloud · PostgreSQL 17.12 · both approved migrations applied**

Live verification after both migrations found the same one Auth user, now with one profile, 100000000000 bytes assigned and available, and zero committed or reserved. The signup and offboarding triggers are enabled. The signup default is 100 GB. Upload authorization remains off and no quota administrators are assigned. The public types have been regenerated from production.

## Pre-migration audit snapshot

Keep the eight existing tables. The immediate issue is provisioning. At inspection there was **one Auth user, zero profiles, zero items, zero object mappings and zero transfers**. A column default does nothing until something inserts a profile. There is no signup trigger today. The account count says nothing about the contents of the B2 bucket.

The client is still a demo. Do not switch real users to its local sign-in, plan picker or simulated transfer completion. The proposed SQL prepares the database boundary. It does not connect the app, issue URLs, verify bytes, start workers or enable uploads. **No hosted DDL, data changes, Auth changes or Edge deployments were made for this audit.**

## Evidence and scope

- Queried the linked project `eoneamhdbajbgvetxdav` via Supabase metadata, advisors and read-only PostgreSQL catalogs. [Catalog evidence](docs/database-catalog.md) lists all 50 columns, defaults, column grants, 39 validated constraints, 19 indexes, relation ACLs and seven policies. Count queries returned aggregates only.
- The live migration list has one entry, [20261215150704_project_cloud_workspace](supabase/migrations/20261215150704_project_cloud_workspace.sql). Its eight relations, tree trigger and policies correspond to the catalog. The managed DDL event trigger is additional. No application functions named `cloud_*` appeared in other schemas. No context-only export was executed.
- [Generated live public types](supabase/types/live.ts) come from the project generator. The public Functions map is empty. The two public routines return trigger types. There is no ordinary public application RPC or public view. [Proposed types](supabase/types/proposed.ts) use the offline catalog for fields and preserve the generator's unchanged relationships and helpers. No change to the app's TS include paths.
- The public Auth settings endpoint returned HTTP 200 with email enabled, signup open and mail/phone auto-confirm false. Auth identities, sessions and MFA factor tables exist. The security advisor reports leaked-password protection disabled. Verify provider dashboard settings, redirects, rate limits, SMTP delivery, MFA enrollment/challenge, factor recovery, JWT lifetime and session revocation in staging. Existence of MFA tables does not establish enforced MFA.
- The only hosted Edge Function is `storage-health-check` v12. Deployment status ACTIVE refers to the stub. JWT checking is enabled and its entire handler returns HTTP 410. The earlier signed run passed bucket listing, version preflight, upload, download, byte comparison, version deletion and no remaining versions/markers. It tested a small object only. The local diagnostic defaults to an empty developer public key. No B2, service-role or Supabase integration references were found in the inspected client code. The diagnostic reads secrets from Edge environment variables. Secret inventory, build artifacts outside this checkout, historical leaks and provider IAM were not independently audited.
- Compared the [Open Design handoff](design-reference/index/DESIGN-HANDOFF.md), its [captured page](design-reference/index/index.html), [standalone prototype](standalone-html/index.html), and [review captures](docs/design-review/index.html). The capture references external scripts. The standalone version includes link expiry, two-factor settings, queue retry, simulated speed and restore. [Workspace](src/services/workspace.ts) uses one local AsyncStorage snapshot, seeded signed-in state, mock recovery, a local plan and eight-point progress ticks. [Library rules](src/library/model.ts) use decimal capacity, subtree operations, retained trash and restore conflict handling. [Sharing](src/library/Sharing.tsx) keeps people and link changes on device. File and photo modes, offline copies, upload groups, devices and account settings have more UI state than the database represents. No frontend edits are proposed here.

## Actual entity relationships

Existing schema only. A line represents a foreign key, not a read permission. Each item can have zero or one parent, and a transfer can survive deletion with a null item.

```mermaid
erDiagram
    AUTH_USERS ||--o| CLOUD_PROFILES : user_id
    AUTH_USERS ||--o| CLOUD_PREFERENCES : user_id
    AUTH_USERS ||--o{ CLOUD_ITEMS : owner_id
    CLOUD_ITEMS o|--o{ CLOUD_ITEMS : "owner_id + parent_id"
    CLOUD_ITEMS ||--o| CLOUD_OBJECTS : item_id
    AUTH_USERS ||--o{ CLOUD_ITEM_STATE : user_id
    CLOUD_ITEMS ||--o{ CLOUD_ITEM_STATE : item_id
    CLOUD_ITEMS ||--o{ CLOUD_SHARES : "owner_id + item_id"
    AUTH_USERS ||--o{ CLOUD_SHARES : recipient_id
    AUTH_USERS ||--o{ CLOUD_TRANSFERS : user_id
    CLOUD_ITEMS o|--o{ CLOUD_TRANSFERS : item_id
    AUTH_USERS ||--o{ CLOUD_NOTIFICATIONS : user_id
```

The user ID is the profile/preference PK. Items use UUID PK plus unique (owner_id,id), objects use item_id PK plus unique (provider,object_key), state uses (user_id,item_id), grants use (owner_id,item_id,recipient_id), and jobs and inbox entries have UUID PKs. All FKs cascade on delete except transfer item_id, which uses SET NULL. Shares reference their owner through the composite item key. Owner and recipient must differ. The live sibling unique index treats null parents as equal and ignores trashed rows. The advisor reports eight unused indexes on a nearly empty project. Retain the child, trash, state, recent, recipient, job and inbox paths until representative plans are measured.

## Authorization findings

All eight tables are owned by postgres with RLS enabled and FORCE off. anon has no application table access. authenticated and anon lack BYPASSRLS, role creation, public schema CREATE and privileged memberships. authenticator is NOINHERIT and can switch API roles. service_role bypasses RLS and currently has broad table ACLs including TRUNCATE. postgres can bypass RLS. supabase_auth_admin is a separate login with role creation privileges. Protect server credentials and never pass arbitrary queries through these roles. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

| Table and policy | Effective authenticated operations | Boundary |
|---|---|---|
| profiles · own_profile | Read self, insert own ID/name, update name | No quota column writes or delete. No admin field. Proposal removes client insert after provisioning. |
| preferences · own_preferences | Read, insert, update self | No delete. Device-local preferences cannot confer privileges. |
| items · own_items | SELECT owned rows, including trash | No recipient metadata access, tree mutation or size edits by clients. |
| objects · no policy | None | Intentional deny. Keep advisor info finding. Never expose locators in client metadata APIs. |
| item_state · own_state | Own CRUD, writes require an owned item | Cannot favorite a shared item today. Existing reads check user only. |
| shares · visible_grants | Owner sees issued grants, recipient sees only unexpired or perpetual grants | No client writes. Expiry uses transaction time. No bearer link redemption or inherited folder rights. |
| transfers · own_transfers | Read own jobs | No client status updates. Nonnegative totals, progress in range and equality at completion are mandatory. |
| notifications · own_inbox | Read own, update read_at only | Cannot forge messages. |

**Release risks, in priority order**

1. **High — backend trust.** No direct private-row escalation was found for the API roles in the inspected rules. This does not verify production endpoints. service_role can currently write quotas, issue shares, pick keys and complete jobs without B2 proof. A transfer FK alone allows a different owner's item, and the object FK alone permits folders. Constrain the write surface, validate the authenticated subject on every call, derive keys server-side, and verify receipts independently. Downloads of shared files may legitimately reference another owner, so a blanket same-owner transfer FK would break sharing.
2. **High — deletion and accounting.** Deleting a user or folder can cascade away the only object locator while provider bytes persist. There is no durable deletion intent, quota reservation or storage verifier. Require cleanup before offboarding, retain charged rows until confirmed, and block uploads until workers exist.
3. **High — identity.** Local login and 2FA toggles have no security effect. Enable leaked-password protection where available, verify email delivery, use validated sessions and require fresh MFA for admin operations. Never trust editable user metadata. The demo's single snapshot must be isolated or discarded when real accounts are introduced.
4. **Medium — sharing and trash.** A grant may remain visible after trash. Owner visibility of expired grants is intentional. Resolve the entire ancestor chain, check active grant and permission, recipient, expiry, revocation and deletion state at list, download, preview, URL renewal and key release. Do not broaden own_items globally. Reject cross-owner moves, trashed ancestors and inherited editor re-sharing unless explicitly approved.
5. **Hardening — grants.** Both API roles have EXECUTE on the postgres-owned SECURITY DEFINER `rls_auto_enable()`. The advisor flags both. It returns event_trigger and the generated API has no ordinary RPC for it, so no exploitable RPC was demonstrated. It runs on ddl_command_end as `ensure_rls`, pins pg_catalog and catches failures. Revoke direct execution, retain the event trigger, and explicitly enable RLS. Default ACLs for new public tables include TRUNCATE, REFERENCES and TRIGGER for some creators. RLS cannot protect TRUNCATE. Revoke broad ACLs in the same transaction as each creation.
6. **Tree safety.** Existing `cloud_tree` runs before every insert/update. Invoker `cloud_check_tree()` has an empty search path and postgres-only EXECUTE. It locks per owner, walks live folder ancestors, checks cycles, fixes identity/kind and sets modified_at. Composite FK and self-check reinforce this. Preserve it. Validate concurrent opposite moves in staging, retry deadlocks, and process subtree restore parent-first. A folder trash timestamp does not propagate to children.

## Feature assessment before proposals

“Fully implemented” refers to the stated database control. Production UI integration is assessed separately.

| Requirement | Assessment | Evidence |
|---|---|---|
| Authentication and future 2FA | Partially implemented | Hosted email Auth exists. Client login and 2FA are simulated. |
| MFA enforcement and session security | Requires verification | Public settings cannot prove challenge and recovery policies. |
| Files and nested folders | Fully implemented | Unified item kind, composite parent FK, sibling index and tree trigger. |
| File metadata and storage mapping | Partially implemented | MIME, size and unique locator exist. No immutable version or verification timestamp. |
| Favorites and recents for owned files | Fully implemented | State PK, favorite, accessed_at, recent index, own_state. |
| File and folder sharing | Partially implemented | Direct viewer/editor grants exist. Metadata resolution, invitations and inheritance missing. |
| Expiring bearer links | Missing | Grant expiry is recipient-specific. No token digest or revocation record. |
| Trash and restore | Partially implemented | Timestamp/index and app logic exist. No server conflict or subtree workflow. |
| Automatic quota assignment | Partially implemented | 100 GB insert default. No auth trigger, one missing profile. |
| Atomic quota enforcement | Missing | No reserve/commit operations. |
| Storage usage tracking | Partially implemented | Size can be summed. No reservation ledger or provider reconciliation. |
| Quota administration, thresholds and audit | Missing | Quota and notification preference exist without controls. |
| File version history | Missing | One mapping per item. B2 retention cannot supply application history by itself. |
| Multipart uploads | Missing | No session or part receipts. |
| Resumable transfers | Missing | Progress has no durable provider checkpoint. |
| Automatic network recovery | Missing | Local ticks cannot reconcile provider state. |
| Pause, resume, retry and cancellation | Partially implemented | Status vocabulary and simulated controls, no durable behavior. |
| Files of 10 GB or larger | Requires verification | bigint supports size. No large mobile transfer demonstrated. |
| Application-managed encryption | Missing | SSE-B2 is provider encryption only. |
| Encryption key metadata | Missing | No wrapped key or authenticated format. |
| Authorized admin file access | Missing | Database service authority is not a scoped admin approval. |
| Admin access logs | Missing | No file-access event trail. |
| Orphan cleanup | Missing | No inventory comparison or quarantine job. |
| Incomplete multipart cleanup | Missing | No scheduled abort or deadline. |
| Reliable permanent deletion | Missing | Metadata cascades cannot confirm B2 deletion. |
| Platform budgets and spend limits | Missing | No provider inventory or spend gate. |

## Applied migration review

Supabase recorded the [quota migration](supabase/migrations/20261216031643_quota.sql) and [verified storage migration](supabase/migrations/20261216031703_verified_storage.sql) in that order. Both are one-time changes. Do not replay the proposals. The rollout guidance below records the original review plan. Remaining service and staging checks still apply.

### 1. Assignment, administration and reporting

- Keep `cloud_profiles.quota_bytes` as the authoritative assigned bigint. Move the existing 100000000000 default into a singleton settings row and reference it through a private default function. An AFTER INSERT trigger on auth.users inserts a neutral editable profile with ON CONFLICT DO NOTHING. Backfill only missing IDs under the same migration. Existing assignments are untouched. Registration means Auth row creation, even before confirmation. An insertion failure rolls back signup, so test Auth, imports and the backfill on staging first. Retain an anti-join monitor for missing profiles.
- New users start with **100 GB**. A default change applies to future inserts only. Individual presets in decimal bytes are 100 GB = 100000000000, 200 GB = 200000000000, 500 GB = 500000000000, 1 TB = 1000000000000 and 2 TB = 2000000000000. Accept any nonnegative bigint within the supported budget, using validated decimal strings at API boundaries. Never use floating-point GB calculations or unsafe JavaScript integers. Only percentages use numeric arithmetic.
- Bootstrap quota administrators by reviewed DBA action in `cloud_private.quota_admins`. None are seeded. Use a trusted, parameterized server SQL connection with the restricted service_role permissions. Keep cloud_private outside exposed schemas. RLS is on for private tables with default denial. No client grants. Definer functions use empty search paths and qualified relations. The trusted backend **must** verify JWT signature, issuer, audience, session, fresh AAL2 and account state and bind actor/subject from the verified identity. Never forward a body-supplied actor or make a generic SQL proxy. Database membership checks cannot authenticate a fabricated UUID from a compromised service credential. Consider dedicated worker roles before rollout.
- `set_quota(actor,subject,bytes,why,request)` takes a UUID idempotency key. Null subject means change the signup default. Reject self-assignment, missing membership, negative values and empty reasons. Serialize same-request retries and lock the target. The change and history entry commit together. A conflicting replay fails. `history(actor,subject)` returns administrator, user, previous/new amounts, reason, request and timestamp. These records have no cascading identity FKs. Initial provisioning is an assignment, not an administrator modification. Revoke service direct quota writes and protect log rows from client/service mutation. Database owners can still bypass ACLs. Export audit events to independently retained append-only storage for privileged tamper detection. Exclude keys, signed URLs and content from logs.
- `quota_report(actor,prefix,min_bytes,min_pct,after_user,page_size)` supports name/UUID prefix search, minimum committed bytes, percentage filter and UUID cursor pagination. Use over_limit for exact excess and an exact cross-multiplication for any enforcement. Display percentages are rounded. `thresholds` is operator-configurable and defaults to 75, 90 and 100. Only the highest new band emits. Downward moves re-arm the band. Identical messages have a 24-hour cooldown. Optional notices honor notify_storage. Full and exceeded warnings are mandatory in this proposal. The UI should show a persistent over-limit state even when a notification is suppressed.
- Changing a quota below occupancy never deletes files. Block new authorizations, stop renewals, retain access/download/delete, and reject pending completion if it would keep the account over limit. Release such reservations through failed cleanup. Zero quota means uploads should be disabled at the signer, and percent is undefined when quota is zero. Promotions and future plans can later supply time-bounded entitlement records with unique external event IDs and an audited recomputation of the effective profile quota. No payment logic.

### 2. Storage accounting and atomicity

| Quantity | Definition |
|---|---|
| Committed | Sum all owned non-folder logical sizes, including trash and files awaiting physical purge. Charge copies separately and shared content only to its owner. |
| Trash | Recursive distinct descendants of every trashed item, files only. A subset of committed. Restore changes no charge. |
| Reserved | Sum total_bytes once per queued/running/paused upload, including legacy active jobs. Downloads and multipart parts add nothing. |
| Available | max(0, assigned − committed − reserved). Over-limit uses a separate exact flag. |
| Utilization | 100 × (committed + reserved) / assigned. Show committed separately. Do not clamp overages to 100%. |
| Provider | Measure stored bytes, including authentication tags, ciphertext overhead, derivatives, previous versions, staged and unfinished uploads. Exclude system thumbnails, encryption overhead and retained older versions from the user's logical quota under this proposed policy. |

Use **READ COMMITTED**, one short transaction per operation. Each reservation, transfer transition, verification or purge takes the same owner profile [row lock](https://www.postgresql.org/docs/17/sql-select.html) before separate queries read usage. Admin changes lock the same profile. No network calls inside a lock. Two 60 GB requests against 100 GB cannot both reserve after the second transaction reads the first commit. The full declared logical size remains reserved during pause and partial progress. At finish, insert one item and one mapping, then mark the job complete in the same transaction. No double increment is possible. A duplicate success must match the version and length. A retry of a terminal failure needs a new transfer UUID after cleanup. Treat lock conflicts as retryable with the original request key. Direct database-owner writes bypass these conventions.

Derived totals avoid stale counters. The tradeoff is summing owner rows and recursive trash traversal. Benchmark high-cardinality accounts and admin filters before introducing a transactional summary plus reconciliation. Preserve the indexes until measured. The quota search uses a name prefix and UUID cursor, not unrestricted exposure of auth.users or email.

### 3. Platform safeguards

The two independent decisions are user entitlement and permission to consume provider capacity. `platform_usage` reports allocated, logical committed, reserved, known provider bytes, missing measurements and pending physical exposure including failed cleanup. A large total allocation does not itself spend money. `settings.uploads_enabled` starts **false** and gates reservations and renewals. Already issued URLs have a short residual lifetime.

Before enabling production, add a provider inventory snapshot with as-of time, actual stored versions and multipart bytes, reconciliation watermark, spend-to-date, forecast, byte ceiling and headroom. Under a separate locked budget row, allocate each transfer's worst-case stored bytes once against the reconciled baseline plus unreflected deltas. Move the hold into a measured delta at verification, retaining failed cleanup exposure until absence is confirmed. Retire deltas covered by the next consistent inventory without counting them twice. Lock owners before the budget row everywhere. Fail closed on stale inventory, limit or spending alarm. Pause issuance independently of downloads and cleanup. Monitor egress and request spend separately. This automatic budget controller is a design, not implemented by the manual switch.

## B2 transfer protocol

Provider inputs supplied by the project owner are the private project-cloud bucket in eu-central-003, SSE-B2, Object Lock off, seven-day previous-version retention and restricted read/write credentials. Keep all five B2 settings in backend secrets. No ListBuckets dependency. A provider lifecycle policy is not a user-facing version restore policy.

1. Verify the session, target folder chain, accepted file type, filename, quota, platform switch and size policy. Generate an opaque request UUID. Call `reserve` before signing. The database generates the locator and keeps it private. Use server-derived expected ciphertext size. The SQL checks the immediate parent at reservation and the full tree at finish. The signer must check the full path at issuance. Reject requests for new zero-byte objects while full to avoid metadata abuse, rate-limit empty files, and check object-count limits independently.
2. For large uploads initiate multipart server-side. Persist the upload ID once under a transfer lock. On ambiguous creation reconcile pending sessions by the unique object key and abort duplicates. Issue short-lived signed [UploadPart](https://www.backblaze.com/apidocs/s3-upload-part) requests bound to exact key, upload ID and part number. Bind headers and length where supported and independently verify sizes. Keep initiation, completion, abort, listing and deletion under server control. No bulk payloads through Edge Functions.
3. Start with 32 MiB parts and 2–3 in flight. A 10 GB decimal object requires 299 such parts before encryption overhead. Adjust for the encrypted length, provider minimum/maximum, device RAM and the 10,000 part ceiling. Stream from a stable local file, with bounded native buffers. Align encrypted segments where required. Use one transfer per file. Derive folder counts from child jobs and reuse the client group descriptor until cross-device group persistence is required.
4. Persist confirmed part number, observed length and ETag under the composite PK after provider verification. Never trust a client-supplied ETag as integrity proof. Paginate ListParts on restart and reconcile before retrying. Renew only missing parts. Pause stops new authorizations. Back off with jitter on throttling, resume after connectivity and session checks, and restart with a new ID if the source fingerprint changes. The service must serialize part upserts and reject late writes after terminal state. The SQL exposes private checkpoint writes only to trusted code.
5. Check ordered part coverage, complete once, then verify the exact resulting B2 version, expected key, measured ciphertext length, authenticated manifest and logical length. Use an independent streaming verifier for untrusted clients when necessary. A HEAD length alone cannot prove integrity. Pass this evidence to `finish` only from the worker. Its boolean is a trust boundary, not a cryptographic verification engine. On a timed-out response reconcile before repeating completion. SQL failure after B2 success leaves the reservation and locator available to reconcile. Resolve name conflicts or mark failed and purge. Never allow direct overwrite by a reusable final-object URL.
6. Cancel or terminal failure via `progress`. An expiry worker must find active expired sessions, invoke failed progress, abort multipart and remove all unauthorized versions/markers under that exact session key. Recheck after outstanding signatures expire before calling `cleanup_done`. Track retries, last failure and escalation in the worker queue. A provider sweep must compare authorized prefixes against committed and staged mappings, quarantine unknown keys and preserve uncertain or pre-existing manual uploads for review. Never delete arbitrary bucket contents.
7. For permanent deletion call `purge` first without confirmation, stop access including restores while deleting_at is set, remove the specific B2 version, verify absence and then confirm the same version in SQL. Failure retains both mapping and charge. Delete descendants before empty folders. Account deletion is blocked until cleanup. Legacy mappings without verified version IDs require reconciliation. Implement a separate empty-folder removal and offboarding coordinator before shipping. Neither seven-day retention nor an unversioned DELETE proves absence. See [B2 DeleteObject](https://www.backblaze.com/apidocs/s3-delete-object).

## Encryption and permission evolution

CloudSpace will use application-managed encryption with authorized administrative recovery in addition to SSE-B2. **No plaintext DEKs or KEKs in SQL, object metadata, logs, analytics or local snapshots.** Do not claim zero knowledge or end-to-end secrecy from administrators.

- Use a reviewed streaming AEAD library such as [Tink Streaming AEAD](https://developers.google.com/tink/streaming-aead). Validate native and web format compatibility first. Generate fresh random key material per file version. A KMS-held wrapping key encrypts that material with immutable file/version/owner context. Persist only the wrapped key. Restrict unwrap and rewrap separately and audit both. Rotation normally rewraps the DEK. Compromise of a DEK requires a fresh encrypted version.
- Encrypt in bounded client/native streams before B2. Align provider parts to authenticated segments and bind immutable object and format identifiers as associated data. Check final segment, order, truncation, integrity and total logical size. Persist resumable ciphertext or use a vetted resumable format. Never reconstruct nonce state by hand. If resumption cannot be proved safe, abort and restart with new key material. Process authenticated ranges before rendering previews. Do not buffer 10 GB in JavaScript.
- When the format is selected, extend cloud_objects with a versioned encryption format, wrapped DEK bytea, KMS key reference and revision, segment size, manifest integrity information and immutable context ID. Require a complete set for encrypted writes and reject downgrade. Stage the same envelope with the upload until finalization. The proposed stored_bytes and b2_version already separate physical size and identity from logical size. Add a version child table keyed by item and revision only if user history is approved. Move per-version fields there without keeping two authoritative current locators. Key rotation must remain possible for retained versions.
- Create a distinct private file-access role, time-limited approvals bound to case, scope, actor and reason, and an append-only access event stream containing request ID, item/version, action, decision, timestamp and KMS correlation ID. Require step-up MFA and independent approval before privileged decrypt. Write an authorization event before unwrap and a result afterward. Fail closed on audit or KMS failure. Quota admins have **no** automatic content entitlement.
- Keep cloud_shares for named users. For bearer links add a token-digest relation only when link redemption is implemented, with composite owner/item FK, expiration, revocation, scope and unique digest. Use random high-entropy opaque tokens, rate limiting and server-side redemption. No raw token storage. A viewer cannot edit or reshare. Authorize least privilege on every access, including shared folder descendants. Cap signed URL lifetime by remaining grant time and account for the unavoidable pre-expiry window on issued capabilities. No per-user key disclosure in a link. Decide how to handle invitations to unregistered addresses before adding invitation state.

## Verification and rollout

[Offline test runner](supabase/tests/run.cjs) creates synthetic roles, minimal auth.users and auth.uid(), and a placeholder event trigger function in an empty in-memory database. It applies the actual repository baseline, adds a pre-existing Auth identity, applies the proposals in order and runs [authorization assertions](supabase/tests/authorization.sql). [Type generation](supabase/tests/types.cjs) inspects this proposed schema. It supports additive public columns only. Use the Supabase generator again after an approved staging migration. Never copy the private adapter into the frontend.

Reproduce from the repository root in PowerShell with temporary dependencies outside the app. The concurrency harness uses a fresh random local port, generated password and isolated synthetic data directory on Windows. It stops its own database at the end. No connection to the project is required.

```powershell
$d = Join-Path $env:TEMP 'cloudspace-audit-pg'
npm.cmd install --prefix $d --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14
$env:NODE_PATH = Join-Path $d 'node_modules'
node supabase/tests/run.cjs --generate
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck supabase/types/live.ts supabase/types/proposed.ts
npm.cmd install --prefix $d --ignore-scripts --no-audit --no-fund @embedded-postgres/windows-x64@17.12.0-beta.19 pg@8
node supabase/tests/concurrency.cjs
```

**Observed locally.** The in-memory migration and role assertions passed. They cover default/backfill isolation, self and non-admin denial, append-only history, idempotent quota and folder changes, cross-owner and non-folder parents, cycles, expired grants, owner-only metadata, anonymous denial, transfer bounds, service write restrictions, alerts, paused reservations, successful retries, trash/restore, reduced quotas, wrong deletion receipts, oversized uploads, cancellation, expired job release and offboarding protection. Both type files passed strict tsc. These tests use simulated verification receipts. They cannot prove B2 integrity or hosted Auth behavior.

**Observed concurrency test.** [Two-session harness](supabase/tests/concurrency.cjs) passed on isolated PostgreSQL 17.12 for Windows. It reran the role assertions, then used two separate service_role connections against the same synthetic 100 GB profile. PostgreSQL reported the second session blocked by the first via pg_blocking_pids. After the first 60 GB reservation committed, the second 60 GB reservation failed the quota check. Final reserved = 60000000000 bytes, available = 40000000000 bytes. The temporary server was stopped. This tests one contention scenario, not throughput or the hosted environment.

### Recommended sequence and release gates

1. **Review first.** Confirm proposed charging policy, alert preferences, zero-byte behavior, admin separation and over-limit semantics. Keep uploads disabled. Test a backup restore and inspect ACL drift. The current migration owner has TRIGGER and SELECT on auth.users and owns the DDL event routine. Recheck before promotion.
2. **Staging identity and quotas.** After approval, run the proposals in a disposable Supabase environment with real platform default grants, role switching, pre-existing users, signups and edited display names. Confirm anti-join returns zero and assigned quotas remain unchanged. Verify signup failure recovery, user deletion, authenticated REST and RPC denials, JWT expiry, admin impersonation denial, reason retention and search pagination. Review role grants and re-run advisors. Validate staging types against the generated preview.
3. **Storage services.** Implement the narrow authenticated API and separate verifier, cleanup, inventory and offboarding workers. Never expose private SQL as a generic RPC. Add bounded retries and leases. Reconcile legacy rows first. Test same-key replay, simultaneous reserve versus downgrade, pause versus completion, opposite moves, restore collisions, spoofed receipts and double-purge. Ensure owner locking remains in place on every future file creation, replacement and copy.
4. **Encryption and resilience.** Choose the audited format and KMS, implement authenticated previews and recovery, and test tampering, truncation, rotation, audited emergency access, failed and late B2 responses, expired URLs, connection loss, phone reboot, 10+ GB and zero-byte files. Test provider throttling and orphan cleanup with synthetic data in a restricted test prefix. Confirm automatic platform budget suspension before enabling issuance. No production user content before these gates.
5. **Sharing and rollout.** Verify recipient isolation, expiry, folder moves, trash, revocation races and link redemption, then stage a small rollout with telemetry. Recheck Auth and RLS after any grant changes. Scope excludes billing, subscriptions, moderation and UI redesign.

**Recovery.** Transaction failures roll back that migration. After commit, stop new authorizations, drain or quarantine pending transfers, retain mappings, history and reservations, and use a reviewed forward fix. For a provisioning incident, restore the prior constant default and controlled provisioning path before disabling the failing trigger. Never replay the base schema or restore database metadata without reconciling external B2 state.
