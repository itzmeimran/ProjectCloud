# Storage verification worker operations

The Windows task runs storage/worker/Run-StorageWorker.ps1 under the account that owns the DPAPI file. Install the pinned Deno runtime, Java and Tink dependencies as described in storage/README.md. Compile EncryptedPart.java and VerifyObject.java together. The launcher expects the compiled classes and Tink JAR under the worker's LocalAppData/CloudSpace directory. Preserve the existing credential store. Configure Task Scheduler to ignore overlapping launches, restart after failure and start when the account becomes available after boot.

The listener drains at startup, on subscription or broadcast and after a one-minute idle interval. Each drain claims at most ten jobs. jobs.ts uses row locking and a 15-minute file verification lease. Path jobs use retry_after. A worker crash can delay a job until lease expiry. Confirm the pinned version, hash and stored length before committing usage. The queue can stay pending while the worker is offline. The client displays verification state through UploadQueue and native status.

For diagnosis compare the scheduled task exit code, worker.status and latest worker_requests.used_at with the oldest queued envelope, next_check and cleanup_pending. Inspect aggregate counts and ages only. A long verification can legitimately exceed the one-minute idle interval. After connectivity returns, restart the existing task and confirm counts drain. A stopped process may leave a stale running file. The signed -Check probe writes a worker request, so obtain live-test authorization before using it. Avoid resetting reservations manually.

External outage alerts, independent heartbeat monitoring and unattended restart without an interactive Windows session need acceptance. An existing always-on machine costs its incremental electricity and bandwidth. For a 10 W incremental load the estimate is 7.2 kWh per 30 days times the local tariff. A rented VM costs 730 times the quoted hourly instance price plus disk, transfer and backup. Obtain a regional quote and owner approval before provisioning. A hosted worker needs independent secret storage and recovery procedures.

## Installed checkpoint

The Windows task was restarted after the approved v7 rollout. The signed probe confirmed revision compatibility, zero pending uploads for verification, zero pending upload cleanup and 4,034,083 of 104,857,600 thumbnail bytes at the probe. A new MP4 subsequently committed successfully. The probe covers upload cleanup only. Check path and derivative queues separately.

watch.ts retries consecutive failed drains after 2, 4, 8, 16 and 32 seconds and exits on the sixth failure. run.ts handles SIGINT by declining new claims after work in flight. The watch tests verify retry and shutdown behavior locally. Console closure and forced termination can still leave a lease outstanding. Scheduled restart after a real Windows reboot and independent alert delivery remain unverified.

## Large-file incident

The December 19 test showed that a single 10 GB read can exceed the 15-minute claim. Repeated connection loss or worker exits can prevent commit before the upload deadline. Only the disposable envelope had its next check adjusted during diagnosis. No global lease or reservation was changed. The temporary encrypted checkpoint experiment did not ship. Before another run, test durable resume against a pinned receipt, validate the full digest, bound repeated traffic and ensure an active claim cannot be duplicated. Track cleanup after expiry separately from quota release.
