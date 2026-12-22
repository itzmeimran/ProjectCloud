param([switch]$Check, [switch]$Once, [switch]$Thumbnails, [ValidateRange(0,100000)][int]$Limit=0,
      [ValidateRange(1,4)][int]$Lanes=2, [ValidateSet('all','png','missing')][string]$Mode='all',
      [Guid]$After=[Guid]::Empty)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'CloudSpace'
$statusFile=if ($Thumbnails) { "$PSScriptRoot/runtime/thumbnails-$Mode-$After.status" } else { "$dir/worker.status" }
[IO.File]::WriteAllText($statusFile, "starting")
$secret=Get-Content -Raw "$dir/storage-roots.dpapi" | ConvertTo-SecureString
$env:CLOUD_STORAGE_ROOTS=[Net.NetworkCredential]::new('',$secret).Password
$env:CLOUD_STORAGE_ACTIVE_KEY='v1'
$env:CLOUD_GATEWAY_ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVvbmVhbWhkYmFqYmd2ZXR4ZGF2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMzY2MDksImV4cCI6MjExMjkxMjYwOX0.3irBOyIlCZt1bB2yA1u_i4SDNjSgL5LA_sBS-2hwIBo'
$env:CLOUD_VERIFIER_CLASSPATH="$dir/classes;$dir/tink.jar"
try {
    $options=@()
    if ($Thumbnails) {
        $env:CLOUD_VERIFIER_CLASSPATH="$PSScriptRoot/runtime;$PSScriptRoot/runtime/tink.jar"
        $options=@('--thumbnails',"$Limit","$Lanes",$Mode,"$PSScriptRoot/compact.py","$After")
    } elseif ($Check) { $options+='--check' } elseif (-not $Once) { $options+='--watch' }
    [IO.File]::WriteAllText($statusFile, "running")
    & "$dir/deno.exe" run --no-prompt --no-config --no-lock --allow-run=java --allow-env=CLOUD_STORAGE_ROOTS,CLOUD_STORAGE_ACTIVE_KEY,CLOUD_GATEWAY_ANON,CLOUD_VERIFIER_CLASSPATH --allow-net=eoneamhdbajbgvetxdav.supabase.co,s3.eu-central-003.backblazeb2.com "$PSScriptRoot/run.ts" @options
    if ($LASTEXITCODE -ne 0) { throw 'Storage worker failed' }
    [IO.File]::WriteAllText($statusFile, "success")
} catch {
    [IO.File]::WriteAllText($statusFile, "failed")
    throw
} finally { Remove-Item Env:CLOUD_STORAGE_ROOTS }
