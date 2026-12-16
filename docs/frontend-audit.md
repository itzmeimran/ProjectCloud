# Project Cloud frontend audit

15 December 2026 · GitHub main through e70bc53 · [Vercel demo](https://projectcloud-sigma.vercel.app)

## Release assessment

Suitable for reviewing the interface with sample data. Real accounts, cross-device isolation, cloud file storage and durable transfers need implementation before a user-data release. The supplied OpenDesign prototype contains more screens and states than the current app. This report records findings for review.

## Findings in priority order

| ID | Priority | Finding and reproduction | Impact and source |
| --- | --- | --- | --- |
| A01 | Blocker | First launch opens Alex Morgan. In Profile → Replay onboarding → Skip introduction → Sign in, a fabricated address and an eight-character sample password open the same library. | No credential verification or per-user namespace. All local users share the same records on that device or browser origin. The confirmed Supabase user is independent of the UI. See src/access/Access.tsx and src/services/workspace.ts. |
| A02 | High | On web, create a folder, open its menu and choose Move to trash. No confirmation appears. Choose Profile → Log out and the profile remains visible. | The native Alert.alert helper in src/ui.tsx does not provide the web confirmation flow. Other callers include permanent deletion and device disconnection. Errors sent through report() can also be invisible on web. |
| A03 | High | Preview a file and choose Download. The queue displays Complete at 100% without creating a download. Upload records contain device URIs, which can expire. Save offline only toggles a flag. | A completed job cannot guarantee a retrievable copy. The queue does not survive lost URI permissions or provide background execution. See src/services/workspace.ts and src/library/Controls.tsx. |
| A04 | High | Sharing, recovery, biometric unlock, device removal and two-factor prompts are demonstrations. Invite addresses and role choices are stored locally. A share action sends text, with no resolvable link or expiration. | Permissions have no effect on file access. The database only exposes owner metadata and grant records. A trusted service must resolve recipients, evaluate access and provide signed file access. See src/library/Sharing.tsx and supabase/migrations. |
| A05 | High | In the library, select multiple items and then press a row’s ellipsis. The handler replaces the selection with that one ID. The main Actions control instead uses the complete selection. | The menu can operate on a different set than expected. Multi-item sharing and folder downloads are missing. See src/library/Workspace.tsx and Controls.tsx. |
| A06 | High | A copied item inherits the original URI, sharing settings, offline state and access history via object spread. Renaming an item changes its modified time and can promote it into Recent uploads. | A copy can appear shared or recently opened immediately. Upload chronology is inferred from modification time. See src/library/model.ts, Home.tsx and src/profile/Utility.tsx. |
| A07 | High | React Native Web uses local browser storage for the entire snapshot. The data includes names, URIs, recipients, jobs and preferences. Every progress tick serializes the full snapshot. | Large libraries can cause quota failures or stalls. The mock service does not provide authenticated storage or a durable offline cache. See src/services/workspace.ts and App.tsx. |
| A08 | Medium | With a 390 × 844 viewport, the floating add button overlaps Favorites → View all. The account button uses a person icon instead of initials. The storage hero lacks the reference grid and streams. | A navigation target is partly covered. The prototype references missing drive artwork and stock images. The substitutes repeat the sky photograph and use abstract thumbnails. See src/library/Home.tsx and Workspace.tsx. |
| A09 | Medium | Photos shares the Files layout preference, initially rendering a list. Albums reflects parent folders. Recent sorts the full photo set. The prototype offers additional grouping, compact thumbnails, masonry and size controls. | Gallery browsing differs from the supplied reference. Search lacks custom date boundaries and persistent history. See src/library/Workspace.tsx. |
| A10 | Medium | Image zoom changes image fit and height. PDF, presentation and archive previews display metadata. The camera produces a photograph. | Missing pinch and pan, full-screen photo gestures, PDF pagination, document scan processing, native-style audio controls and gallery backup reconciliation. See src/library/Preview.tsx and Controls.tsx. |
| A11 | Medium | Profile → Replay onboarding logs out. Password reset accepts a new value without storing an identity change. Language and backup selections are saved without applying the behavior. | The profile omits change password, delete demo account, provider login, session expiry, account restriction views and some verification states. See src/profile/Account.tsx, Utility.tsx and src/access/Access.tsx. |
| A12 | Medium | Trash records use a boolean. There is no deletion timestamp, automatic 30-day expiration, bulk restore or empty-trash control. | Retention and recovery differ from the prototype. See src/library/model.ts and src/profile/Utility.tsx. |
| A13 | Medium | The preview workflow builds arm64-v8a only, with Expo’s generated preview signing configuration. | Older 32-bit devices and x86 emulators need another build. A stable release signing identity is needed for reliable upgrades. |

## Verification record

- Chrome on the deployed web build opened all five tabs. A new folder persisted after reload. Searching Alpine returned the two matching items. An image preview opened and the mock download reached 100%. Onboarding replay, demo sign-in and selecting Dark worked.
- The web dashboard had no document-level horizontal overflow at widths 360, 390, 430, 820 and 1440 pixels. This check does not detect overlapping controls. The dashboard overlap was identified visually.
- Strict TypeScript, Expo lint and three focused library tests passed during development. Test coverage includes nested trash and restore, purge, subtree copying, cyclic moves and duplicate names.
- The x86_64 Android debug build compiled and installed. A first install had a missing native provider. Rebuilding resolved the provider crash. The emulator later showed a failed Metro connection and went offline during disk exhaustion. A complete on-device journey remains unverified.
- Supabase migration 20261215150704 is applied. Rollback tests passed for ownership, nested moves, case-insensitive duplicate rejection, a 12 GB record and cross-user isolation. All eight tables have row-level security. The private object table intentionally has no client policy. A separate live password login succeeded and its test session was closed.

## Scope still unverified

Physical Android devices, Android hardware back and keyboard edge cases, actual camera and picker permissions, interrupted folder imports, long-running file collections, accessibility with a screen reader, and full tablet and landscape visual parity still need device testing. Production identity, storage, encryption, billing and notifications are outside the original frontend phase.

## Evidence from the live web app

At 390 × 844 the floating plus covers the Favorites link. In Photos the initial list uses generic icons. The horizontal filter strip clips the Screenshots label at its right edge. The bundled five-second video loaded. The shared sample PDF showed the unavailable-preview message. Opening the row menu after selecting two folders reduced the selection to one, and copying then duplicated only that one folder.

![Home showing the floating add button over View all](audit-dashboard.png)
![Photos showing list layout and clipped filter strip](audit-photos.png)
