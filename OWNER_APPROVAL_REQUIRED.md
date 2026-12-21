# Owner decisions

## Granted

- Disposable CloudSpace account, synthetic lifecycle test and cleanup restricted to its own records and objects.
- Three incremental migrations, cloud-storage and Windows verifier after validation. Deployed on 17 December 2026.
- 1 GB and 10 GB Android uploads, downloads and remote seeks. Allow for B2 requests, temporary storage and at least 22 GB of read traffic across verification and downloads if both finish. Retries and range reads add traffic.

## Still separate

| Decision | Consequence |
|---|---|
| Existing MIME backfill | Requires pinned reads, decryption and a per-batch cost and rollback ledger. |
| Physical naming, migration and lifecycle | Retain the mirror. The owner approved automatic expiry 30 days from each original Trash date on 2026-12-21, including existing items. Further lifecycle changes require review. |
| Deleting existing production data | Requires item-specific authority. Disposable test permission covers only its own objects. |
| Production root backup, restoration or rotation | Requires independent custody, recovery validation and historical key retention. |
| Additional expensive video tests | Obtain a separate traffic estimate for other media workloads. |
| Infrastructure, plan, storage limits, third-party services | Obtain a quote before changing any service. Retain 100 GB per free account and 100 MiB platform thumbnail budget. |

Physical device access, a second consenting identity for cross-account acceptance and an independent alert destination remain prerequisites for their respective tests.
