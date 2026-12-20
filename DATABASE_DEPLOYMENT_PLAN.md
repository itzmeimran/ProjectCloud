# Database rollout and rollback

The owner approved deployment after validation. All three forward migrations were applied on 17 December 2026. Local names match hosted history.

| Version | Change |
|---|---|
| 20261217112026_verified_mime.sql | Adds nullable cloud_private.uploads.verified_mime and service_role column UPDATE. |
| 20261217112033_thumbnail_rewrap.sql | Grants service_role UPDATE of wrapped and encryption_ref on cloud_private.media_derivatives. |
| 20261217112042_verified_media_category.sql | Adds cloud_private.classify_verified_media and a BEFORE INSERT trigger on public.cloud_items. The upload ID and transfer owner must match. Generic signatures retain the proposed category. |

The insert trigger sets metadata before the library enforces immutability. No existing files were reclassified. The local supabase/tests/run.cjs harness passed with the new versions, including HEIC classification. The v7 canary produced application/mp4 and video on the hosted database. Generic MP4 does not independently establish the presence of a video track.

Before rollout, 12 historical migration IDs matched. Nine statement bodies matched after normalizing line endings and outer whitespace. quota, verified_storage and account_security differed. Keep historical versions intact. Review live definition, trigger and privilege differences before promoting a fresh snapshot.

For rollback stop new verification claims, restore compatible Edge and worker versions together, then disable only classify_verified_media on public.cloud_items if necessary. Preserve verified metadata, migration history and the nullable column. Compare the pre-rollout privileges before revoking any new grants in a separately approved forward migration. Resume the worker and verify a disposable upload.

## Separate backfill gate

All 24 pre-rollout mappings had null MIME. Inventory null rows and pinned versions without filenames in logs. Estimate full authenticated verification reads and provider bandwidth. Obtain approval for a bounded batch. Verify each pinned receipt. Update only if owner, item, receipt and null MIME still match. Unknown signatures use application/octet-stream. Keep previous values in a private operator ledger and revert only unchanged batch writes. Existing kind is immutable and requires a separate reviewed migration to change.
