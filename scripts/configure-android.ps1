# Run from a trusted Windows terminal. No passwords or keys in command history.
param(
    [ValidateSet('github','admin')][string]$Target = 'github',
    [string]$Keystore = (Join-Path $HOME 'ProjectCloud-release.p12'),
    [string]$KeyAlias = 'projectcloud',
    [switch]$CreateKey
)
$ErrorActionPreference = 'Stop'
$repo = 'itzmeimran/ProjectCloud'
$root = Split-Path $PSScriptRoot -Parent
$output = 'D:\ProjectCloud-build\release-setup'
$admin = Join-Path (Split-Path $root -Parent) 'Project cloud Admin'
function Read-PrivateValue([string]$Prompt) {
    $value = [Net.NetworkCredential]::new('', (Read-Host $Prompt -AsSecureString)).Password
    if ([string]::IsNullOrWhiteSpace($value)) { throw 'A value is required.' }
    return $value
}
function Read-B2Field([string]$Field, [string]$Hint) {
    while ($true) {
        $inputValue = Read-Host "Backblaze $Field for $Target ($Hint)" -AsSecureString
        if ($null -eq $inputValue) { throw 'Setup cancelled.' }
        $value = [Net.NetworkCredential]::new('', $inputValue).Password.Trim()
        $value = ($value -replace "^\s*$Field\s*:\s*", '').Trim()
        if ($value -match '^projectcloud-apk-' -or $value -match '^(keyName|keyID|applicationKey)\s*:') {
            Write-Warning "Wrong field. Copy the value next to $Field for the same Backblaze key."
        } elseif ($value -notmatch '^[!-~]+$' -or ($Field -eq 'keyID' -and $value.Contains(':'))) {
            Write-Warning "Check $Field. Paste only its value without spaces or line breaks."
        } else {
            return $value
        }
    }
}
function Test-B2Publisher([string]$Id, [string]$Secret) {
    $auth = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Id + ':' + $Secret))
    try {
        $account = Invoke-RestMethod -Method Get -Uri 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account' -Headers @{Authorization="Basic $auth"} -TimeoutSec 20 -MaximumRedirection 0 -ErrorAction Stop
    } catch {
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) {
            Write-Warning 'Backblaze rejected this pair. Use keyID and applicationKey from the same key. Press Ctrl+C to stop.'
            return $false
        }
        throw 'Could not contact the Backblaze authorization service. Check connectivity and retry without -CreateKey.'
    }
    $storage = $account.apiInfo.storageApi
    $allowed = $storage.allowed
    $buckets = @($allowed.buckets)
    if ($buckets.Count -ne 1 -or $buckets[0].name -cne 'project-cloud-apk' -or
        $storage.s3ApiUrl.TrimEnd('/') -ne 'https://s3.eu-central-003.backblazeb2.com') {
        Write-Warning 'Use a key restricted to project-cloud-apk in eu-central-003. Press Ctrl+C to stop.'
        return $false
    }
    if ($allowed.capabilities -notcontains 'readFiles' -or $allowed.capabilities -notcontains 'writeFiles' -or
        !'project-cloud/stable/'.StartsWith([string]$allowed.namePrefix, [StringComparison]::Ordinal)) {
        Write-Warning 'Choose Read and Write for the APK bucket with no file name prefix. Press Ctrl+C to stop.'
        return $false
    }
    return $true
}
function Save-GitHubSetting([string]$Name, [string]$Value) {
    $Value | gh secret set $Name --env android-stable --repo $repo
    if ($LASTEXITCODE) { throw "Could not configure $Name." }
}
function Get-HexDigest([byte[]]$Bytes) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($hash.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant() }
    finally { $hash.Dispose() }
}
if ($Target -eq 'github') {
    $access = gh api "repos/$repo" --jq '.permissions.admin'
    if ($LASTEXITCODE -or $access -ne 'true') { throw "GitHub admin access is required on $repo." }
}
if ($CreateKey -and (Test-Path -LiteralPath $Keystore)) { throw 'Keystore already exists. Omit -CreateKey to reuse it.' }
if (!$CreateKey -and !(Test-Path -LiteralPath $Keystore)) { throw 'Choose your existing PKCS12 keystore or use -CreateKey for a first release.' }
$pass = Read-PrivateValue 'PKCS12 password (save it in your password manager)'
if ($pass -notmatch '^[!-~]{12,}$') { throw 'Use at least 12 printable ASCII characters without spaces.' }
$env:PC_SIGNING_PASSWORD = $pass
try {
    if ($CreateKey) {
        if ($pass -cne (Read-PrivateValue 'Repeat the new password')) { throw 'Passwords did not match.' }
        & keytool -genkeypair -storetype PKCS12 -keystore $Keystore -alias $KeyAlias -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Project Cloud' -storepass:env PC_SIGNING_PASSWORD
        if ($LASTEXITCODE) { throw 'Key generation failed.' }
    }
    $cert = & keytool -exportcert -rfc -keystore $Keystore -alias $KeyAlias -storepass:env PC_SIGNING_PASSWORD
    if ($LASTEXITCODE) { throw 'Check the keystore and signing alias.' }
    $certificate = Get-HexDigest ([Convert]::FromBase64String((($cert | Where-Object {$_ -notmatch '^-----'}) -join '')))
} finally { Remove-Item Env:PC_SIGNING_PASSWORD -ErrorAction SilentlyContinue }
Write-Host "Signing certificate SHA-256 $certificate"
do {
    $accessId = Read-B2Field 'keyID' 'copy the ID, not the key name'
    $applicationKey = Read-B2Field 'applicationKey' 'secret shown once at creation'
    Write-Host 'Checking the credential pair and APK bucket access with Backblaze...'
} until (Test-B2Publisher $accessId $applicationKey)
Write-Host 'Backblaze confirmed Read and Write access for project-cloud-apk.'
$random = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($random) } finally { $rng.Dispose() }
$token = [BitConverter]::ToString($random).Replace('-','').ToLowerInvariant()
$digest = Get-HexDigest ([Text.Encoding]::UTF8.GetBytes($token))
New-Item -ItemType Directory -Force -Path $output | Out-Null
$sql = Join-Path $output "register-$Target.sql"
@"
insert into android_private.android_publishers(source,token_hash,certificate)
values ('$Target',decode('$digest','hex'),'$certificate')
on conflict(source) do update set token_hash=excluded.token_hash
where android_private.android_publishers.certificate=excluded.certificate
returning source,certificate;
"@ | Set-Content -LiteralPath $sql -Encoding ascii
if ($Target -eq 'github') {
    $existing = gh api "repos/$repo/environments" --jq '.environments[].name'
    if ($LASTEXITCODE) { throw 'Cannot read GitHub environments.' }
    if ($existing -notcontains 'android-stable') {
        '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
            gh api --method PUT "repos/$repo/environments/android-stable" --input - --silent
        if ($LASTEXITCODE) { throw 'Cannot create android-stable.' }
        gh api --method POST "repos/$repo/environments/android-stable/deployment-branch-policies" -f name=main -f type=branch --silent
        if ($LASTEXITCODE) { throw 'Set the android-stable branch restriction to main.' }
    }
    $policies = gh api "repos/$repo/environments/android-stable/deployment-branch-policies" | ConvertFrom-Json
    if ($LASTEXITCODE -or $policies.total_count -ne 1 -or $policies.branch_policies[0].name -ne 'main' -or $policies.branch_policies[0].type -ne 'branch') { throw 'Restrict android-stable to the main branch before adding release secrets.' }
    Save-GitHubSetting ANDROID_KEYSTORE_BASE64 ([Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Keystore).Path)))
    Save-GitHubSetting ANDROID_KEY_ALIAS $KeyAlias
    Save-GitHubSetting ANDROID_STORE_PASSWORD $pass
    Save-GitHubSetting ANDROID_KEY_PASSWORD $pass
    Save-GitHubSetting APK_B2_KEY_ID $accessId
    Save-GitHubSetting APK_B2_KEY $applicationKey
    Save-GitHubSetting APK_PUBLISH_TOKEN $token
} else {
    $config = Join-Path $admin '.env.local'
    if (!(Test-Path -LiteralPath (Join-Path $admin 'server/releases.ts'))) { throw 'Admin release endpoint missing.' }
    if ((Test-Path -LiteralPath $config) -and (Select-String -LiteralPath $config -Pattern '^\s*APK_(B2_KEY_ID|B2_KEY|PUBLISH_TOKEN)=' -Quiet)) {
        throw 'Existing APK credentials found. Remove only those three lines before rotating admin credentials.'
    }
    $values = @('',"APK_B2_KEY_ID=$accessId","APK_B2_KEY=$applicationKey","APK_PUBLISH_TOKEN=$token",'') -join [Environment]::NewLine
    [IO.File]::AppendAllText($config,$values,[Text.UTF8Encoding]::new($false))
}
Write-Host "Configured $Target. Run $sql in the Project Cloud SQL editor after installing the release migration. It must return one row."
Write-Host "Back up $Keystore and keep your password separately. Use this signing key for both build paths."
