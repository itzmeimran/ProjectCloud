# ProjectCloud Android and backend audit · 24 December 2026

## Scope and evidence

Reviewed navigation and preview state, caching and pagination, offline behavior, Android transfer and backup paths, account and device locks, vault operations, sharing, and storage maintenance. Checked ProjectCloud through its Supabase MCP connection, including recent logs, grants, row policies, advisor findings, queues and deployed sources. This was a code and automated-test audit. Native device acceptance remains open.

## Changes and checks

| Area | Finding and outcome |
| --- | --- |
| Navigation | Home, Recent, Photos and Storage could lose content during a preview transition. Keep owned results visible while subscriptions are paused. A hook test verifies the Code Red folder and file remain visible, a quick return takes one browse and one breadcrumb request in total, and a lock or account change hides both. |
| Folder access | Backgrounding from a child screen skipped the guarded folder's lock listener. Guarded folders now listen while covered by a preview. |
| PDF and media | PDF page state now belongs to the current source, with loading and failure handled separately. Opening a utility preview clears the previous carousel. |
| Paging | A shared-access recheck could be dropped during an append. Coalesce it and recheck the loaded range. Filtered lists offer a way to continue when the loaded subset contains no visible match. |
| Search and Quick Access | Fetch favorite status and metadata in one invoker-rights call. Walk ancestors to a live root and hide stale search results. A synthetic SQL fixture returned only the visible parent and child, excluding a trashed subtree, another owner, a missing authorized parent and a cycle. The authenticated role without a session saw zero rows. |
| Storage and duplicates | Revalidate shortcut and inventory state after changes. Bind removal confirmation to the reviewed duplicate scan. Evict removed photos from the same caches used for ordinary Trash operations. Show an offline message when the inventory cannot load. |
| Automatic backup | Replace the full cloud ID scan with checks of distinct completed backup IDs in batches of 2,000. A test covers duplicates, cancellation and incomplete responses. A failed lookup does not mark files missing. |
| Private Vault | Discard pending delete and export confirmations when the vault closes. Scope sensitive state to the unlocked account. Commit the tombstone before retiring the encrypted object. A cloud job leases and retries cleanup. Synthetic tests cover a failed provider call, retry and acknowledgement. |
| Cloud verification | The service role lacked UPDATE on verification_checkpoint. Verified the missing grant, added column-level access and verified it live. The regular Android staged upload path uses its own per-part checks. |
| Database | Enabled RLS on three private path-maintenance tables after checking the existing worker roles and grants. All ordinary tables in public and cloud_private now have RLS enabled. |

## Release evidence

- The initial app run had three failing tests. Updated the 30-day calendar expectation, exercised the hosted purge job and kept external claim rejection covered, and isolated the Deno verifier dependency in the Node reservation fixture.
- Final runs passed 131 Node app and integration tests, 19 Deno storage tests and two storage-format tests. TypeScript, Expo lint and Deno checks passed. Metro served the Android JavaScript bundle with HTTP 200.
- ProjectCloud MCP applied 20261224075033_durable_vault_cleanup and 20261224075515_visible_library_shortcuts. The local versions match the hosted migration history.
- The cloud-storage function is active at v23 with JWT verification enabled. All 15 source files matched the deployment. Five scheduled HTTP responses sampled from 07:52 through 07:56 UTC contained verifier results and returned 200. The verification, vault cleanup and ordinary upload cleanup queues were empty at inspection. The Windows verifier stayed disabled.
- Logs for v23 showed 14 HTTP 200 responses at inspection. Older versions had failed calls, including permission denials and timeouts. These observations do not establish a before-and-after latency or traffic improvement. No live user data was deleted for testing.

## Outstanding review and device checks

Supabase health advisors returned no findings. The following require separate configuration or operational review.

- [Leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) is disabled. ProjectCloud MCP has no Auth configuration setter.
- [pg_net in public](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public) is marked non-relocatable. The live cleanup schedule uses this extension. It was left installed.
- [22 authenticated security-definer functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) remain callable. Their presence is a review flag. Do not revoke app RPC access wholesale. [Private RLS tables without client policies](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) remain closed to client access. [Unused indexes](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index) need a representative usage period before removal.

No physical phone was connected. The existing read-only emulator had release 0.1.0 without an Expo dev client, so it could not exercise these edits. No APK was built or installed. On a compatible development client, check quick and slow photo previews, PDF retry and rotation, guard re-lock when backgrounding from preview, vault timeout with a prompt open, biometric prompts, screenshot blocking, loss of connectivity, large mixed transfers, and recovery on a second device. Verify a fresh upload with the PC powered off using an installed standalone client. No live recovery key, destructive account operation or real user file was used in the fixtures.
