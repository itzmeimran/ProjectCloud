# Opt-in media verification

Run from the repository root on a configured Windows test machine with a JDK, the Gradle 8.14.3 cache, the existing CloudSpace verifier Tink jar, Node and FFmpeg. Use a disposable CloudSpace account. The test contacts production and generates real provider traffic. It uploads the bundled MP4 and a 128 by 72 frame, both encrypted, with a combined plaintext limit below one million bytes. There is no arbitrary upload or deletion argument.

1. Run `./tests/live/prepare-media.ps1 -Out $work` with an absolute private scratch directory. Use a new directory. The script compiles the production Android encryption and seekable reader classes with the existing JVM callback stub.
2. Pipe a fresh test user access token to `node tests/live/media.mjs $work` through stdin. Use a secure credential source. Do not paste tokens in shell command lines, logs, or the repository. The verifier must be running.
3. Record the printed synthetic UUID. The runner requests trash and purge for that UUID only. If interrupted, check that UUID in the test library and remove only that test entry through normal file management.
4. Check the scheduled verifier and the pending queues. Purge acceptance is asynchronous. Check that the test UUID disappears from cloud_items, cloud_objects, media_derivatives and library_purges, then verify that its derivative cleanup record disappears after the lease and deletion delay. The completed transfer history can remain. Sign out only the test session.

The test compares four authenticated reads to the source and verifies the entire decrypted PNG. An unsigned request must fail. After trash, both new read grants must fail. Existing signed URLs can remain valid until expiry. This test does not issue or revoke a recipient share.

## Optional Android checks

Use a disposable API 34 emulator only. Build Playback.kt with tests/android/build-transfer-fixture.ps1 using package app.cloudspace.playtest, application Fixture and activity Playback. Install the returned debug APK. Pass the emulator serial as the argument after the scratch path to media.mjs. The runner pipes one test grant to the isolated package, removes it after consumption, plays the muted clip and reports first frame, seek and traffic. Uninstall the fixture when done.

For the separately authorized binary tests use the same builder with LiveTransfers.kt, app.cloudspace.live, LiveApplication and LiveTransfers. Pipe owner and token as private JSON via run-as to files/session. Refresh atomically before expiry. Launch .LiveTransfers with the long extra bytes set to 32769, 1000000000 or 10000000000. Each size reuses its existing job markers. The smallest size adds an independent copy. The result under files/<bytes>/result must say PASS. The ranges marker verifies three reads. A stalled transfer requires checking the 24-hour reservation deadline before retrying. Cancel incomplete versions through cloud-storage, trash and purge completed disposable records through cloud_manage, verify zero quota and drained cleanup, then remove the account and uninstall the fixture. Never reuse this debug fixture for a personal account.
