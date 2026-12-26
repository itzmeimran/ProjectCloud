# ProjectCloud authentication and account security

## Release status

ProjectCloud applied account_security at version `20261216035959` on 16 December 2026 with owner approval. Hosted checks confirmed invitation-only registration, seven restrictive policies, a 100 GB default, and an empty invitation list. Public Auth settings reported email enabled, email confirmation required, anonymous sign-in disabled, and signups enabled. The hosted dashboard shows TOTP enabled, with a maximum of ten factors per user.

ProjectCloud uses the built-in Supabase sender. The hosted project sends default links and uses a one-hour lifetime. The [Free plan template restriction](https://supabase.com/docs/guides/auth/auth-email-templates) applies to this project. The [built-in sender](https://supabase.com/docs/guides/auth/auth-smtp) limits delivery to team addresses and currently allows two emails per hour across the project. A registration invitation does not add a recipient to the Supabase team. Keep the OTP screens out of the hosted release until the code emails are active and verified.

## Optional signup confirmation page

For built-in signup links, publish the static file [verified.html](public/verified.html) on an HTTPS host you control. A stable Vercel project URL works without a purchased domain. Add the exact HTTPS URL ending in /verified.html to Supabase Auth redirect URLs, then set EXPO_PUBLIC_SIGNUP_REDIRECT_URL to the same URL when building the app. This activates link instructions for signup and resend. The signup client uses PKCE. Rebuild the native app with react-native-get-random-values before enabling this feature. The browser removes the callback parameters and forwards only the short-lived code to the app. The original phone exchanges it using the SecureStore verifier. Other devices, legacy links and expired codes use password login. The normal MFA and account checks still apply. Test a new invitation on Android before rollout. Leave the variable unset for OTP signup.

Publish [reset.html](public/reset.html) alongside verified.html. Allowlist its exact HTTPS URL in Supabase too. The same environment setting activates both flows. The reset page forwards a one-time PKCE code to cloudspace://open/recover on the requesting phone. Recovery uses a separate verifier and memory-only session. After enrolled MFA and a successful password update, the app adopts that session and runs the usual account checks. If adoption fails, log in with the new password. Missing or expired links allow requesting another email. Login links remain separate. Replace the localhost Site URL with a real general-purpose app URL when ready. These hosted settings have not been changed.

## Email codes pending activation

Invited users register with a display name, email and password, then verify the signup code. Login requires email and password, followed by the authenticator challenge for enrolled accounts. Signup confirmation and password recovery keep their separate completion flows. Recovery verifies the email first, checks enrolled TOTP if needed, and updates the password through a separate in-memory client. Codes and recovery sessions stay out of navigation parameters and persistent storage.

Run `node scripts/publish-auth-emails.mjs` to validate the local inputs. Once [template editing](https://supabase.com/dashboard/project/eoneamhdbajbgvetxdav/auth/templates) is available, supply a Supabase management token as `SUPABASE_ACCESS_TOKEN` in a trusted deployment environment only and run `node scripts/publish-auth-emails.mjs --apply`. This preserves the delivery provider and reads back the settings after applying the three subjects and bodies, six digits and a 600-second lifetime to ProjectCloud. Do not put the token in Expo configuration. The dashboard equivalents are Confirm sign up, Magic link or OTP, and Reset password. Use the matching HTML files under `supabase/templates`. Keep email confirmation enabled and the resend interval at one minute.

Preview the [signup](docs/design-review/auth-emails/confirmation.png), [login](docs/design-review/auth-emails/magic_link.png) and [recovery](docs/design-review/auth-emails/recovery.png) emails. Each uses a sample code. Check delivery and code entry on an approved test account before distributing the app.

## Final requirement review - 16 December 2026

The table records the strongest evidence available for each requirement. Isolated tests used disposable identities and local mail capture. Hosted checks were read-only. The Android device and hosted delivery gates remain open.

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| Automatic profile creation | Implemented and tested | A real local Auth signup inserted exactly one profile. The trigger runs inside the signup transaction and the user ID is unique. |
| Initial 100 GB quota | Implemented and tested | Signup assigned 100,000,000,000 bytes. The hosted default matched this value. |
| Default preferences | Implemented and tested | A new account received one preferences row with Wi-Fi only and upload notifications enabled and auto-backup off. |
| Standard role | Implemented and tested | Standard access is the authenticated role without private admin membership. Signup created zero admin entries, including the SQL test with fabricated admin metadata. |
| Unauthorized role and quota changes | Implemented and tested | SQL tests rejected direct grants and quota writes. Hosted privilege checks confirmed both denials. |
| Mandatory administrator MFA | Implemented and tested | Privileged quota actions denied unenrolled admins, AAL1, missing TOTP and six-minute-old TOTP. Fresh AAL2 succeeded and wrote the audit record. The requirement applies to privileged access. |
| TOTP enrollment and login challenge | Implemented and tested | Supabase Auth issued a QR and secret, rejected an invalid code, verified enrollment and accepted a fresh code after password login. PostgreSQL accepted the resulting AAL2 claims. The Android QR screen still needs a device check. |
| Android Keystore token storage | Implemented but untested | The SDK uses Expo SecureStore. Mocked storage tests verified adapter routing and session removal. Verify actual encrypted persistence, process restart and removal on an Android test device. |
| Biometric application lock | Implemented but untested | Simulated immediate background lock, cancellation, successful unlock and device fallback options passed. Test the native fingerprint prompt, device PIN fallback, cold start and timed lock on Android. |
| Password reset | Implemented and tested | Local Auth sent a recovery code to a mail catcher, accepted the code, changed the password and allowed a new login. Hosted recovery delivery is pending. |
| Account recovery after loss of a factor | Partially implemented | Login and reset screens direct the user to the owner. The manual identity, revocation, factor removal and re-enrollment procedure below needs an end-to-end recovery drill. No self-service recovery codes. |
| Invitation-only backend enforcement | Implemented and tested | Direct uninvited signup failed and left zero Auth users. Invited signup consumed the invitation. Hosted registration mode was invitation-only. |
| Cross-user database and storage authorization | Partially implemented | RLS tests isolated profiles, preferences, file records and transfer rows. Authenticated users lacked direct object and private upload access. Verify B2 signing, object reads and revocation with two users in the storage workstream. |
| Sensitive cache cleanup at logout | Partially implemented | SDK tests verified session removal, in-memory reset, sanitization of older snapshots, removal of notifications and completed transfer history, and account isolation. Native cache inspection and storage-engine temporary file cleanup remain unverified. |

### Explicitly pending until an email provider is configured

- **Custom SMTP configuration** - configure an approved sender and verify delivery limits.
- **Hosted email OTP delivery** - publish all three code templates and test signup, login, resend, expiration and password recovery on the hosted project.
- **Family email invitations** - test delivery to a family address outside the Supabase team after SMTP setup. The registration allowlist only authorizes signup.

## Android and account access

The existing Access, Account settings, and Security screens use the Supabase JS SDK. The bundle includes the project URL and public publishable key. To target staging, set both `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` before bundling. Use HTTPS. Backblaze and service credentials belong exclusively on the backend.

Registration sends the display name as untrusted signup metadata. A verified email, active Supabase session and server-authorized profile are required to open a workspace. Email verification accepts a signup code. The app goes directly to code entry after signup and allows requesting another code. Recovery uses an email code and an in-memory recovery client so a recovery event cannot mount the workspace. Existing TOTP enrollment also requires an authenticator code to reset the password.

Android persists the SDK session through Expo SecureStore and Android Keystore. Web preview sessions and sensitive-operation clients are memory-only. The app subscribes to Auth events, refreshes in the foreground, and revalidates on return. Offline validation fails closed. The device lock is optional and supports immediate, one-minute or five-minute background timeouts. A cold start always prompts when the lock is enabled. Authentication uses Android's system prompt with strong biometrics and device credential fallback where supported. Device lock preferences are per-account and stored in SecureStore. Android disables backups and protects sensitive screens from screenshots and task previews.

Workspace cache keys include the verified Supabase user ID. Logout clears the in-memory profile, files, transfers, and navigation, and revokes the current session. Logout and revocation wait for queued cache writes and remove transient notices, terminal transfer history and legacy identity fields. New snapshots omit the server profile, quota and MFA state. The local library index, avatar reference, preferences and running or paused transfers remain scoped to the same user. These are persistent app data in the sandbox. Clearing them could lose local work. The storage engine owns file encryption and temporary file lifecycle. The old shared demo snapshot is ignored. Database usage and quota figures come from the existing private usage view. Imported device files and simulated transfer progress remain local. The security screen also supports revoking other sessions.

## Database and registration

The deployed migration is `supabase/migrations/20261216035959_account_security.sql`. The migration extends the existing signup trigger. Profile creation, the configured default quota (initially 100,000,000,000 bytes), preferences and invitation consumption commit in one transaction. Standard users have no private quota administrator membership. Signup metadata can supply a display name only. Existing preferences are filled in only where missing.

The owner manages invitations and registration mode through trusted database access. The migration initially selects invitation-only. In this mode the user registers with the invited email address and proves mailbox control. An expired or missing invitation rolls back account creation, including requests made directly to Supabase Auth. Disabled mode blocks all new Auth user inserts, including admin-created users. Existing sign-ins continue. Keep email confirmations enabled. The following commands illustrate owner operations.

```sql
update cloud_private.settings set registration_mode = 'invitation' where singleton;
insert into cloud_private.registration_invitations(email, expires_at)
values (lower('relative@example.test'), now() + interval '2 days')
on conflict (email) do update set expires_at = excluded.expires_at;
-- Other supported values are 'open' and 'disabled'.
```

## Authorization and privileged operations

Existing ownership and sharing policies still apply. A restrictive policy adds verified email, live session, account status and MFA assurance checks. MFA-enrolled users need AAL2 to access protected rows. The profile RPC derives the subject from the verified JWT. The Android client cannot assign quota or roles.

Owner-provisioned administrators can call `cloud_set_quota(subject,bytes,reason,request)` with their own authenticated JWT. The backend requires membership, AAL2, a verified TOTP factor, a live session, and TOTP authentication within five minutes. The existing quota function prevents self-assignment and records actor, target, reason, amount and request ID atomically. Service-only quota integrations that previously supplied an actor UUID need a verified end-user context after rollout. Administrator file access requires a future separately authorized and audited workflow.

Sensitive account changes use a fresh password session and enrolled TOTP. The profile form updates only display name and initiates email change through Auth. Keep double-confirm email changes and secure password change enabled. TOTP enrollment displays Supabase's QR and manual secret, then confirms the first challenge. Enrollment status comes from Auth. Supabase validates challenge expiry and codes. The app stores neither the setup secret nor the password.

## Recovery and deletion operations

A lost authenticator requires owner-assisted recovery. Verify identity through an established independent channel, record the request and evidence reference in a restricted incident record, revoke sessions, and use trusted Supabase Auth administration to remove the lost factor. Require fresh enrollment and review the recovery record. For an administrator, suspend quota membership until identity and the replacement factor are verified. Email password reset alone cannot remove a factor. There are no application-generated recovery codes.

A deletion request requires recent password authentication and applicable MFA. Its idempotent database operation queues the user ID for owner review. Before offboarding, verify the request, suspend access, revoke sessions and shares, settle transfers and multipart uploads, reconcile private B2 objects and versions, and coordinate destruction of any future encryption keys. Verify cleanup before deleting the Auth identity. The existing storage cleanup guard still applies. Automated fulfillment and administrator access to file contents are outside this implementation.

## Auth configuration and verification

The local project settings and email templates are under `supabase/config.toml` and `supabase/templates`. For a hosted rollout, review the Auth email provider, double-confirm email changes, secure password changes, SMTP, TOTP enrollment and verification, OTP expiry, allowed redirect targets, and Auth rate limits. Use the provided confirmation, magic link and recovery code templates. The native recovery screen expects the email to contain the code. Configure secure email change confirmation links with an owner-controlled HTTPS landing page. Deploying application code alone does not apply these settings.

The SQL harness uses an ephemeral PostgreSQL-compatible database and synthetic Auth identities, sessions and factors. Run `node supabase/tests/run.cjs` with `@electric-sql/pglite` available. It exercises the three registration modes, provisioning, quota and role protection, cross-user visibility, active-session policies, recent MFA for quota actions, audit logging and idempotent deletion requests. These SQL assertions exercise database authorization independently of the Auth HTTP service.

Provider references are the [Supabase TOTP guide](https://supabase.com/docs/guides/auth/auth-mfa/totp), [email template reference](https://supabase.com/docs/guides/auth/auth-email-templates) and [JWT claim reference](https://supabase.com/docs/guides/auth/jwt-fields).


## Verification results on 16 December 2026

- Android x86_64 release assembly, TypeScript and focused ESLint passed.
- The in-memory SQL assertions passed. Hosted read-only checks confirmed the restrictive policy count, registration mode, quota, anonymous row denial and denied direct quota and administrator writes.
- A disposable PostgreSQL instance running Supabase Auth v2.199.0 and a loopback SMTP catcher passed signup, email code confirmation, profile and preference creation, login, refresh, logout, password reset, TOTP enrollment, invalid code rejection, TOTP login, AAL2 authorization using the issued JWT and factor removal. These tests used the supplied code templates. The default recovery link template needs replacement for the app's code flow.
- `tests/session.test.ts` passed against the SDK with mocked transport and device storage. It checks expired-session refresh, MFA gating, logout, revocation and account cache isolation.
- Native biometric prompts, hardware storage and device restart behavior still require a dedicated Android verification run. The shared emulator was left available for parallel development. Hosted template and TOTP settings were inspected read-only. Hosted delivery still requires SMTP setup for family recipients.

### Final verification runs

- The isolated Supabase Auth v2.199.0 run used the four migrations through `20261216035959`, real PostgreSQL, a loopback mail catcher and disposable users. It checked the signup API before and after allowing an address, default provisioning, confirmation, refresh, logout, password recovery, TOTP enrollment, challenge, AAL2 and factor removal.
- `node supabase/tests/run.cjs` passed with PGlite 0.3.14. The expanded assertions cover cross-user reads, object grants and stale or missing administrator MFA.
- `npx tsx --test tests/session.test.ts` passed with the Supabase SDK, mocked transport and simulated native modules. The test also checks cache cleanup after revocation and device-lock cancellation.
- `npm run type-check` and focused ESLint passed for the authentication edits. The previous Android release build predates these edits. No new Android build or B2 transfer was run during this review.
