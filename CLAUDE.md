# CloudSpace repository instructions

## Required handoff to main

Every worktree must update the local main branch whenever a session finishes or work winds down, including when the broader phase continues.

1. Review the diff and run checks appropriate to the changes. Commit the session’s work on its branch. Stage only files or hunks belonging to the session. Preserve unrelated edits, secrets and local build artifacts outside the commit.
2. Locate the worktree holding main with `git worktree list`. Integrate the completed commits into main before ending the session. Prefer a fast-forward when possible. If branches diverged, review the changes and merge without discarding other work.
3. Verify that main contains the delivered commits and run the relevant checks on the integrated result. Report the commit IDs and test results.
4. If conflicts, failing checks or another active operation prevent safe integration, preserve the work on its branch and report the exact blocker. Do not claim main is current until verified.

Updating local main does not authorize a remote push or deployment. Never force-push or discard another session’s work.
