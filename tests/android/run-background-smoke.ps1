param([Parameter(Mandatory)][ValidatePattern('^emulator-[0-9]+$')][string]$Serial, [string]$Apk)
$ErrorActionPreference = 'Stop'
$package = 'app.cloudspace.bgsmoke'
function Invoke-BackgroundDevice {
  $output = & adb -s $Serial @args
  if ($LASTEXITCODE) { throw "Emulator command failed: $args" }
  return $output
}
function Wait-BackgroundFile([string]$Name) {
  for ($attempt = 0; $attempt -lt 45; $attempt++) {
    $value = Invoke-BackgroundDevice shell "run-as $package sh -c 'if test -s files/$Name; then cat files/$Name; fi'"
    if ($value) { return $value }
    Start-Sleep -Seconds 1
  }
  throw "Missing fixture marker $Name"
}
if (Invoke-BackgroundDevice shell pm list packages $package) { throw 'An existing test fixture is installed.' }
if (!(Invoke-BackgroundDevice shell dumpsys power | Select-String 'mWakefulness=Awake')) { throw 'Start with an awake emulator.' }
if (!$Apk) {
  $Apk = & "$PSScriptRoot/build-transfer-fixture.ps1" -Source "$PSScriptRoot/BackgroundSmoke.kt" -Package $package -Application Fixture -Activity Smoke
}
Invoke-BackgroundDevice install $Apk
try {
  foreach ($direction in 'upload','download') {
    Invoke-BackgroundDevice shell am start -S -W -n "$package/.Smoke" --es direction $direction
    $id = Wait-BackgroundFile "${direction}Id"
    if ($id -notmatch '^[a-f0-9-]{36}$') { throw 'Bad job ID' }
    if ((Wait-BackgroundFile 'renewed') -ne 'ok') { throw 'Service did not request renewal' }
    $service = Invoke-BackgroundDevice shell dumpsys activity services $package
    if (!($service | Select-String 'isForeground=true')) { throw 'No foreground service' }
    if ($direction -eq 'upload') {
      Invoke-BackgroundDevice shell input keyevent KEYCODE_SLEEP
    } else {
      Invoke-BackgroundDevice shell input keyevent KEYCODE_HOME
    }
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
      Start-Sleep -Seconds 1
      $job = Invoke-BackgroundDevice shell run-as $package cat "no_backup/transfers/$id/job.json" | ConvertFrom-Json
      if ($job.state -ne 'running') { break }
    }
    if ($job.state -ne 'complete' -or $job.done -ne 20971643) { throw "$direction stopped at $($job.done) bytes" }
    if ($direction -eq 'upload') {
      if (!(Invoke-BackgroundDevice shell dumpsys power | Select-String 'mWakefulness=Asleep|mWakefulness=Dozing')) { throw 'Display woke during test' }
      Invoke-BackgroundDevice shell input keyevent KEYCODE_WAKEUP
    } else {
      $expected = (Invoke-BackgroundDevice shell run-as $package sha256sum files/source).Split(' ')[0]
      $actual = (Invoke-BackgroundDevice shell run-as $package sha256sum "no_backup/transfers/$id/content").Split(' ')[0]
      if ($expected -ne $actual) { throw 'Downloaded content changed' }
    }
    Write-Output "PASS $direction $($job.done) bytes with interactive session cleared"
  }
} finally {
  Invoke-BackgroundDevice shell input keyevent KEYCODE_WAKEUP
  Invoke-BackgroundDevice uninstall $package
}
