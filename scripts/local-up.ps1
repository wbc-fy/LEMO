# LEMO local demo stack one-click bring-up. ASCII-only (PS5.1 reads BOM-less UTF-8 as GBK).
# Idempotent: skips PB / web when already listening; rebuilds ONLY when the client PB
# base baked into .next is not the seed port; opens the browser at the end.
# Usage: double-click the desktop bat, or: powershell -ExecutionPolicy Bypass -File scripts\local-up.ps1
$ErrorActionPreference = 'Stop'
$repo = 'E:\LEMO'
$seed = Join-Path $env:TEMP 'lemo-local-pb'
$pbUrl = 'http://127.0.0.1:8091'
$webPort = 3100

function Test-Port([int]$p) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $p); $c.Close(); return $true } catch { return $false }
}
function Wait-Port([int]$p, [int]$secs) {
  for ($i = 0; $i -lt $secs; $i++) { if (Test-Port $p) { return $true }; Start-Sleep -Seconds 1 }
  return (Test-Port $p)
}
# Only kill a listener on 3100 if it is OUR next start (never touch other sessions).
function Stop-OurWeb {
  $conn = Get-NetTCPConnection -LocalPort $webPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $conn) { return }
  $proc = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $conn.OwningProcess)
  if ($proc -and $proc.CommandLine -like '*next*start*3100*') { Stop-Process -Id $proc.ProcessId -Force; Start-Sleep -Seconds 1 }
}

Write-Host '[1/4] seed PocketBase on 8091 ...'
if (-not (Test-Path (Join-Path $seed 'data.db'))) {
  Write-Host ("  Seed DB missing at " + $seed + " - re-seed first. Aborting.")
  exit 1
}
if (Test-Port 8091) { Write-Host '  PB already up, skip.' }
else {
  Start-Process -FilePath (Join-Path $repo 'backend\pocketbase.exe') -ArgumentList 'serve', '--dir', $seed, '--http', '127.0.0.1:8091', '--migrationsDir', (Join-Path $repo 'backend\pb_migrations'), '--hooksDir', (Join-Path $repo 'backend\pb_hooks') -WorkingDirectory $repo -WindowStyle Hidden
  if (-not (Wait-Port 8091 20)) { Write-Host '  PB failed to start.'; exit 1 }
  Write-Host '  PB up.'
}

Write-Host '[2/4] check client PB base baked in .next ...'
$needBuild = $true
if (Test-Path (Join-Path $repo '.next\static\chunks')) {
  $hit = Get-ChildItem (Join-Path $repo '.next\static\chunks\*.js') -ErrorAction SilentlyContinue | Select-String -Pattern '127\.0\.0\.1:8091' -List | Select-Object -First 1
  if ($hit) { $needBuild = $false }
}
if ($needBuild) {
  Write-Host '  client base missing/wrong -> rebuild with NEXT_PUBLIC_POCKETBASE_URL=8091 (~1 min)...'
  Stop-OurWeb
  Push-Location $repo
  $env:NEXT_PUBLIC_POCKETBASE_URL = $pbUrl
  npm run build
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { Write-Host '  build failed.'; exit 1 }
} else { Write-Host '  client base OK, skip build.' }

Write-Host '[3/4] next on 3100 ...'
if (Test-Port $webPort) { Write-Host '  web already up, skip.' }
else {
  Start-Process cmd.exe -ArgumentList '/c', ('cd /d ' + $repo + ' && set "LEMO_PB_SERVER_URL=' + $pbUrl + '" && npx next start -p ' + $webPort) -WindowStyle Hidden
  if (-not (Wait-Port $webPort 30)) { Write-Host '  web failed to start.'; exit 1 }
  Write-Host '  web up.'
}

Write-Host '[4/4] open browser ...'
Start-Process 'http://localhost:3100'
Write-Host ''
Write-Host 'READY  http://localhost:3100   (use localhost, not 127.0.0.1)'
Write-Host 'login  demo@lemo.local / demo12345678'