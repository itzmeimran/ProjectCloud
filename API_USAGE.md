# ProjectCloud API usage and recovery

## December 24, 2026

PostgreSQL restarted at 05:00:57 UTC. The user confirmed sign-in worked again. Before the restart, even a direct Auth health request sometimes exceeded 30 seconds. Overlapping verifier cleanup queries waited on the same rows for up to 16.8 seconds. High traffic and lock waits were observed, but the cause of the wider slowdown remains unconfirmed. The heaviest upload traffic had already subsided when login was slow.

### What generated the traffic

Approximate counts from rolling 24-hour Supabase logs around 05:06 UTC. A storage request can produce additional internal requests, so these figures overlap.

| Endpoint | Requests | Main source |
| --- | ---: | --- |
| cloud-storage | 81,585 | File operations and background work |
| Auth user | 70,206 | Almost all came from the Edge runtime |
| cloud_account | 69,818 | Storage authorization plus account refreshes |
| cloud_items | 927 | 603 Home summary pages and 262 ID-only pages |
| cloud_browse | 769 | File lists and Home sections, peaking at 72 per minute |

### Live server and worker

- Storage version 18 requires gateway JWT verification. Each user request checks a single profile ID under the caller's token and the restrictive active-session policy. Keep both own_profile and active_session enabled. Quota enforcement stays in the reservation, upload and finalization paths. Never reuse a successful access decision across requests.
- The deployed package retains the previous production handling of shared originals. Before deploying the entire workspace function, verify that the workspace controls migration has created public.cloud_original_limits. That table was absent during this rollout.
- One Windows listener scans when idle. The installed verifier retains two streaming slots. The repository supports four. Nonce insertion stays mandatory and only one transaction at a time attempts expiry cleanup.
- Staging cleanup claims up to 36 expired parts, releases its database connection during provider work and removes only matching completed claims. Interrupted claims are eligible again after three minutes. Compare the actual pending count with the scheduled response. A successful HTTP status alone does not establish progress.
- New file path checks visit only ancestors. Folder changes still check descendants. The path worker refills up to 16 jobs when eligible work runs out.

### Client release

- Home requests six totals in one call instead of downloading batches of 500 records. Detailed inventory remains available on demand.
- Automatic upload updates refresh lists immediately and then at most once per ten seconds during a burst. Explicit refresh stays immediate. Backup reconciliation requests up to 1,000 IDs per page.
- New Android staged uploads may get their first lease during reservation. Older servers and retries keep the separate lease flow. A normal one-part upload uses three storage requests instead of four, excluding the provider PUT.
- Login requests have a 20-second per-request timeout. Device unlock performs one live user check.

### Follow-up checks

Compare equal upload workloads before and after release. Count user lookups and account summaries from the Edge runtime separately from direct app logins. Inspect response errors and latency along with counts. Check that successful transfers continue, expired staging parts drain, and the most recent worker request advances. Use aggregate counts only. Do not record tokens, file paths or account identifiers.
