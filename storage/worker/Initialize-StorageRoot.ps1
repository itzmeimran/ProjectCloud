param([switch]$CopyForSupabase)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'CloudSpace'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$path = Join-Path $dir 'storage-roots.dpapi'
if (!(Test-Path -LiteralPath $path)) {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
        $json = @{ v1 = [Convert]::ToBase64String($bytes) } | ConvertTo-Json -Compress
        $protected = ConvertTo-SecureString -String $json -AsPlainText -Force | ConvertFrom-SecureString
        $file = [IO.File]::Open($path, 'CreateNew', 'Write', 'None')
        try {
            $data = [Text.Encoding]::ASCII.GetBytes($protected)
            $file.Write($data, 0, $data.Length)
        } finally { $file.Dispose() }
    } finally {
        $rng.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}
$secret = Get-Content -Raw -LiteralPath $path | ConvertTo-SecureString
$value = [Net.NetworkCredential]::new('', $secret).Password
if ([Convert]::FromBase64String(($value | ConvertFrom-Json).v1).Length -ne 32) { throw 'Invalid root' }
if ($CopyForSupabase) {
    Set-Clipboard -Value $value
    Write-Output 'Paste into CLOUD_STORAGE_ROOTS. Set CLOUD_STORAGE_ACTIVE_KEY to v1. Clear clipboard history after use.'
} else {
    Write-Output 'Windows-protected v1 key verified. Use -CopyForSupabase to copy the JSON.'
}
