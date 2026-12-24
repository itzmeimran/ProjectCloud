# Direct Android updates

The stable channel distributes complete ARM64 APKs from Cloudflare R2. It covers native changes and bundled JavaScript. The phone only needs internet access. GitHub Actions builds and publishes releases on demand. No computer needs to stay on.

## First installation

Use the **Project Cloud Android stable update** workflow on `main`. The existing **Android preview** workflow and `npm run apk` produce test builds. Keep those out of the stable channel.

The local 1.2.0 APK used an Android debug certificate. Android requires signing continuity for an in-place upgrade. Before replacing a debug install, verify that important files are synced, that any local-only data has been exported and that the user can recover access to encrypted content. Uninstalling clears local app data and can destroy device-bound keys. Do not remove the old app if recovery is uncertain. A user with a matching private release key can upgrade in place. Other users need a one-time manual installation of the stable APK.

1. Install the signed APK from the workflow summary. Android may ask for permission to install files from the browser or file manager.
2. Open Project Cloud. Allow notifications if you want Android alerts. In-app checks work even with notifications disabled.
3. Future releases appear when the app opens or resumes, with a 30-minute interval between successful automatic checks. Android also schedules a network-connected check roughly every six hours. Battery restrictions and force stops can delay it.
4. Tap a notification or use **Profile → Support → Check for updates**. Review the release notes and size. Dismissing the sheet or swiping away the notification skips that version. A manual check can reopen it.
5. Choose **Download update**. The download uses the active network, including mobile data. It can be cancelled. Once verified, Android 8+ may require **Open Android settings → Allow from this source** for Project Cloud. Return, finish active transfers, tap **Install update** and confirm the Android prompt. Reopen the app if Android closes it. The installed package supplies the current version.

## Configure the publisher once

Create the GitHub environment `android-stable` in `itzmeimran/ProjectCloud`. Limit deployments to trusted changes on `main`. Configure a reviewer if appropriate. Add these environment secrets.

| Secret | Value |
| --- | --- |
| ANDROID_KEYSTORE_BASE64 | Base64 of the private release keystore |
| ANDROID_KEY_ALIAS | Signing alias, e.g. projectcloud |
| ANDROID_STORE_PASSWORD | Keystore password |
| ANDROID_KEY_PASSWORD | Private key password, normally the same for PKCS12 |
| R2_ACCOUNT_ID | Cloudflare account ID |
| R2_ACCESS_KEY_ID | R2 S3 access key scoped to the APK bucket |
| R2_SECRET_ACCESS_KEY | Matching R2 S3 secret, with object list/read/write access |

Keep using the same signing key after the first stable release. Back it up and store the passwords separately. If you have no existing private release key, generate one outside the repository. These PowerShell commands prompt for the password and send the keystore directly to GitHub using an authenticated GitHub CLI. Configure the other secrets through GitHub.

```powershell
$key = Join-Path $HOME 'ProjectCloud-release.p12'
if (Test-Path -LiteralPath $key) { throw 'A keystore already exists. Check the signing key before proceeding.' }
keytool -genkeypair -keystore $key -storetype PKCS12 -alias projectcloud -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Project Cloud"
if ($LASTEXITCODE) { throw 'Key generation failed' }
[Convert]::ToBase64String([IO.File]::ReadAllBytes($key)) | gh secret set ANDROID_KEYSTORE_BASE64 --env android-stable --repo itzmeimran/ProjectCloud
```

The repository variables are `R2_BUCKET_NAME=myfitdesk-android-builds` and `APK_PUBLIC_BASE_URL=https://apk.myfitdesk.app`. Keep the public domain available over HTTPS without redirects, login or a browser challenge. Exclude `/project-cloud/stable/latest.json` from CDN caching. The app pins this origin and constructs APK paths from validated version fields. The feed contains no executable code, arbitrary download URL or credentials. Treat release notes as public.

## Publish a release

1. Start with version 1.3.0, Android code 5. For later releases increase `expo.android.versionCode` in `app.json` and synchronize `expo.version`, `package.json` and both root versions in `package-lock.json`. Commit and integrate the changes on the release branch. Make sure any required backend changes are live.
2. In GitHub Actions select **Project Cloud Android stable update → Run workflow** on `main`. Enter up to 1,000 characters of release notes. Leave **Publish** off for a signed artifact only. Download the ProjectCloud-stable artifact, extract the APK and verify it on a test phone. Run the same reviewed commit with **Publish** enabled for distribution.
3. The workflow checks types and focused tests, embeds the JavaScript bundle, signs the APK, verifies it with apksigner and reads real package metadata with aapt. It rejects debug signing, a mismatched app/version, missing updater permission, signer changes and non-increasing Android codes.
4. It uploads `project-cloud/stable/<versionCode>/ProjectCloud_v<version>.apk`, downloads it publicly, compares SHA-256 and only then writes [latest.json](https://apk.myfitdesk.app/project-cloud/stable/latest.json). The workflow checks the public pointer and provides a verified APK link in its summary. Share that link for new installations. Record the run commit and signing certificate.
5. If public APK verification fails, the live pointer stays unchanged. If final pointer verification fails, check R2 and CDN caching before rerunning because the pointer may already be live. Keep one publisher for this prefix. Never replace an announced APK or reset the release sequence. For a faulty release, publish a corrected build with a higher code and the same key.

## Acceptance on a dedicated device

Use two successively numbered builds signed by the same private key. For a private rehearsal, install the lower-code artifact on a test phone and serve the next build on an isolated test domain configured in both the native feed and publisher in a test checkout. Publishing to the production domain reaches all stable installations.

- Confirm an equal or older code offers nothing. On a newer release, verify the notification, swipe dismissal, restart, manual recheck and progression to download.
- Try blocked notifications, offline checks, cancelled downloads and denied install permission. Verify the existing app remains usable and the manual check offers recovery.
- On the test feed, try truncated bytes, a mismatched digest and an APK signed by another key. None should open the installer.
- Cancel Android installation and retry. Confirm the version after installing, check account and file continuity, then verify the old offer disappears. Confirm a later release alerts again.

The publisher and client verify the APK independently. Native Android verifies package identity and signing continuity again at install time. See [Android app signing](https://developer.android.com/studio/publish/app-signing) and [installation permission](https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls()).
