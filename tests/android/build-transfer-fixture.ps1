param([string]$Source,[string]$Package,[string]$Application,[string]$Activity)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$dir = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("cloud-transfer-"+[guid]::NewGuid()))).FullName
$src = New-Item -ItemType Directory -Path "$dir/src/main/java" -Force
$storage = "$repo/modules/cloud-storage/android/src/main/java/app/cloudspace/storage"
foreach ($file in 'PartWorker.kt','Transfers.kt','TransferCommands.kt','UploadRecovery.kt','UploadInput.kt','TransferNotifications.kt','UploadSlots.kt','UploadTotals.kt','TransferGrant.kt','TransferService.kt','MediaCaptureTime.kt','EncryptedPart.java','PartSpec.kt','PartTransport.kt','BucketUrl.kt') {
  Copy-Item "$storage/$file" $src.FullName
}
if ($Package -in 'app.cloudspace.live','app.cloudspace.playtest') {
  Copy-Item "$storage/BufferedRangeChannel.java" $src.FullName
  Copy-Item "$repo/modules/cloud-media/android/src/storage/java/app/projectcloud/media/SeekableStorageSource.kt" $src.FullName
}
Copy-Item -LiteralPath $Source -Destination $src.FullName
if ($Package -eq 'app.cloudspace.bgsmoke') {
  Copy-Item "$PSScriptRoot/CopySmoke.kt" $src.FullName
}
@'
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = 'StorageSmoke'
'@ | Set-Content -Encoding ascii "$dir/settings.gradle"
@'
android.useAndroidX=true
'@ | Set-Content -Encoding ascii "$dir/gradle.properties"
@"
plugins {
 id 'com.android.application' version '8.11.0'
 id 'org.jetbrains.kotlin.android' version '2.1.20'
}
android {
 namespace '$Package'
 compileSdk 36
 defaultConfig { minSdk 24; targetSdk 36 }
 compileOptions { sourceCompatibility JavaVersion.VERSION_17; targetCompatibility JavaVersion.VERSION_17 }
}
dependencies {
 implementation 'com.google.crypto.tink:tink-android:1.20.0'
 implementation 'androidx.work:work-runtime-ktx:2.10.1'
 implementation 'androidx.exifinterface:exifinterface:1.4.1'
}
android.kotlinOptions.jvmTarget = '17'
"@ | Set-Content -Encoding ascii "$dir/build.gradle"
@"
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC"/>
  <application android:allowBackup="false" android:name=".$Application">
    <service android:name="app.cloudspace.storage.TransferService" android:exported="false" android:foregroundServiceType="dataSync"/>
    <activity android:name=".$Activity" android:exported="true"/>
  </application>
</manifest>
"@ | Set-Content -Encoding ascii "$dir/src/main/AndroidManifest.xml"
# The fixture uses the Android 8.11 plugin. Reuse its Gradle 8 cache when
# the main Expo project has moved on to a newer wrapper.
$gradleHome = if ($env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME } else { Join-Path $HOME '.gradle' }
$gradle = Get-ChildItem -Path "$gradleHome/wrapper/dists/gradle-8.14.3-bin/*/gradle-8.14.3/bin/gradle.bat" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (!$gradle) { $gradle = "$repo/android/gradlew.bat" }
& $gradle -p $dir --offline --max-workers=1 assembleDebug | Out-Host
if ($LASTEXITCODE) { throw 'Fixture build failed' }
Join-Path $dir "build/outputs/apk/debug/StorageSmoke-debug.apk"
