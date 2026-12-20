# Remaining dependencies

**Phase 6.** Preserve existing recipient checks and cache invalidation interfaces. Inherited grants, sharing revocation during playback and end-to-end recipient tests depend on the sharing engine.

**Phase 7.** The review route and admin guard provide the backend contract. Complete admin viewer integration, independently retained audit events and revocation acceptance before an administrative dashboard can use it.

**Phases 8–10.** Automatic backup can reuse the transfer queue. Offline synchronization needs explicit pin ownership and revocation policy. External worker outage alerts and notification delivery require an approved operational destination.

**Phase 11.** Physical ARM64 device, representative private media with consent, battery profiling, store signing and final acceptance remain release activities. The current phase still owns live transfer, cloud playback and failure-recovery verification.

Current engineering work includes durable thumbnail publication and failed-job recovery, provider-wide version inventory, end-to-end MIME/category alignment for additional containers, administrative access retention, realistic gallery profiling, and verification of destructive actions using disposable records only.

## Verification still required in Phase 3

The live 1 GB Android case passed. The 10 GB transfer failed after transmission and before verifier commit. Complete resumable verification and repeat large remote reads and digest-checked download before full acceptance. See ANDROID_REGRESSION_TEST_REPORT.md.
