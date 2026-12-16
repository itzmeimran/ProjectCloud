param([Parameter(Mandatory)][string]$Serial,[Parameter(Mandatory)][string]$Fixtures)
$ErrorActionPreference='Stop'
$work=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("decoder-"+[guid]::NewGuid()))
$tools="$env:ANDROID_HOME/build-tools/36.0.0"
$jar="$env:ANDROID_HOME/platforms/android-36/android.jar"
javac --release 11 -classpath $jar -d $work "$PSScriptRoot/DecoderProbe.java"
if($LASTEXITCODE){exit 1}
& "$tools/d8.bat" --lib $jar --min-api 35 --output "$work/check.jar" "$work/DecoderProbe.class"
if($LASTEXITCODE){exit 1}
$dest='/data/local/tmp/'+$work.Name
adb -s $Serial shell mkdir $dest
if($LASTEXITCODE){exit 1}
adb -s $Serial push "$work/check.jar" "$Fixtures/chart.heic" "$Fixtures/chart.dng" "$Fixtures/protected.pdf" "$dest/"
if($LASTEXITCODE){exit 1}
adb -s $Serial shell chmod 444 "$dest/check.jar"
$report=adb -s $Serial shell "CLASSPATH=$dest/check.jar app_process /system/bin DecoderProbe $dest"
$report
if($LASTEXITCODE -or !($report -match 'correct rendered')){throw 'API 35+ password verification failed'}
