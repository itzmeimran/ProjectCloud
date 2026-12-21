param([Parameter(Mandatory)][string]$Out)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$lib=(Get-ChildItem "$env:USERPROFILE/.gradle/wrapper/dists/gradle-8.14.3-bin" -Filter 'kotlin-compiler-embeddable*.jar' -Recurse | Select-Object -First 1).Directory.FullName
$stdlib=(Get-ChildItem $lib -Filter 'kotlin-stdlib-*.jar' | Select-Object -First 1).FullName
$tink="$env:LOCALAPPDATA/CloudSpace/tink.jar"
$cp="$Out;$stdlib;$tink"
New-Item -ItemType Directory -Path $Out -Force | Out-Null
$storage="$root/modules/cloud-storage/android/src/main/java/app/cloudspace/storage"
javac -cp $cp -d $Out "$root/tests/android/MediaDataSource.java" "$storage/EncryptedPart.java" "$storage/BufferedRangeChannel.java"
if($LASTEXITCODE){throw 'Java build failed'}
java -Xmx384m -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath $cp -d $Out "$root/modules/cloud-storage/android/src/main/java/app/cloudspace/storage/BucketUrl.kt" "$root/modules/cloud-media/android/src/storage/java/app/projectcloud/media/SeekableStorageSource.kt"
if($LASTEXITCODE){throw 'Kotlin build failed'}
javac -cp $cp -d $Out "$PSScriptRoot/MediaCipher.java"
if($LASTEXITCODE){throw 'Bridge build failed'}
ffmpeg -loglevel error -threads 1 -i "$root/src/assets/motion-study.mp4" -frames:v 1 -vf scale=128:72 -threads 1 -y "$Out/frame.png"
if($LASTEXITCODE){throw 'Frame extraction failed'}
Set-Content -Path "$Out/classpath.txt" -Value $cp
