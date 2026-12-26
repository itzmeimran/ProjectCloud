# Direct Android updates

The stable channel distributes complete ARM64 APKs from the private Backblaze B2 bucket `project-cloud-apk`. It covers native changes and bundled JavaScript. APK downloads require an active Project Cloud account. GitHub Actions builds and publishes releases on demand. No computer needs to stay on.

## First installation

Use the **Project Cloud Android stable update** workflow on `main`. The existing **Android preview** workflow and `npm run apk` produce test builds. Keep those out of the stable channel.

The local 1.2.0 APK used an Android debug certificate. Android requires signing continuity for an in-place upgrade. Before replacing a debug install, verify that important files are synced, that any local-only data has been exported and that the user can recover access to encrypted content. Uninstalling clears local app data and can destroy device-bound keys. Do not remove the old app if recovery is uncertain. A user with a matching private release key can upgrade in place. Other users need a one-time manual installation of the stable APK.

1. Install the signed APK from the extracted ProjectCloud-stable workflow artifact or the local stable build. Android may ask for permission to install files from the browser or file manager.
2. Open Project Cloud and sign in. Allow notifications if you want Android alerts. In-app checks work even with notifications disabled.
3. Future releases appear when the app opens or resumes, with a 30-minute interval between successful automatic checks. Android also schedules a network-connected check roughly every six hours. Battery restrictions and force stops can delay it.
4. Tap a notification or use **Profile → Support → App updates → Check for updates**. Review the release notes and size. Dismissing the sheet or swiping away the notification skips that version. A manual check can reopen it.
5. Choose **Download update**. The download uses the active network, including mobile data. It can be cancelled. Once verified, Android 8+ may require **Open Android settings → Allow from this source** for Project Cloud. Return, finish active transfers, tap **Install update** and confirm the Android prompt. Reopen the app if Android closes it. The installed package supplies the current version.

## Configure once

