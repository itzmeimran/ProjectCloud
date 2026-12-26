# ProjectCloud screen caching audit

26 December 2026 · React Native client and ProjectCloud Supabase

## What updates a screen

| Screen group | Refresh behavior |
| --- | --- |
| Home, Files, Favorites, Recent, folders, upload lists | Reuse owner-scoped pages. Folder, access and library counters determine what needs a read. A changed paginated list revalidates its loaded range. |
| Photos, albums, screenshots, photo favorites, videos | Reuse gallery pages and thumbnail pool. Media changes refresh gallery results. Unrelated document changes skip photo pages. |
| Shared with me, By me, shared folders, filtered shares, mixed search | Keep list metadata in account memory while connected. Share counters cover grants, revocation, access controls, view usage and changes under shared folders. Recheck all loaded pages. Do not return shared results offline. |
| Share detail, permissions, badges, comments, activity, expired and blocked panels | Read on open and on sharing events. The database supplies the next start or expiry deadline because time passing does not generate a database change. |
| Search suggestions, dashboard shortcuts, failed uploads, folder details | Observe local invalidation and incoming library refreshes. Validation and folder-size requests still run when needed. |
| Trash, Storage, copy and duplicate review | Reuse Trash pages and storage results. Inventory changes drive duplicate review. Destructive operations still check the server. |
| Notifications, Connected Devices, sign-in alerts, Device Guard | Read current state on open or resume and respond to account counters. Device activity comes from recorded logins and device approval records. |
| Settings and profile | Preference events refresh display modes and request account validation. Existing account and session checks remain. |
| Preview, file viewers, original limits, music, video, PDF | Keep existing media caching. Viewer presence uses subscription snapshots and expiry. Authorization, passwords, download restrictions and limited-view consumption remain server decisions. |
| Backup, import, uploads, downloads, transfers | Keep workspace snapshots, native job progress, backup scheduling, source conflict checks and explicit recovery reads. |
| Authentication, account recovery, account deletion, sign-out, device security | No reuse of authorization decisions. Device lock hides the account. Sign-out clears owner-scoped data. |
| Help, policies, appearance, static illustrations and navigation | Read bundled content, local state or workspace preferences. No remote list interval required. |

## Operational boundaries

A healthy event channel does not poll the shared list, file viewers or sign-in alerts. Reconnect and foreground checks reconcile missed changes. Channel failure uses bounded backoff for cursor recovery. Shared page metadata does not grant permission to open files. Timers still drive security validation, playback, upload progress, presence heartbeats, backups, expiry, app updates and local countdowns.

The audit inspected screen and service code. Local PostgreSQL fixtures exercised grants, revocation, moves, unrelated-account isolation, deadlines, notifications, device and preference changes and inherited original restrictions. Live ProjectCloud checks verified 19 enabled triggers and the existing owner-protected Realtime table. Physical Android, cross-device delivery and long background/resume behavior were not exercised.
