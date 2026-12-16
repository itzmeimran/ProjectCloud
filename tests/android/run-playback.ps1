param([Parameter(Mandatory)][string]$Serial,[switch]$Gestures)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path "$PSScriptRoot/../..").Path
$out=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("playback-"+[guid]::NewGuid()))
$tools="$env:ANDROID_HOME/build-tools/36.0.0"
$jar="$env:ANDROID_HOME/platforms/android-36/android.jar"
function Assert-ProbeCommand {if($LASTEXITCODE){throw "Playback probe stage failed ($LASTEXITCODE)"}}
New-Item -ItemType Directory -Path "$out/assets" | Out-Null
Copy-Item "$repo/src/assets/motion-study.mp4","$repo/src/assets/studio-tone.mp3" "$out/assets"
'<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.cloudspace.probe"><uses-sdk android:minSdkVersion="28" android:targetSdkVersion="36"/><application android:debuggable="true"/><instrumentation android:name=".PlaybackProbe" android:targetPackage="app.projectcloud.mobile"/><instrumentation android:name=".GestureProbe" android:targetPackage="app.projectcloud.mobile"/></manifest>' | Set-Content "$out/AndroidManifest.xml" -Encoding ascii
javac --release 11 -classpath $jar -d $out "$PSScriptRoot/PlaybackProbe.java" "$PSScriptRoot/GestureProbe.java"
Assert-ProbeCommand
& "$tools/d8.bat" --lib $jar --min-api 28 --output $out "$out/app/cloudspace/probe/PlaybackProbe.class" "$out/app/cloudspace/probe/GestureProbe.class"
Assert-ProbeCommand
& "$tools/aapt2.exe" link -I $jar -A "$out/assets" --manifest "$out/AndroidManifest.xml" -o "$out/probe.apk"
Assert-ProbeCommand
jar uf "$out/probe.apk" -C $out classes.dex
Assert-ProbeCommand
& "$tools/apksigner.bat" sign --ks "$repo/android/app/debug.keystore" --ks-pass pass:android "$out/probe.apk"
Assert-ProbeCommand
$until=(Get-Date).AddMinutes(5)
while((adb -s $Serial shell getprop sys.boot_completed 2>$null) -ne "1"){
  if((Get-Date) -gt $until){throw "Android boot timed out"}
  Start-Sleep -Seconds 4
}
adb -s $Serial install -r "$out/probe.apk"
Assert-ProbeCommand
$probe=if($Gestures){"GestureProbe"}else{"PlaybackProbe"}
$report=adb -s $Serial shell am instrument -w "app.cloudspace.probe/.$probe"
$report
if(!($report -match 'INSTRUMENTATION_CODE: -1') -or ($report -match 'PASS').Count -ne 4){throw 'Playback verification failed'}
