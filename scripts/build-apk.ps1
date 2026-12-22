$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$config = (Get-Content -LiteralPath (Join-Path $root 'app.json') -Raw | ConvertFrom-Json).expo
if ($config.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a MAJOR.MINOR.PATCH app version.' }
$buildRoot = 'D:\ProjectCloud-build'
$env:GRADLE_USER_HOME = Join-Path $buildRoot 'gradle'
$env:TEMP = Join-Path $buildRoot 'temp'
$env:TMP = $env:TEMP
$env:NODE_ENV = 'production'
$output = Join-Path $buildRoot 'apk'
$cmakeStagingRoot = Join-Path $buildRoot 'native'
New-Item -ItemType Directory -Force -Path $env:GRADLE_USER_HOME,$env:TEMP,$output | Out-Null

$lockPath = Join-Path $buildRoot 'apk-build.lock'
try {
    $buildLock = [System.IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
    throw "Could not lock the APK build directory. Only one APK build can use $buildRoot at a time. $($_.Exception.Message)"
}

try {
    $expoCli = Join-Path $root 'node_modules/expo/bin/cli'
    & node $expoCli prebuild $root --platform android --no-install --no-clean
    if ($LASTEXITCODE) { exit $LASTEXITCODE }

    Push-Location (Join-Path $root 'android')
    try {
        # Extract ARM64 libraries so translated Android devices can load React Native.
        & .\gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a' '-Pandroid.injected.build.abi=arm64-v8a' '-Pandroid.injected.testOnly=false' '-Pexpo.useLegacyPackaging=true' "-PprojectCloudCmakeStagingRoot=$cmakeStagingRoot" --max-workers=2 --project-cache-dir (Join-Path $buildRoot 'project-cache')
        if ($LASTEXITCODE) { exit $LASTEXITCODE }

        $redirect = Get-Item 'app/build/intermediates/apk_ide_redirect_file/release/createReleaseApkListingFileRedirect/redirect.txt'
        $listing = (Get-Content $redirect.FullName | Where-Object { $_ -like 'listingFile=*' }) -replace '^listingFile=', ''
        $metadata = Get-Item (Join-Path $redirect.DirectoryName $listing)
        $release = (Get-Content $metadata.FullName -Raw | ConvertFrom-Json).elements[0]
        if ($release.versionName -ne $config.version -or $release.versionCode -ne $config.android.versionCode) {
            throw 'APK version does not match app.json.'
        }
        $name = "ProjectCloud_v$($release.versionName).apk"
        $apk = Join-Path $output $name
        Copy-Item -LiteralPath (Join-Path $metadata.DirectoryName $release.outputFile) -Destination $apk
        & (Join-Path $PSScriptRoot 'write-apk-checksum.ps1') -Apk $apk
        Write-Output $apk
    } finally {
        Pop-Location
    }
} finally {
    $buildLock.Dispose()
}
