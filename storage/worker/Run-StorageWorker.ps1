param([switch]$Check, [switch]$Once)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'CloudSpace'
[IO.File]::WriteAllText("$dir/worker.status", "starting")
$secret=Get-Content -Raw "$dir/storage-roots.dpapi" | ConvertTo-SecureString
$env:CLOUD_STORAGE_ROOTS=[Net.NetworkCredential]::new('',$secret).Password
$env:CLOUD_STORAGE_ACTIVE_KEY='v1'
$env:CLOUD_GATEWAY_ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVvbmVhbWhkYmFqYmd2ZXR4ZGF2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMzY2MDksImV4cCI6MjExMjkxMjYwOX0.3irBOyIlCZt1bB2yA1u_i4SDNjSgL5LA_sBS-2hwIBo'
$env:CLOUD_VERIFIER_CLASSPATH="$dir/classes;$dir/tink.jar"
try {
    $options=@()
    if ($Check) { $options+='--check' } elseif (-not $Once) { $options+='--watch' }
    [IO.File]::WriteAllText("$dir/worker.status", "running")
    & "$dir/deno.exe" run --no-prompt --no-config --no-lock --allow-run=java --allow-env=CLOUD_STORAGE_ROOTS,CLOUD_STORAGE_ACTIVE_KEY,CLOUD_GATEWAY_ANON,CLOUD_VERIFIER_CLASSPATH --allow-net=eoneamhdbajbgvetxdav.supabase.co,s3.eu-central-003.backblazeb2.com "$PSScriptRoot/run.ts" @options
    if ($LASTEXITCODE -ne 0) { throw 'Storage worker failed' }
    [IO.File]::WriteAllText("$dir/worker.status", "success")
} catch {
    [IO.File]::WriteAllText("$dir/worker.status", "failed")
    throw
} finally { Remove-Item Env:CLOUD_STORAGE_ROOTS }
