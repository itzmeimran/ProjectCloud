param([Parameter(Mandatory)][string]$StorageRepo,[Parameter(Mandatory)][string]$TinkJar)
$ErrorActionPreference='Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$lib=(Get-ChildItem "$env:USERPROFILE/.gradle/wrapper/dists/gradle-8.14.3-bin" -Filter 'kotlin-compiler-embeddable*.jar' -Recurse | Select-Object -First 1).Directory.FullName
$stdlib=(Get-ChildItem $lib -Filter 'kotlin-stdlib-*.jar' | Select-Object -First 1).FullName
$jar=Join-Path $env:ANDROID_HOME 'platforms/android-36/android.jar'
$out=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("media-storage-"+[guid]::NewGuid()))
$storage="$StorageRepo/modules/cloud-storage/android/src/main/java/app/cloudspace/storage"
javac -cp $TinkJar -d $out "$repo/tests/android/MediaDataSource.java" "$storage/EncryptedPart.java" "$storage/BufferedRangeChannel.java"
if($LASTEXITCODE){exit $LASTEXITCODE}
$src="$repo/modules/cloud-media/android/src"
java -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath "$stdlib;$TinkJar;$out;$jar" -d "$out/test.jar" "$src/main/java/app/projectcloud/media/EncryptedMediaSource.kt" "$src/storage/java/app/projectcloud/media/StorageReadSession.kt" "$src/storage/java/app/projectcloud/media/StorageThumbnail.kt" "$StorageRepo/modules/cloud-storage/android/src/main/java/app/cloudspace/storage/BucketUrl.kt" "$repo/tests/StorageRoundTrip.kt" "$repo/tests/android/SeekableRoundTrip.kt" "$src/storage/java/app/projectcloud/media/SeekableStorageSource.kt"
if($LASTEXITCODE){exit $LASTEXITCODE}
java -cp "$out/test.jar;$stdlib;$out;$TinkJar;$jar" app.projectcloud.media.StorageRoundTripKt
exit $LASTEXITCODE
