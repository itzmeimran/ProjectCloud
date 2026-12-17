# Synthetic recovery drill. No default worker paths or production root access.
$ErrorActionPreference = 'Stop'

$dir = New-Item -ItemType Directory -Path ($dir.FullName + '-recovery')
$tool = Join-Path $PSScriptRoot '../worker/Protect-StorageRoots.ps1'
$expected = @{test=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))} | ConvertTo-Json -Compress
$pass = ConvertTo-SecureString ([guid]::NewGuid().ToString()) -AsPlainText -Force
try {
    ConvertTo-SecureString $expected -AsPlainText -Force | ConvertFrom-SecureString | Set-Content "$dir/source"
    & $tool Backup "$dir/source" "$dir/archive" $pass
    & $tool Restore "$dir/archive" "$dir/restored" $pass
    $value = Get-Content "$dir/restored" -Raw | ConvertTo-SecureString
    if (![string]::Equals($expected,[Net.NetworkCredential]::new('', $value).Password)) { throw 'Recovery mismatch' }
    $wrong = ConvertTo-SecureString ([guid]::NewGuid().ToString()) -AsPlainText -Force
    try { & $tool Restore "$dir/archive" "$dir/wrong" $wrong } catch [Security.Cryptography.CryptographicException] { }
    if (Test-Path "$dir/wrong") { throw 'Wrong key accepted' }
    'PASS disposable DPAPI archive round trip and wrong-key rejection'
} finally {
    foreach ($name in 'source','archive','restored','wrong') {
        $path = Join-Path $dir $name
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    Remove-Item -LiteralPath $dir.FullName
}

