# Storage namespace decision record

**Decision pending owner review.** Keep the deployed physical mirror. A read-only join of cloud_objects.item_id to cloud_items.id on 17 December found 24 mappings, all under the owning UUID prefix. This covers database locators. A provider version inventory is still required to find unreferenced objects.

| Consideration | Current mirror | Opaque immutable object key |
|---|---|---|
| Confidentiality | The provider and its operational records can see filenames and folder hierarchy. File payloads are encrypted. | A random identifier conceals logical names and ancestry. Account grouping and ciphertext sizes remain visible. |
| Rename and move | The path worker copies the pinned provider version, publishes the new receipt, then retires the old one. Moving a tree can copy every descendant. | Update database metadata in one transaction. |
| Costs and duplication | Provider copy, list, HEAD and deletion operations plus temporary overlapping versions. Multipart copy handles larger objects. | Metadata-only moves avoid those requests. Independent user copies still need a fresh key and quota. |
| Compatibility | Current uploads stage under the private uploads prefix and publish asynchronously. Legacy records retain their exact locator. | Existing rows still need a reader that accepts both formats. |

Prefer opaque keys for a future architecture revision. Any pilot must inventory every owner, object key, provider version, plaintext digest, envelope revision and derivative binding. Copy a pinned version, verify size and digest and atomically publish the mapping. Tink binds owner, immutable version and layout. Changing those values requires a different encryption operation. Keep old versions through a recovery window and reserve capacity for both. Roll back by restoring the matching provider receipt and derivative source binding while the old version is retained. Stop on conflicts or unexpected costs. Migration and lifecycle changes need separate approval.

BucketUrl.kt validates HTTPS host, bucket, path segments and expected account. Legacy unscoped uploads rely on the backend’s database mapping, access check, pinned version and short-lived signature. Paths alone never grant access. b2.ts copyPath validates both ends of mirrored copy jobs.
