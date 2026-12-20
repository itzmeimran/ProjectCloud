# Android regression evidence

A clean clone installed 904 packages, passed TypeScript and 15 application tests, and regenerated Android. After the initial checkout ran short of disk space and failed during native debug compilation, clean ARM64 debug and release builds passed at 54b4e92 in 28m41s. The clean clone then advanced to eabcde9 and rebuilt both in 14m27s. APKs under D:/ProjectCloud-build/verify-9ea6c9bb/android/app/build/outputs/apk contained only arm64-v8a native libraries. Debug measured 54,973,074 bytes and release 35,171,807 bytes. The release JS bundle was present. Store signing and physical installation remain open.

The JVM groups covered authenticated ranges and renewal, independent copy, thumbnail encryption and storage round trips. On the x86_64 emulator the media smoke rendered PDF page 250, checked image decoding, cache isolation, eviction, process cleanup, MP3 duration and sparse-video frame extraction.

An initial emulator disconnect interrupted the copy test. The repeat with tests/android/CopySmoke.kt passed upload retry, independently encrypted copy and download of 20,971,643 bytes using simulated HTTPS. Copy and download restarted from 10,485,760 bytes. The fixture checked the concurrency guard and rejected limit 5. Final SHA-256 was 32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e.

The small live emulator test used real Backblaze storage. A 32,769-byte upload, independent copy and byte-equal download passed. Both objects together charged 65,538 bytes and left zero reserved. Rename, access, favorite, search, trash, restore and bulk purge were exercised via the normal account API. Cleanup returned usage, item and outstanding path, retirement and thumbnail counts to zero. The first account was removed.

See the integration report for large transfer status. LiveTransfers.kt compares three nonsequential reads and the full download digest. A successful binary range check provides no evidence of video decoding. Reboot, network switching, authenticated app UI and a physical Android device remain separate tests.

## 18 December live acceptance

The 1,000,000,000-byte case resumed after an upload retry and an emulator restart during verification. All 30 parts reached B2. The signed verifier committed the object after retry. Android compared 100-byte reads at offset zero, 1,024 bytes before EOF and the midpoint. It then downloaded all bytes and compared SHA-256 with the source, yielding PASS. Project Cloud MCP measured exactly 1,000,000,000 committed bytes and 10,000,000,000 reserved for the separate running upload. After the 1 GB purge the same account had zero items, committed bytes, path jobs, retired versions and pending thumbnails. The larger reservation was preserved. Overnight interruption prevents using the run as a throughput benchmark.

## 19 December 10 GB outcome

LiveTransfers.kt completed multipart transmission with 299 parts, including restart after 285 confirmed parts. The hosted transfer recorded 10,000,000,000 bytes and ultimately failed. Verification did not complete before expiry. The range and download stages were never reached. No SHA-256 match is claimed at this size. The 1 GB result above remains valid. These checks used the fixture version at 314bfcf. Later native edits in other sessions were outside this run.
