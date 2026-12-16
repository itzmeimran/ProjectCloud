param([Parameter(Mandatory)][string]$Serial)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$lib = (Get-ChildItem "$env:USERPROFILE/.gradle/wrapper/dists/gradle-8.14.3-bin" -Filter 'kotlin-compiler-embeddable*.jar' -Recurse | Select-Object -First 1).Directory.FullName
$stdlib = (Get-ChildItem $lib -Filter 'kotlin-stdlib-*.jar' | Select-Object -First 1).FullName
$jar = Join-Path $env:ANDROID_HOME 'platforms/android-36/android.jar'
$out = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("cloud-media-"+[guid]::NewGuid()))
$src = "$repo/modules/cloud-media/android/src/main/java/app/projectcloud/media"
java -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath "$stdlib;$jar" -d "$out/smoke.jar" "$src/EncryptedMediaSource.kt" "$src/CipherCache.kt" "$src/Render.kt" "$repo/tests/android/MediaSmoke.kt"
if ($LASTEXITCODE) {exit $LASTEXITCODE}
$d8=(Get-ChildItem "$env:ANDROID_HOME/build-tools" -Recurse -Filter d8.bat | Sort-Object FullName -Descending | Select-Object -First 1).FullName
& $d8 --min-api 28 --lib $jar --output "$out/media.jar" "$out/smoke.jar" $stdlib
if ($LASTEXITCODE) {exit $LASTEXITCODE}
$dir='/data/local/tmp/'+$out.Name
adb -s $Serial shell mkdir $dir
adb -s $Serial push "$out/media.jar" "$dir/media.jar"
adb -s $Serial push "$repo/src/assets/motion-study.mp4" "$dir/sample.mp4"
adb -s $Serial push "$repo/src/assets/studio-tone.mp3" "$dir/sample.mp3"
adb -s $Serial shell chmod 444 "$dir/media.jar"
adb -s $Serial shell "CLASSPATH=$dir/media.jar app_process /system/bin app.projectcloud.media.MediaSmokeKt $dir"
exit $LASTEXITCODE
