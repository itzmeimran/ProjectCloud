# Hosted storage verification

ProjectCloud runs verification in the Supabase cloud-storage Edge Function. Keep the legacy Windows task disabled. No desktop credentials or listener are needed.

Android staged-v1 uploads authenticate each part and check the source digest before publication. Direct uploads wake drainCloud after the candidate transaction commits. The existing cloudspace-staged-part-cleanup schedule checks for work every minute and sweeps other maintenance every five minutes. It uses the gateway JWT and the private cleanup token. External worker claims and finish requests are rejected.

Direct verification checks the pinned B2 version, byte ranges, Tink frames and source SHA-256. A checkpoint retains the hash state of complete blocks and the candidate version. The overlapping frame is verified again on resume. A failed invocation leaves the claim retryable after its 15-minute lease. Successful partial checks release the lease for the next scheduled invocation.

Monitor cron.job_run_details, HTTP status in net._http_response and cloud-storage logs. A zero-row cron run can mean no work was due. Check candidate ages, next_check, cleanup_pending, path_jobs and retired_versions before diagnosing a backlog. Investigate repeated failures without logging keys, tokens or signed URLs. Never mark an upload complete manually.

Apply the hosted_storage_verifier migration after staged_verification and deploy cloud-storage with JWT verification enabled. Preserve the existing storage roots and provider secrets. Verify scheduled HTTP responses and queue progress after deployment.
