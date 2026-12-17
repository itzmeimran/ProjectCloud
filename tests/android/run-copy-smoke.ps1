param([Parameter(Mandatory)][ValidatePattern('^emulator-[0-9]+$')][string]$Serial)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$adb = Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
function Invoke-SmokeDevice {
  $output = & $adb -s $Serial @args
  if ($LASTEXITCODE) { throw "Android fixture command failed: $args" }
  return $output
}
if ((Invoke-SmokeDevice shell getprop sys.boot_completed) -ne '1') { throw 'Wait for emulator boot' }
$dir = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("cloud-copy-"+[guid]::NewGuid()))).FullName
$src = New-Item -ItemType Directory -Path "$dir/src/main/java" -Force
$storage = "$repo/modules/cloud-storage/android/src/main/java/app/cloudspace/storage"
foreach ($file in 'PartWorker.kt','Transfers.kt','EncryptedPart.java','PartSpec.kt','PartTransport.kt','BucketUrl.kt') {
  Copy-Item "$storage/$file" $src.FullName
}
Copy-Item "$PSScriptRoot/CopySmoke.kt" $src.FullName
@'
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = 'StorageSmoke'
'@ | Set-Content -Encoding ascii "$dir/settings.gradle"
@'
android.useAndroidX=true
'@ | Set-Content -Encoding ascii "$dir/gradle.properties"
@'
plugins {
 id 'com.android.application' version '8.11.0'
 id 'org.jetbrains.kotlin.android' version '2.1.20'
}
android {
 namespace 'app.cloudspace.smoke'
 compileSdk 36
 defaultConfig { minSdk 24; targetSdk 36 }
 compileOptions { sourceCompatibility JavaVersion.VERSION_17; targetCompatibility JavaVersion.VERSION_17 }
}
dependencies {
 implementation 'com.google.crypto.tink:tink-android:1.20.0'
 implementation 'androidx.work:work-runtime-ktx:2.10.1'
}
android.kotlinOptions.jvmTarget = '17'
'@ | Set-Content -Encoding ascii "$dir/build.gradle"
@'
<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/><application android:name=".Fixture"><activity android:name=".Smoke" android:exported="true"/></application></manifest>
'@ | Set-Content -Encoding ascii "$dir/src/main/AndroidManifest.xml"
& "$repo/android/gradlew.bat" -p $dir --offline --max-workers=1 assembleDebug
if ($LASTEXITCODE) { throw 'Fixture build failed' }
Invoke-SmokeDevice install -r "$dir/build/outputs/apk/debug/StorageSmoke-debug.apk"
# Reset the synthetic fixture only. Never access the actual application package.
Invoke-SmokeDevice shell pm clear app.cloudspace.smoke
function Start-SmokeStage([string]$Stage) {
  Invoke-SmokeDevice shell am start -S --user 0 -n app.cloudspace.smoke/.Smoke --es action $Stage
}
function Wait-SmokeFile([string]$Path) {
  for ($i=0; $i -lt 100; $i++) {
    $found = Invoke-SmokeDevice shell "run-as app.cloudspace.smoke sh -c 'if test -f $Path; then echo found; fi'"
    if ($found -eq 'found') { return }
    Start-Sleep -Seconds 2
  }
  throw "Timed out waiting for $Path"
}
function Read-SmokeJob([string]$JobId) {
  Invoke-SmokeDevice shell run-as app.cloudspace.smoke cat "no_backup/transfers/$JobId/job.json" | ConvertFrom-Json
}
$ids = @{}
foreach ($stage in 'upload','copy','download') {
  Start-SmokeStage $stage
  $file = "files/${stage}Id"
  Wait-SmokeFile $file
  $id = Invoke-SmokeDevice shell run-as app.cloudspace.smoke cat $file
  if ($id -notmatch '^[a-f0-9-]{36}$' -or $ids.Values -contains $id) { throw "Invalid job ID for $stage" }
  $ids[$stage] = $id
  if ($stage -eq 'upload') {
    Wait-SmokeFile 'files/rejectedVersion'
    for ($i=0; $i -lt 60; $i++) {
      $job = Read-SmokeJob $id
      if ($job.state -eq 'failed') { break }
      Start-Sleep -Seconds 1
    }
    if ($job.state -ne 'failed' -or $job.version -ne $id) { throw 'Expected initial reservation failure' }
    Start-SmokeStage retryUpload
    Wait-SmokeFile 'files/retryStarted'
  }
  if ($stage -ne 'upload') {
    Wait-SmokeFile "files/hold-$stage"
    Invoke-SmokeDevice shell am force-stop app.cloudspace.smoke
    $job = Read-SmokeJob $id
    if ($job.state -ne 'running' -or $job.next -ne 3 -or $job.done -ne 10485760) {
      throw "$stage did not persist the two-part checkpoint"
    }
    if ($stage -eq 'copy') {
      if (!$job.pendingPut -or $job.copyFrom -ne $uploadVersion) { throw 'Missing ambiguous PUT' }
      Invoke-SmokeDevice shell run-as app.cloudspace.smoke test -f files/receipt3
    } else {
      $tail = Invoke-SmokeDevice shell run-as app.cloudspace.smoke stat -c %s "no_backup/transfers/$id/content.partial"
      if ([long]$tail -le $job.done -or $job.version -ne $ids.copy) { throw 'Missing interrupted download tail' }
    }
    Write-Output "PASS interrupted $stage at $($job.done) bytes"
    Start-SmokeStage recover
  }
  for ($i=0; $i -lt 150; $i++) {
    Start-Sleep -Seconds 3
    $job = Read-SmokeJob $id
    if ($job.state -eq 'complete') { break }
    if ($job.state -ne 'running') { throw "$stage stopped: $($job.state)" }
  }
  if ($job.state -ne 'complete' -or $job.done -ne 20971643) { throw "Incomplete $stage" }
  if ($stage -eq 'upload') {
    $uploadVersion = $job.version
    if ($uploadVersion -eq $id) { throw 'Retried terminal reservation reused the old version' }
    Write-Output 'PASS terminal upload retry used a new version under the original queue job'
  }
  Write-Output "PASS $stage $id $($job.done) bytes"
}
$hash = Invoke-SmokeDevice shell run-as app.cloudspace.smoke sha256sum "no_backup/transfers/$id/content"
if ($hash -notmatch '^32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e ') { throw 'Download mismatch' }
Write-Output "PASS independent copy and download $hash"
