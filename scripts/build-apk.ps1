param([switch]$Stable)
$ErrorActionPreference = 'Stop'
if ($Stable) {
    if (-not $env:ANDROID_KEYSTORE_PATH) { $env:ANDROID_KEYSTORE_PATH = Join-Path $HOME 'ProjectCloud-release.p12' }
    if (-not $env:ANDROID_KEY_ALIAS) { $env:ANDROID_KEY_ALIAS = 'projectcloud' }
    foreach ($key in 'ANDROID_KEYSTORE_PATH','ANDROID_KEY_ALIAS','ANDROID_HOME') {
        if (-not [Environment]::GetEnvironmentVariable($key)) { throw "Set $key before building a stable APK." }
    }
    $env:ANDROID_KEYSTORE_PATH = (Resolve-Path -LiteralPath $env:ANDROID_KEYSTORE_PATH).Path
    $storePass = $env:ANDROID_STORE_PASSWORD
    $keyPass = $env:ANDROID_KEY_PASSWORD
    Remove-Item Env:ANDROID_STORE_PASSWORD,Env:ANDROID_KEY_PASSWORD -ErrorAction SilentlyContinue
    if (-not $env:ANDROID_BUILD_TOOLS) { $env:ANDROID_BUILD_TOOLS = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0' }
}
$root = Split-Path $PSScriptRoot -Parent
$config = (Get-Content -LiteralPath (Join-Path $root 'app.json') -Raw | ConvertFrom-Json).expo
if ($config.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a MAJOR.MINOR.PATCH app version.' }
$buildRoot = 'D:\ProjectCloud-build'
$env:GRADLE_USER_HOME = Join-Path $buildRoot 'gradle'
$env:TEMP = Join-Path $buildRoot 'temp'
$env:TMP = $env:TEMP
$env:NODE_ENV = 'production'
$output = Join-Path $buildRoot 'apk'
if ($Stable) { $output = Join-Path $output 'stable' }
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
        $compact = @()
        if ($Stable) {
            $compact = @('-Pandroid.enableMinifyInReleaseBuilds=true', '-Pandroid.enableShrinkResourcesInReleaseBuilds=true')
        }
        & .\gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a' '-Pandroid.injected.build.abi=arm64-v8a' '-Pandroid.injected.testOnly=false' '-Pexpo.useLegacyPackaging=true' @compact "-PprojectCloudCmakeStagingRoot=$cmakeStagingRoot" --max-workers=2 --project-cache-dir (Join-Path $buildRoot 'project-cache')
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
        $source = Join-Path $metadata.DirectoryName $release.outputFile
        if ($Stable) {
            try {
                if (-not $storePass) { $storePass = [Net.NetworkCredential]::new('',(Read-Host 'Stable keystore password' -AsSecureString)).Password }
                $env:ANDROID_STORE_PASSWORD = $storePass
                $env:ANDROID_KEY_PASSWORD = if ($keyPass) { $keyPass } else { $storePass }
                & java -jar (Join-Path $env:ANDROID_BUILD_TOOLS 'lib\apksigner.jar') sign --ks $env:ANDROID_KEYSTORE_PATH --ks-key-alias $env:ANDROID_KEY_ALIAS --ks-pass env:ANDROID_STORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD --v4-signing-enabled false --out $apk $source
                if ($LASTEXITCODE) { throw 'Stable APK signing failed.' }
            } finally {
                Remove-Item Env:ANDROID_STORE_PASSWORD,Env:ANDROID_KEY_PASSWORD -ErrorAction SilentlyContinue
            }
            Push-Location $root
            try {
                & node scripts/publish-update.mjs $apk
                if ($LASTEXITCODE) { throw 'Release verification failed.' }
            } finally { Pop-Location }
        } else {
            Copy-Item -LiteralPath $source -Destination $apk
            & (Join-Path $PSScriptRoot 'write-apk-checksum.ps1') -Apk $apk
        }
        Write-Output $apk
    } finally {
        Pop-Location
    }
} finally {
    $buildLock.Dispose()
}
