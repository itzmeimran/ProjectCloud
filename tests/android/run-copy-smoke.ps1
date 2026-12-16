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
foreach ($file in 'PartWorker.kt','Transfers.kt','EncryptedPart.java','PartSpec.kt','PartTransport.kt') {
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
& "$repo/android/gradlew.bat" -p $dir --offline assembleDebug
if ($LASTEXITCODE) { throw 'Fixture build failed' }
Invoke-SmokeDevice install -r "$dir/build/outputs/apk/debug/StorageSmoke-debug.apk"
# Reset the synthetic fixture only. Never access the actual application package.
Invoke-SmokeDevice shell pm clear app.cloudspace.smoke
function Start-SmokeStage([string]$Stage, [string]$Pattern) {
  Invoke-SmokeDevice shell am start -S -W --user 0 -n app.cloudspace.smoke/.Smoke --es action $Stage
  $processId = Invoke-SmokeDevice shell pidof app.cloudspace.smoke
  for ($i=0; $i -lt 100; $i++) {
    Start-Sleep -Seconds 3
    $log = Invoke-SmokeDevice logcat -d "--pid=$processId" -s CloudQueueSmoke
    if ($log -match 'FAIL') { throw ($log -join [Environment]::NewLine) }
    if ($log -match $Pattern) { return }
  }
  throw "Timed out waiting for $Stage"
}
Start-SmokeStage upload 'PASS sha256='
Start-SmokeStage copy 'PASS independent copy'
Start-SmokeStage download 'read complete'
$id = Invoke-SmokeDevice shell run-as app.cloudspace.smoke cat files/downloadId
if ($id -notmatch '^[a-f0-9-]{36}$') { throw 'Missing download' }
for ($i=0; $i -lt 100; $i++) {
  Start-Sleep -Seconds 3
  $job = Invoke-SmokeDevice shell run-as app.cloudspace.smoke cat "no_backup/transfers/$id/job.json" | ConvertFrom-Json
  if ($job.state -eq 'complete') { break }
  if ($job.state -ne 'running') { throw "Download stopped: $($job.state)" }
}
if ($job.state -ne 'complete') { throw 'Download timeout' }
$hash = Invoke-SmokeDevice shell run-as app.cloudspace.smoke sha256sum "no_backup/transfers/$id/content"
if ($hash -notmatch '^32f0d95b0f2e8e827c59e09ae641d5fa1b4ea7be0d9b9d11ac5440440f359c5e ') { throw 'Download mismatch' }
Write-Output "PASS independent copy and download $hash"
