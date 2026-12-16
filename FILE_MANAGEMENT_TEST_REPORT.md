# File management implementation and verification

## Delivered and tested

| Area | Local evidence |
| --- | --- |
| Folder and file operations | Synthetic PostgreSQL tests created nested folders, copied folder metadata, rejected duplicate names and cycles, renamed and moved a 10,000,000,000-byte file and compared its complete object mapping before and after. No provider or file payload was present in the harness. |
| Bulk consistency and quota | Unauthorized mixed selections rolled back. A folder copy encountering a file rolled back. Two PostgreSQL 17.12 connections exercised competing opposite moves and competing 60 GB reservations against a 100 GB quota. |
| Browse and access | Tests queried 1,500 synthetic documents, bounded page size and deep offsets, ascending and descending names, literal wildcard characters, file type, case-insensitive search, favorites, recent access, breadcrumbs and aggregate size. A named recipient grant exposed the authorized item until expiry. A revoked session lost access. |
| Trash | Tests covered nested and independently trashed items, restoration conflicts, fallback to root, repeated permanent deletion, queued-state visibility, preserved file size and mapping, and denied restore after a purge request. |
| Android client boundary | Five Node test cases passed. One uses a native queue double to check account and destination mapping, download UUID, progress and partial acceptance when a later enqueue fails. The existing local model and session tests also passed. |
| Compilation | TypeScript compiled the integrated app with `--noEmit`. |

## Reproduction

From this worktree, run the following commands with the existing app dependencies installed. The PostgreSQL harnesses require the isolated dependencies described in the project's database architecture notes. The native race harness uses the Windows embedded PostgreSQL distribution. All database fixtures are synthetic.

```powershell
node node_modules/typescript/bin/tsc --noEmit
node node_modules/tsx/dist/cli.mjs --test tests/*.test.ts
$env:NODE_PATH = Join-Path $env:TEMP 'cloudspace-audit-pg/node_modules'
node supabase/tests/run.cjs
node supabase/tests/concurrency.cjs
```

## Remaining integration and verification

- A device was unavailable for UI verification. The account and metadata RPCs, Open Design screens, persisted view modes, native queue and account-switch behavior need an integrated Android and staging PostgREST run. Legacy local-only files and incomplete jobs need a product migration decision.
- The secure-storage branch must register its native session adapter and supply the Edge Function and verifier. Upload, download, preview thumbnails, provider cleanup, encrypted file copy, native job recovery after process death and partial failures at B2 remain unverified here. The copy and sharing services need implementations. Read-only recipient metadata follows direct grants.
- File purge requests retain quota and locators until worker confirmation. The worker must process the private queue and reconcile provider versions, thumbnails and encryption metadata. Retention scheduling and the proposed 30-day setting await approval.
- Paging was tested for correctness. Production query plans, deep-offset latency, substring index use, backfill lock time and throughput still need measurements with representative staging data. The optional trigram index is created when PostgreSQL supplies the extension.
- Existing diagnostic, account and storage branches retain their own release gates. Production access in this session was limited to a read-only policy catalog query.

