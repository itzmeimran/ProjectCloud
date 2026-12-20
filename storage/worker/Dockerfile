# syntax=docker/dockerfile:1.6
# Build from the repository root with -f storage/worker/Dockerfile.
FROM eclipse-temurin:21-jdk-jammy AS compiler
WORKDIR /build
ADD --checksum=sha256:0341f5a23366370144733bc7edb1adee115c059928dad32e73fe59e3503d3485 https://repo.maven.apache.org/maven2/com/google/crypto/tink/tink-android/1.20.0/tink-android-1.20.0.jar tink.jar
COPY modules/cloud-storage/android/src/main/java/app/cloudspace/storage/EncryptedPart.java .
COPY storage/worker/VerifyObject.java storage/tests/StreamCheck.java ./
RUN javac --release 21 -cp tink.jar -d classes EncryptedPart.java VerifyObject.java StreamCheck.java && java -Xmx96m -cp classes:tink.jar app.cloudspace.storage.StreamCheck 33554433 && chmod 0444 tink.jar

FROM denoland/deno:bin-2.9.9 AS deno
FROM eclipse-temurin:21-jre-jammy
COPY --from=deno /deno /usr/local/bin/deno
WORKDIR /opt/cloudspace
COPY --from=compiler /build/classes ./classes
COPY --from=compiler /build/tink.jar .
COPY storage/worker/run.ts storage/worker/watch.ts ./storage/worker/
COPY supabase/functions/cloud-storage/format.mjs supabase/functions/cloud-storage/workerAuth.ts ./supabase/functions/cloud-storage/
ENV DENO_DIR=/opt/cloudspace/deno-cache CLOUD_VERIFIER_CLASSPATH=/opt/cloudspace/classes:/opt/cloudspace/tink.jar
RUN useradd --system --create-home verifier && mkdir -p "$DENO_DIR" && chown verifier "$DENO_DIR"
USER verifier
RUN deno cache --no-config --no-lock storage/worker/run.ts storage/worker/watch.ts
ENTRYPOINT ["deno","run","--cached-only","--no-prompt","--no-config","--no-lock","--allow-run=java","--allow-env=CLOUD_STORAGE_ROOTS,CLOUD_STORAGE_ACTIVE_KEY,CLOUD_GATEWAY_ANON,CLOUD_VERIFIER_CLASSPATH","--allow-net=eoneamhdbajbgvetxdav.supabase.co,s3.eu-central-003.backblazeb2.com","storage/worker/run.ts"]
CMD ["--watch"]