The stable workflow lives in [ProjectCloud Actions](https://github.com/itzmeimran/ProjectCloud/actions/workflows/android-stable-update.yml). Only main can run it. The admin site is an independent manual publisher and needs no GitHub minutes.

1. Keep `project-cloud-apk` private on `s3.eu-central-003.backblazeb2.com`. Under [Backblaze Application Keys](https://secure.backblaze.com/app_keys.htm) create three application keys scoped to that bucket. Use Read and Write for `projectcloud-apk-github` and `projectcloud-apk-admin`. Use Read Only for `projectcloud-apk-download`. Keep the key IDs and application keys in a password manager. Never set a VITE_ or EXPO_PUBLIC_ variable with these values.
2. In Project Cloud’s [Supabase SQL editor](https://supabase.com/dashboard/project/eoneamhdbajbgvetxdav/sql/new) apply only [the Android release migration](../supabase/migrations/20261224165752_android_release_registry.sql) once. It depends on the existing console permission and action proof functions. Check for any existing deployment first. This migration does not belong in the admin repository.
3. Open PowerShell in ProjectCloud with JDK, Node 22, Android SDK 36 build tools and an authenticated GitHub CLI with repository admin rights. For a first stable key run the command below. Use a long unique ASCII password without spaces. Enter the GitHub bucket key when prompted. The script creates a PKCS12 keystore and provisions main-only environment secrets for the signing key, B2 upload and release registry. It leaves the private key outside Git.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/configure-android.ps1 -Target github -CreateKey
```

Back up `$HOME\ProjectCloud-release.p12` and the password separately. To reuse that key, omit `-CreateKey`. Use `-Keystore` and `-KeyAlias` for an existing PKCS12 key with a shared store and key password. Never change the key after publishing. Rerunning setup rotates the publisher token, so apply the matching registration file again.

4. In the SQL editor run `D:\ProjectCloud-build\release-setup\register-github.sql`. It contains the publisher token hash and public certificate fingerprint. Confirm one row is returned. A different signing certificate cannot overwrite the original registration.
5. Set `APK_READ_KEY_ID` and `APK_READ_KEY` using the read-only key in [Supabase Edge Function secrets](https://supabase.com/dashboard/project/eoneamhdbajbgvetxdav/functions/secrets). With Supabase CLI v3 signed into this project, deploy just the [download function](../supabase/functions/android-download/index.ts).

```powershell
npx supabase@3.7.0 functions deploy android-download --remote=eoneamhdbajbgvetxdav --use-api
```

6. With the sibling Project cloud Admin checkout present, run the following command using the admin bucket key and the same keystore. Run the resulting `register-admin.sql` in the same SQL editor and check for one row. Restart the admin server. The script appends server-only credentials to its ignored `.env.local`. Keep the existing unrelated settings intact. Use an authenticated administrator with management permissions.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/configure-android.ps1 -Target admin
```

## Publish through either path

The first stable version is 1.3.0, code 5. For every subsequent release increase `expo.android.versionCode` and synchronize the version in `app.json`, `package.json` and both root entries in `package-lock.json`. Check any required backend changes are live.

**GitHub.** Open **Actions → Project Cloud Android stable update → Run workflow** on main. Enter release notes. Leave **Publish** off to build a signed artifact for testing. Enable it to upload, verify and publish. Record the commit. GitHub retains the signed artifact for 14 days. Its metadata file is for inspection. Supabase is the authoritative release feed.

**Local fallback.** In a clean Windows checkout under `D:\ProjectCloud-build`, run `npm run apk -- -Stable`. Enter the same signing password. The output goes into `D:\ProjectCloud-build\apk\stable`. The ordinary preview command cannot produce a stable release. On the admin machine, install the AWS CLI, Java, Node 22 and Android build tools. Set ANDROID_HOME or APK_ANDROID_BUILD_TOOLS. Run the admin Vite server alongside the ProjectCloud checkout. A static web host cannot process the upload.

Both stable build paths compress native libraries and shrink code and resources. Each APK contains the complete app for ARM64 devices, including the updater.

Open **Admin menu → App updates**. Select the signed APK and choose **Check APK locally**. The admin server checks the file, Android signature, architecture, package, version and updater permission. This check needs a signed-in manager but works before registering the admin publisher. It leaves Backblaze and the release feed unchanged.

To release, enter release notes and choose **Upload to B2**. Supabase checks the registered publisher, certificate and increasing version code before upload. Review the version, size and digest. Confirm using the existing admin authentication method and press **Publish update** within 15 minutes. Closing before confirmation leaves the object private and unannounced. Staging is local to one admin server process. Release history shows both sources. Withdrawing a version stops offering it and makes the previous non-withdrawn version eligible. Existing installations never downgrade. Publish a corrected APK at a higher code.

Both paths verify package metadata and signature, upload to a path containing the build number and SHA-256, read the private object back and compare its digest. The database serializes publication and rejects signer changes and reused or lower codes, even after withdrawal. An upload alone never updates the feed. The app polls the public version and notes. Keep release notes free of private information. An authenticated download receives a five-minute signed URL for the current APK only. Android checks the expected B2 host, object path, size, digest, package, version and signer before opening the installer.

## Release channels, reminders and downloads

Install [the channels migration](../supabase/migrations/20261226021000_android_channels.sql) after the original registry and deploy the updated JWT-protected android-download function before using beta or deltas. Never edit the previous migration in place. The GitHub channel input defaults to stable. In Admin, select **Publish to beta testers only** to stage a beta and check the channel on the confirmation screen. Both channels share one increasing build number sequence and signing certificate. Beta is an opt-in distribution preference, not private tester access. Anyone with an active account can opt in. Beta devices get the newest eligible beta or stable release. Leaving beta does not downgrade an installed build.

**Remind me in 24 hours** stores the build and earliest reminder time on the device. Android scheduling may delay it. Manual checks bypass the reminder and skip settings. Dismissing an alert or skipping suppresses automatic prompts for that build. A successful Android handoff records the intended build. On reopening, the app shows release notes once only if the installed code increased to that target.

**Wi-Fi only** starts enabled for APK data. Release checks can still use mobile data. WorkManager handles requested transfers in the background. The app retries transient interruptions three times. If the five-minute link expires or Android stops the job, check again and select **Resume download** to get a new link. Cache eviction may require restarting. A server ignoring Range causes a safe restart. Cancelling keeps partial bytes for later.

When the publisher can retrieve and verify the previous live APK it tries a binary patch. It uploads the patch only if it saves more than 10% and verifies the stored bytes. The complete APK remains available. A matching client tries to reconstruct from the installed base. It checks the result against the full release hash, package, version and signing identity before installing. A bad patch falls back to the full APK. Budget for the full download and temporary disk space.

## Optional Firebase delivery

1. Register Android package `app.projectcloud.mobile` in Firebase and enable Cloud Messaging. Keep the Android google-services.json outside Git. Set `PROJECT_CLOUD_FIREBASE` to its absolute path before local prebuild, or set the base64 file as the `android-stable` GitHub environment secret `ANDROID_GOOGLE_SERVICES_BASE64`. This is the client configuration. Never use a service account here.
2. Put the Firebase sender service account JSON in Supabase Edge Function secret `APK_FIREBASE_ACCOUNT`. Use a dedicated account with messaging send permission. Set a random secret of at least 32 characters as `APK_WEBHOOK_SECRET` in both Supabase Vault and Edge Function secrets. Keep both credentials out of chat, logs and the APK.
3. Enable [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net) and Vault. Deploy `android-push` with `--no-verify-jwt` only for this function. It requires the matching private webhook header. Keep JWT verification enabled on `android-download`. The migration creates the insert trigger. Do not add a second dashboard webhook.
4. The database queues a release signal after an actual publication. The [Firebase receiver](https://firebase.google.com/docs/cloud-messaging/android/receive) schedules a fresh registry check. It never trusts a push for download locations. Delivery can be delayed. Automatic checks still operate without Firebase. Test on an enrolled device with notifications allowed before relying on push.

## Isolated validation

Run `node supabase/tests/android-releases.cjs` and `npx tsx --test tests/app-updates.test.ts tests/publish-update.test.mjs`. The first uses disposable PostgreSQL with simulated storage, push transport and device installation. The Kotlin patch test takes a folder containing base.bin, target.bin and patch.bin generated by scripts/android-delta.mjs. A real two-build test must still verify signing continuity, preserved data, notification timing, Wi-Fi loss and range resumption, patch fallback and the one-time notes screen. Do not use a live release for this test.

## Acceptance on a dedicated device

Test two successive builds with the same key. Verify skip and manual recheck, no alerts for equal or older codes, denied notification and install permissions, a cancelled transfer, retry, Android confirmation and account continuity. Verify unauthenticated downloads are denied and a withdrawn APK cannot be installed from a stale offer. Check both publishing paths before relying on the fallback.

See [Android app signing](https://developer.android.com/studio/publish/app-signing), [Backblaze S3 application keys](https://www.backblaze.com/docs/cloud-storage-use-the-aws-cli-with-backblaze-b2) and [GitHub deployment branch policies](https://docs.github.com/en/rest/deployments/branch-policies).
