# Opt-in media verification

Run from the repository root on a configured Windows test machine with a JDK, the Gradle 8.14.3 cache, the existing CloudSpace verifier Tink jar, Node and FFmpeg. Use a disposable CloudSpace account. The test contacts production and generates real provider traffic. It uploads the bundled MP4 and a 128 by 72 frame, both encrypted, with a combined plaintext limit below one million bytes. There is no arbitrary upload or deletion argument.

1. Run `./tests/live/prepare-media.ps1 -Out $work` with an absolute private scratch directory. Use a new directory. The script compiles the production Android encryption and seekable reader classes with the existing JVM callback stub.
2. Pipe a fresh test user access token to `node tests/live/media.mjs $work` through stdin. Use a secure credential source. Do not paste tokens in shell command lines, logs, or the repository. The verifier must be running.
3. Record the printed synthetic UUID. The runner requests trash and purge for that UUID only. If interrupted, check that UUID in the test library and remove only that test entry through normal file management.
4. Check the scheduled verifier and the pending queues. Purge acceptance is asynchronous. Check that the test UUID disappears from cloud_items, cloud_objects, media_derivatives and library_purges, then verify that its derivative cleanup record disappears after the lease and deletion delay. The completed transfer history can remain. Sign out only the test session.

The test compares four authenticated reads to the source and verifies the entire decrypted PNG. An unsigned request must fail. After trash, both new read grants must fail. Existing signed URLs can remain valid until expiry. This test does not issue or revoke a recipient share.
