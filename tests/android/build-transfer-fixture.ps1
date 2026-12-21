param([string]$Source,[string]$Package,[string]$Application,[string]$Activity)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$dir = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("cloud-transfer-"+[guid]::NewGuid()))).FullName
$src = New-Item -ItemType Directory -Path "$dir/src/main/java" -Force
$storage = "$repo/modules/cloud-storage/android/src/main/java/app/cloudspace/storage"
foreach ($file in 'PartWorker.kt','Transfers.kt','TransferNotifications.kt','UploadSlots.kt','MediaCaptureTime.kt','EncryptedPart.java','PartSpec.kt','PartTransport.kt','BucketUrl.kt') {
  Copy-Item "$storage/$file" $src.FullName
}
if ($Package -in 'app.cloudspace.live','app.cloudspace.playtest') {
  Copy-Item "$repo/modules/cloud-media/android/src/storage/java/app/projectcloud/media/SeekableStorageSource.kt" $src.FullName
}
Copy-Item -LiteralPath $Source -Destination $src.FullName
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
<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/><uses-permission android:name="android.permission.INTERNET"/><application android:allowBackup="false" android:name=".$Application"><activity android:name=".$Activity" android:exported="true"/></application></manifest>
"@ | Set-Content -Encoding ascii "$dir/src/main/AndroidManifest.xml"
& "$repo/android/gradlew.bat" -p $dir --offline --max-workers=1 assembleDebug | Out-Host
if ($LASTEXITCODE) { throw 'Fixture build failed' }
Join-Path $dir "build/outputs/apk/debug/StorageSmoke-debug.apk"
