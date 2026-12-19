param([Parameter(Mandatory)][ValidatePattern('^emulator-[0-9]+$')][string]$Serial)
$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
$package = 'app.cloudspace.sharingfixture'
$apk = & "$PSScriptRoot/build-transfer-fixture.ps1" -Source "$PSScriptRoot/SharingSmoke.kt" -Package $package -Application Fixture -Activity SharingSmoke
& $adb -s $Serial install -r $apk
if ($LASTEXITCODE) { throw 'Fixture install failed' }
& $adb -s $Serial shell pm clear $package
if ($LASTEXITCODE) { throw 'Fixture reset failed' }
& $adb -s $Serial shell am start -S -n "$package/.SharingSmoke"
if ($LASTEXITCODE) { throw 'Fixture launch failed' }
for ($i=0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  $result = & $adb -s $Serial shell run-as $package cat files/sharing-result 2>$null
  if ($result -eq 'PASS') { Write-Output 'PASS Android recipient-owned copy'; return }
  if ($result -like 'FAIL*') { throw $result }
}
throw 'No Android fixture result'
