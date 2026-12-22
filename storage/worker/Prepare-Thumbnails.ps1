$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$src=Join-Path $root 'modules/cloud-storage/android/src/main/java/app/cloudspace/storage'
$runtime=Join-Path $PSScriptRoot 'runtime'
$cache=Join-Path $env:USERPROFILE '.gradle/caches/modules-2/files-2.1/com.google.crypto.tink/tink-android/1.20.0'
$jar=(Get-ChildItem -LiteralPath $cache -File -Recurse -Filter 'tink-android-1.20.0.jar' | Select-Object -First 1).FullName
if (!$jar -or (Get-FileHash -LiteralPath $jar).Hash -ne '0341f5a23366370144733bc7edb1adee115c059928dad32e73fe59e3503d3485') {
    throw 'Expected the pinned Tink Android 1.20.0 library'
}
[void](New-Item -ItemType Directory -Force -Path $runtime)
Copy-Item -LiteralPath $jar -Destination (Join-Path $runtime 'tink.jar')
javac --release 21 -cp $jar -d $runtime "$src/EncryptedPart.java" "$src/BufferedRangeChannel.java" "$PSScriptRoot/CompactMedia.java"
if ($LASTEXITCODE -ne 0) { throw 'Failed to compile thumbnail worker' }
python -m pip install --only-binary=:all: --target "$runtime/python" --upgrade 'av==19.1.0' 'Pillow==13.0.0' 'pillow-heif==1.9.0'
if ($LASTEXITCODE -ne 0) { throw 'Failed to install thumbnail codecs' }
