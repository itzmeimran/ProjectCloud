#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Backup','Restore')][string]$Mode,
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Destination,
    [Parameter(Mandatory)][securestring]$Passphrase
)
$ErrorActionPreference = 'Stop'
# v1 uses a fixed KDF cost and authenticates the version label as associated data.
$label = [Text.Encoding]::ASCII.GetBytes('CloudSpace root archive v1')
function Confirm-Roots([byte[]]$Bytes) {
    $roots = [Text.Encoding]::UTF8.GetString($Bytes) | ConvertFrom-Json -AsHashtable
    if ($roots -isnot [Collections.IDictionary] -or !$roots.Count) { throw 'Invalid root archive' }
    foreach ($entry in $roots.GetEnumerator()) {
        $material = [Convert]::FromBase64String($entry.Value)
        try { if ($material.Length -ne 32) { throw 'Invalid root length' } }
        finally { [Array]::Clear($material) }
    }
}
try {
    if ($Passphrase.Length -lt 20) { throw 'Use a separately stored high-entropy recovery passphrase of at least 20 characters' }
    $phrase = [Net.NetworkCredential]::new('', $Passphrase).Password
    if ($Mode -eq 'Backup') {
        $protected = (Get-Content -Raw -LiteralPath $Source).Trim() | ConvertTo-SecureString
        $plain = [Text.Encoding]::UTF8.GetBytes([Net.NetworkCredential]::new('', $protected).Password)
        Confirm-Roots $plain
        $salt = [Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
        $nonce = [Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
        $tag = [byte[]]::new(16)
        $cipher = [byte[]]::new($plain.Length)
    } else {
        $archive = Get-Content -Raw -LiteralPath $Source | ConvertFrom-Json
        if ($archive.version -ne 1) { throw 'Unsupported archive version' }
        $salt = [Convert]::FromBase64String($archive.salt)
        $nonce = [Convert]::FromBase64String($archive.nonce)
        $tag = [Convert]::FromBase64String($archive.tag)
        $cipher = [Convert]::FromBase64String($archive.ciphertext)
        if ($salt.Length -ne 16 -or $nonce.Length -ne 12 -or $tag.Length -ne 16) { throw 'Invalid archive' }
        $plain = [byte[]]::new($cipher.Length)
    }
    $key = [Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($phrase,$salt,600000,'SHA256',32)
    $aes = [Security.Cryptography.AesGcm]::new($key,16)
    if ($Mode -eq 'Backup') {
        $aes.Encrypt($nonce,$plain,$cipher,$tag,$label)
        $result = @{version=1;salt=[Convert]::ToBase64String($salt);nonce=[Convert]::ToBase64String($nonce);
            tag=[Convert]::ToBase64String($tag);ciphertext=[Convert]::ToBase64String($cipher)} | ConvertTo-Json -Compress
    } else {
        $aes.Decrypt($nonce,$cipher,$tag,$plain,$label)
        Confirm-Roots $plain
        $result = ConvertTo-SecureString ([Text.Encoding]::UTF8.GetString($plain)) -AsPlainText -Force | ConvertFrom-SecureString
    }
    $output = [IO.File]::Open($Destination,'CreateNew','Write','None')
    try { $output.Write([Text.Encoding]::UTF8.GetBytes($result)); $output.Flush($true) }
    finally { $output.Dispose() }
} finally {
    if ($key) { [Array]::Clear($key) }
    if ($plain) { [Array]::Clear($plain) }
    if ($aes) { $aes.Dispose() }
    if ($protected) { $protected.Dispose() }
}

