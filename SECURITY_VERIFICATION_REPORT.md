# Security verification

The disposable SQL harness exercised owner and session checks, quota reservations, file operations and media access with simulated provider signing. The PostgreSQL 17.12 concurrency harness blocked the second competing 60 GB reservation and rejected opposite folder moves that would create a cycle. The native JVM fixture refused altered ciphertext, invalid ranges, wrong-key copies and revoked reads. The Windows recovery drill rejected a wrong archive passphrase. The session harness covers account isolation, search deletion, lock, MFA and logout.

The new namespace checks reject foreign-owner sources before provider copy and constrain Android URLs to the configured HTTPS host and bucket. The hosted aggregate found 24/24 mapped objects in the corresponding owner's namespace. Provider-only orphan inventory remains open. Legacy unscoped locators require trusted database binding and pinned version authorization.

Hosted advisors still report policy-free RLS tables, authenticated SECURITY DEFINER execution and disabled leaked-password protection. Policy-free tables may intentionally deny clients. Audit each relation's grants and each function's fixed search_path, EXECUTE grants, subject derivation and owner checks before changing access. Local denial tests cover a subset. Enabling password protection or changing the subscription plan needs owner approval. See Supabase's [RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security).

Open acceptance includes physical-device storage exposure, provider inventory, all diagnostic handlers, independent admin audit retention, and a live two-account lifecycle. Emulator and mocked-provider tests provide no evidence of live authorization by themselves.

## Live checks and hosted grants, 17 December

The seven flagged callable routines had a fixed empty search path and no anonymous execute grant. cloud_account, cloud_content_review, cloud_empty_trash, cloud_manage, cloud_prepare_copy and cloud_request_deletion derive the caller with auth.uid() and check session_allowed. cloud_set_quota delegates to private quota logic with assert_admin. The 15 policy-free RLS tables reviewed had no direct SELECT, INSERT, UPDATE or DELETE for anon or authenticated. Keep default denial. This inspection does not establish all possible owner checks inside each routine. Leaked password protection remains disabled pending an owner decision.

The three inspected diagnostic handler bodies return 410. The test identity endpoint also returned 410 live. The approved disposable account verified MP4 reads, an independent encrypted PNG, unsigned request rejection (401) and denial of new grants for both after trash. Existing grants remain subject to expiry. The test did not exercise a second live identity. No production root rotation, backup rehearsal or provider-wide listing occurred.
