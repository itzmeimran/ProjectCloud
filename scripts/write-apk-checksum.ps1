param([Parameter(Mandatory)][string]$Apk)

$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $Apk
$sha = [System.Security.Cryptography.SHA256]::Create()
$stream = $file.OpenRead()
try {
    $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
    Set-Content -LiteralPath "$($file.FullName).sha256" -Value "$hash  $($file.Name)" -Encoding ASCII
} finally {
    $stream.Dispose()
    $sha.Dispose()
}
