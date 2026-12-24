# Project Cloud

Project Cloud is an Android-first React Native and TypeScript application for exploring a local cloud-storage workspace. The first launch opens Alex Morgan’s sample library. Open **Profile → Log out** to try the demo account flows. Enter sample details only.

## Run locally

For store-free Android releases, follow [Direct Android updates](docs/android-updates.md). It covers the stable signing key, first manual install, GitHub Actions publisher, update notifications, installation and recovery.

Use Node 22.13 or newer in the Node 22 line and npm. Native Android builds also require a compatible JDK and the Android SDK. Connect a device with USB debugging or start an Android Virtual Device to install a native debug build.

```sh
npm ci
npm run android
```

Expo generates the Android project on first run. The debug application uses Metro. For subsequent sessions, run `npm start` and open the installed app. For a USB-connected device, `adb reverse tcp:8081 tcp:8081` forwards Metro. Native dependency changes require rebuilding the app.

### Preview on Android with Expo Go

Connect the laptop and phone to the same Wi-Fi network. Start Metro with `npm.cmd start -- --go --lan` in PowerShell and scan the QR code with Expo Go for SDK 58. You can also enter the `exp://` address shown by Expo. You can scan the LAN QR code on Android without signing in to Expo CLI.

To check the connection, open `http://<laptop-wifi-ip>:8081/status` in the phone's browser. Metro responds with `packager-status:running` when the port is reachable. If another checkout is using port 8081, stop that Expo session first. Testing custom native modules such as background transfers and media processing requires the Android debug app.

| Command | Purpose |
| --- | --- |
| `npm run android` | Generate, compile, install and launch the Android development app |
| `npm run apk` | Build the standalone ARM64 test APK locally on Windows using the generated Android project. The Gradle cache, temporary files and finished APK go under `D:\ProjectCloud-build`. |
| `npm start` | Start Metro |
| `npm run type-check` | Check strict TypeScript types |
| `npm run lint` | Run Expo ESLint |
| `npm test` | Run focused tests of file-tree operations |
| `npm run bundle:android` | Generate the Android JavaScript bundle and assets in dist |
| `npx prettier --write App.tsx src tests` | Format application code |

## Workspace

- Home uses the reference greeting, storage meter, quick actions, recent files, favorites, categories and recent uploads. Home, Files, Photos, Shared and Profile form the main navigation.
- Search, type and date filters, sorting, list and grid views, folder browsing, long-press and explicit selection work on the same library.
- Create, rename, move, copy, favorite, trash, restore or permanently remove items. Folder changes affect descendants. Trash continues to count toward storage until emptied.
- Import Android folders, pick device documents, images or videos, or photograph a document. Choose a destination and a duplicate policy. Track simulated transfers and pause, resume, cancel or retry them.
- View local images and play device or bundled audio and video. Sample text and CSV files have readable previews. Other formats expose metadata and library actions.
- Share file details with the native share sheet and edit simulated invitations, roles and link access. Shared collections reflect local changes.
- Profile includes storage breakdowns, duplicate review, demo plan selection, notification preferences, security settings, devices, appearance and account flows.

## Implementation

`App.tsx` handles hydration, the foreground transfer clock and navigation. `src/routes.ts` defines typed route parameters. `src/ui.tsx` centralizes presentation tokens and shared controls. The display name comes from `app.json`.

`src/library/model.ts` implements immutable file-tree operations and quota checks. `src/library/seed.json` contains the prototype’s file metadata. `src/services/workspace.ts` supplies typed authentication and workspace services, a Zustand snapshot and serialized AsyncStorage writes. A mutation becomes visible after persistence succeeds. Each completed upload commits its file and transfer state together.

File records refer to media by URI. The app avoids reading entire uploads into JavaScript memory. Reference metadata includes large archives. Media previews use small local samples. Cold starts restore file metadata, preferences, demo session state and transfer progress. Passwords and verification codes are never saved.

## Design sources and limitations

The original handoff at `design-reference/index/index.html` references hosted scripts and styles. The working design source is `standalone-html/index.html`, which embeds its screen code, stylesheet, Jakarta font and sky photograph. Its separate stock thumbnails, sample documents, drive artwork and video/audio files were absent from the supplied folders. The native app uses local substitutes for these assets.

The workspace is a shared local demo. Signing in with different sample details returns to the same library. Authentication, verification, biometrics, plan changes, sharing permissions, offline flags, backup preferences and transfers are simulations. Native document capture produces a photograph. Device pickers may grant temporary access to a URI, so a previously selected file can require re-selection after a restart. Downloads simulate completion without writing a device file.

The native app adapts the prototype to Android. Advanced web-specific surfaces including browser folder-handle backups, PDF rendering, ZIP downloads, masonry and expiring public links require further implementation for full parity. The application uses the Android media controls for playback.

## Pending integrations

Production identity, password recovery, verified sessions and secure token storage; provider-independent object storage and metadata APIs; resumable background transfers with conflict resolution and quota enforcement; encryption and key management; permission-enforced sharing; durable offline copies and gallery synchronization; notifications, subscription billing, administration and audit logging are future work.
